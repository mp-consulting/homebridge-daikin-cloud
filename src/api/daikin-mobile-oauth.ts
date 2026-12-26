/**
 * Daikin Mobile OAuth Client
 *
 * Handles OAuth 2.0 authentication using the mobile app flow (Gigya + PKCE).
 * Provides:
 * - 3000 API calls/day (vs 200 for Developer Portal)
 * - WebSocket access for real-time device updates
 * - Automatic token refresh
 */

import * as crypto from 'node:crypto';
import type { z } from 'zod';
import type { TokenSet, MobileClientConfig } from './daikin-types';
import { DAIKIN_MOBILE_CONFIG } from './daikin-types';
import {
  MAX_RETRY_ATTEMPTS,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
} from '../constants';
import { httpRequest, type TransportResponse } from './http-transport';
import { GigyaLoginResultSchema } from './daikin-schemas';
import { TokenClient, describeInvalidFields, isInvalidGrant, parseJsonBody, parseTokenResponse } from './token-client';
import { sleep } from '../utils/sleep';

interface PKCEPair {
    verifier: string;
    challenge: string;
}

type GigyaLoginResult = z.infer<typeof GigyaLoginResultSchema>;

/**
 * Gigya refused the configured email and password (wrong password, unknown
 * account, locked account, ...). Gigya error codes in the 4xxxxx range are
 * answers about the request itself, unlike 5xxxxx server errors, so sending
 * the same credentials again cannot succeed and would only count towards an
 * account lockout.
 */
export class CredentialsRejectedError extends Error {
  constructor(
    message: string,
    readonly gigyaErrorCode: number,
    options?: ErrorOptions,
    /** What the user has to do before another login can succeed, without a final period. */
    readonly remedy = 'Fix the email or password in the plugin settings',
  ) {
    super(message, options);
    this.name = 'CredentialsRejectedError';
  }
}

/** Gigya's "Account Pending Registration" code. */
const GIGYA_PENDING_REGISTRATION = 206001;

/**
 * Gigya accepted the email and password but keeps the account in "pending
 * registration", and the plugin could not finish the registration itself.
 * Logging in again cannot change that (each attempt would re-send the password
 * and re-submit the registration), so it is handled like rejected credentials:
 * no retry until the user has fixed it and restarted.
 */
export class RegistrationPendingError extends CredentialsRejectedError {
  constructor() {
    super(
      `Login failed (${GIGYA_PENDING_REGISTRATION}): Daikin reports that the registration of this account is still pending `
      + 'and the plugin could not complete it',
      GIGYA_PENDING_REGISTRATION,
      undefined,
      'Finish the registration in the Daikin Onecta app (sign in and accept the terms)',
    );
    this.name = 'RegistrationPendingError';
  }
}

function isGigyaRequestError(errorCode: number): boolean {
  return errorCode >= 400000 && errorCode < 500000;
}

/**
 * The CredentialsRejectedError that `error` is, or wraps through `cause`.
 */
export function findCredentialsRejected(error: unknown): CredentialsRejectedError | undefined {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if (e instanceof CredentialsRejectedError) {
      return e;
    }
  }
  return undefined;
}

export function isCredentialsRejected(error: unknown): boolean {
  return findCredentialsRejected(error) !== undefined;
}

/**
 * The Gigya error a response body carries, for a body that did not validate.
 * Only errorCode and errorMessage are read: other fields can hold tokens or
 * personal data.
 */
function describeGigyaError(body: unknown): string {
  if (typeof body !== 'object' || body === null) {
    return '';
  }
  const { errorCode, errorMessage } = body as Record<string, unknown>;
  if (typeof errorCode !== 'number') {
    return '';
  }
  return `; Gigya error ${errorCode}` + (typeof errorMessage === 'string' ? `: ${errorMessage.replace(/\s+/g, ' ').slice(0, 200)}` : '');
}

export class DaikinMobileOAuth extends TokenClient {
  private cookies = '';
  /**
   * Set once Gigya rejected the configured credentials or left the account in
   * pending registration, so a dead refresh token does not lead to one login
   * attempt per API request. Cleared by a successful authenticate().
   */
  private credentialsRejected: CredentialsRejectedError | null = null;

  constructor(
        private readonly config: MobileClientConfig,
        onTokenUpdate?: (tokenSet: TokenSet) => void,
        onError?: (error: Error) => void,
        private readonly onLog?: (message: string) => void,
  ) {
    super(config.tokenFilePath, onTokenUpdate, onError);
  }

  /**
     * Authenticate with email and password using mobile app flow.
     * Returns tokens with WebSocket access and 5000/day rate limit.
     */
  async authenticate(): Promise<TokenSet> {
    return this.setTokenSet(await this.login());
  }

  /**
   * Refresh the token set. When the refresh token itself is rejected
   * (`invalid_grant`), log in again with the configured email and password
   * instead: they are in the config, so there is nothing for the user to do.
   *
   * This runs inside TokenClient's single-flight refresh, so every caller
   * (polling, HomeKit writes, the WebSocket) recovers the same way and
   * concurrent requests share one login.
   */
  protected async requestTokenRefresh(refreshToken: string): Promise<TokenSet> {
    try {
      return await this.requestRefreshGrant(refreshToken);
    } catch (error) {
      if (!isInvalidGrant(error)) {
        throw error;
      }
      if (this.credentialsRejected) {
        const { message, gigyaErrorCode, remedy } = this.credentialsRejected;
        throw new CredentialsRejectedError(
          `Refresh token rejected, and the login was refused earlier (${message}). ${remedy}, then restart Homebridge.`,
          gigyaErrorCode,
          { cause: error },
          remedy,
        );
      }
      this.onLog?.('Refresh token rejected (invalid_grant), logging in again with the configured credentials...');
      return this.login();
    }
  }

  // =========================================================================
  // Private authentication methods
  // =========================================================================

  private requestRefreshGrant(refreshToken: string): Promise<TokenSet> {
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    return this.requestIdpToken(params, 'Token refresh failed');
  }

  /**
   * Run the full Gigya + PKCE login and return the token set, without storing it.
   * Protected so tests can stub the multi-step HTTP flow.
   */
  protected async login(): Promise<TokenSet> {
    try {
      const tokenSet = await this.runLoginFlow();
      this.credentialsRejected = null;
      return tokenSet;
    } catch (error) {
      if (error instanceof CredentialsRejectedError) {
        this.credentialsRejected = error;
      }
      throw error;
    }
  }

  private async runLoginFlow(allowRegistration = true): Promise<TokenSet> {
    const pkce = this.generatePKCE();

    // Step 1: Get OIDC context
    const context = await this.getOidcContext(pkce);

    // Step 2: Initialize Gigya SDK (get cookies)
    this.cookies = await this.initGigyaSdk(context);

    // Step 3: Login with Gigya
    // A null token means a pending registration was just completed: the
    // current OIDC context is stale, so restart once with a fresh transaction.
    const loginToken = await this.gigyaLogin(allowRegistration);
    if (loginToken === null) {
      this.onLog?.('Pending registration completed; restarting authentication with a fresh OAuth transaction...');
      return this.runLoginFlow(false);
    }

    // Step 4: Exchange for authorization code
    const code = await this.authorizeWithToken(context, loginToken);

    // Step 5: Exchange code for tokens at IDP
    return this.exchangeCodeForTokens(code, pkce);
  }

  private get gigyaPostHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://id.daikin.eu',
      'Referer': 'https://id.daikin.eu/',
      'Cookie': this.cookies,
    };
  }

  private get gigyaSdkParams(): Record<string, string> {
    return {
      targetEnv: 'jssdk',
      include: 'profile,data,emails,subscriptions,preferences,',
      APIKey: DAIKIN_MOBILE_CONFIG.apiKey,
      source: 'showScreenSet',
      sdk: 'js_latest',
      authMode: 'cookie',
      pageURL: 'https://id.daikin.eu/cdc/onecta/oidc/registration-login.html?gig_client_id=' + DAIKIN_MOBILE_CONFIG.clientId,
      sdkBuild: '18305',
      format: 'json',
    };
  }

  private assertGigyaSuccess(result: GigyaLoginResult, context: string): void {
    if (result.errorCode !== 0) {
      throw new Error(context + ' (' + result.errorCode + '): '
        + (result.errorMessage || result.errorDetails));
    }
  }

  private extractLoginToken(result: GigyaLoginResult, context: string): string {
    this.assertGigyaSuccess(result, context);

    if (!result.sessionInfo?.login_token) {
      throw new Error('No login_token in ' + context + ' response');
    }

    return result.sessionInfo.login_token;
  }

  private generatePKCE(): PKCEPair {
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    return { verifier, challenge };
  }

  private async getOidcContext(pkce: PKCEPair): Promise<string> {
    const params = new URLSearchParams({
      client_id: DAIKIN_MOBILE_CONFIG.clientId,
      redirect_uri: DAIKIN_MOBILE_CONFIG.redirectUri,
      response_type: 'code',
      scope: DAIKIN_MOBILE_CONFIG.scope,
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      state: crypto.randomBytes(16).toString('hex'),
    });

    const oidcBase = DAIKIN_MOBILE_CONFIG.gigyaBaseUrl + '/oidc/op/v1.0/' + DAIKIN_MOBILE_CONFIG.apiKey;
    const url = oidcBase + '/authorize?' + params;

    const response = await this.httpsRequest(url, { method: 'GET' });

    if (response.statusCode === 302 && response.headers.location) {
      const location = response.headers.location as string;
      const contextMatch = location.match(/context=([^&]+)/);
      if (contextMatch) {
        return decodeURIComponent(contextMatch[1]);
      }
    }

    throw new Error('Failed to get OIDC context');
  }

  private async initGigyaSdk(context: string): Promise<string> {
    const proxyUrl = 'https://id.daikin.eu/cdc/onecta/oidc/proxy.html?context=' + encodeURIComponent(context) + '&client_id=' + DAIKIN_MOBILE_CONFIG.clientId + '&mode=login&scope=' + encodeURIComponent(DAIKIN_MOBILE_CONFIG.scope) + '&gig_skipConsent=true';

    const params = new URLSearchParams({
      apiKey: DAIKIN_MOBILE_CONFIG.apiKey,
      pageURL: proxyUrl,
      sdk: 'js_latest',
      sdkBuild: '18305',
      format: 'json',
    });

    const response = await this.httpsRequest(
      DAIKIN_MOBILE_CONFIG.gigyaBaseUrl + '/accounts.webSdkBootstrap?' + params,
      {
        method: 'GET',
        headers: {
          'Accept': '*/*',
          'Origin': 'https://id.daikin.eu',
          'Referer': 'https://id.daikin.eu/',
        },
      },
    );

    // Extract cookies
    const cookies: string[] = [];
    const setCookies = response.headers['set-cookie'];
    if (setCookies) {
      const cookieArray = Array.isArray(setCookies) ? setCookies : [setCookies];
      for (const cookie of cookieArray) {
        const match = cookie.match(/^([^=]+=[^;]+)/);
        if (match) {
          cookies.push(match[1]);
        }
      }
    }
    cookies.push('gig_bootstrap_' + DAIKIN_MOBILE_CONFIG.apiKey + '=cdc_ver4');

    return cookies.join('; ');
  }

  private generateRiskContext(): string {
    const now = new Date();
    const timeStr = now.getHours() + ':' + String(now.getMinutes()).padStart(2, '0') + ':' + String(now.getSeconds()).padStart(2, '0');
    return JSON.stringify({
      b0: 14063,
      b1: [0, 2, 2, 0],
      b2: 4,
      b3: [],
      b4: 2,
      b5: 1,
      b6: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)',
      b7: [],
      b8: timeStr,
      b9: 0,
      b10: { state: 'denied' },
      b11: false,
      b12: null,
      b13: [5, '402|874|24', false, true],
    });
  }

  private async gigyaLogin(allowRegistration: boolean): Promise<string | null> {
    const params = new URLSearchParams({
      ...this.gigyaSdkParams,
      loginID: this.config.email,
      password: this.config.password,
      sessionExpiration: '31536000',
      includeUserInfo: 'true',
      loginMode: 'standard',
      lang: 'en',
      riskContext: this.generateRiskContext(),
    });

    const response = await this.httpsRequest(
      DAIKIN_MOBILE_CONFIG.gigyaBaseUrl + '/accounts.login',
      { method: 'POST', headers: this.gigyaPostHeaders },
      params.toString(),
    );

    const result = this.parseGigyaResponse(response, DAIKIN_MOBILE_CONFIG.gigyaBaseUrl, 'Login failed');

    if (result.errorCode === GIGYA_PENDING_REGISTRATION) {
      if (result.sessionInfo?.login_token) {
        this.onLog?.(`Account has pending registration (${GIGYA_PENDING_REGISTRATION}), but Daikin issued a login token anyway.`);
        return result.sessionInfo.login_token;
      }
      // Without a regToken there is nothing to complete, and a login that is
      // still pending right after the registration went through will not
      // change by registering again.
      if (!result.regToken || !allowRegistration) {
        throw new RegistrationPendingError();
      }
      this.onLog?.(`Account has pending registration (${GIGYA_PENDING_REGISTRATION}). Attempting to complete registration automatically...`);
      await this.completePendingRegistration(result.regToken, result.data, result.profile);
      return null;
    }

    if (isGigyaRequestError(result.errorCode)) {
      throw new CredentialsRejectedError(
        'Login failed (' + result.errorCode + '): ' + (result.errorMessage || result.errorDetails),
        result.errorCode,
      );
    }
    return this.extractLoginToken(result, 'Login failed');
  }

  private async completePendingRegistration(
    regToken: string,
    existingData?: GigyaLoginResult['data'],
    existingProfile?: GigyaLoginResult['profile'],
  ): Promise<void> {
    const customProfile = existingData?.profile ?? {};
    const countryResidence = stringOr(customProfile.countryResidence, 'US');
    const communicationLanguage = stringOr(customProfile.communicationLanguage, 'en');

    // Use existing name fields, or derive from email as last resort
    let firstName = existingProfile?.firstName ?? undefined;
    let lastName = existingProfile?.lastName ?? undefined;

    if (!firstName || !lastName) {
      const emailUser = this.config.email.split('@')[0];
      const nameParts = emailUser.split(/[._-]/);
      firstName = firstName || (nameParts[0]
        ? nameParts[0].charAt(0).toUpperCase() + nameParts[0].slice(1)
        : 'User');
      lastName = lastName || (nameParts.length > 1
        ? nameParts[nameParts.length - 1].charAt(0).toUpperCase() + nameParts[nameParts.length - 1].slice(1)
        : 'Account');
      this.onLog?.('Using derived name for registration: ' + firstName + ' ' + lastName
        + '. You can update your name in the Daikin Onecta app.');
    }

    this.onLog?.('Completing pending registration with countryResidence=' + countryResidence
      + ', communicationLanguage=' + communicationLanguage);
    this.onLog?.('Note: Privacy notice consent (privacy.PrivacyNotice.onecta) will be accepted automatically.');

    const params = new URLSearchParams({
      ...this.gigyaSdkParams,
      regToken,
      email: this.config.email,
      password: this.config.password,
      profile: JSON.stringify({ firstName, lastName }),
      data: JSON.stringify({ profile: { countryResidence, communicationLanguage } }),
      preferences: JSON.stringify({
        'privacy.PrivacyNotice.onecta': { isConsentGranted: true },
      }),
      finalizeRegistration: 'true',
    });

    const response = await this.httpsRequest(
      DAIKIN_MOBILE_CONFIG.gigyaBaseUrl + '/accounts.register',
      { method: 'POST', headers: this.gigyaPostHeaders },
      params.toString(),
    );

    const result = this.parseGigyaResponse(
      response, DAIKIN_MOBILE_CONFIG.gigyaBaseUrl, 'Registration completion failed',
    );
    // Any login_token returned here belongs to the stale OAuth transaction and
    // is not used: the caller restarts the flow, so only success matters.
    this.assertGigyaSuccess(result, 'Registration completion failed');

    this.onLog?.('Pending registration completed successfully.');
  }

  private async authorizeWithToken(context: string, loginToken: string): Promise<string> {
    const params = new URLSearchParams({
      context: context,
      login_token: loginToken,
    });

    const cookieStr = this.cookies + '; glt_' + DAIKIN_MOBILE_CONFIG.apiKey + '=' + loginToken;
    const oidcBase = DAIKIN_MOBILE_CONFIG.gigyaBaseUrl + '/oidc/op/v1.0/' + DAIKIN_MOBILE_CONFIG.apiKey;
    const url = oidcBase + '/authorize/continue?' + params;

    const response = await this.httpsRequest(url, {
      method: 'GET',
      headers: {
        'Cookie': cookieStr,
        'Referer': 'https://id.daikin.eu/',
      },
    });

    if (response.statusCode === 302 && response.headers.location) {
      const location = response.headers.location as string;
      const codeMatch = location.match(/code=([^&]+)/);
      if (codeMatch) {
        return codeMatch[1];
      }

      const errorMatch = location.match(/error=([^&]+)/);
      if (errorMatch) {
        const errorDesc = location.match(/error_description=([^&]+)/);
        throw new Error('Authorization error: ' + decodeURIComponent(errorDesc ? errorDesc[1] : errorMatch[1]));
      }
    }

    throw new Error('Failed to get authorization code');
  }

  private async exchangeCodeForTokens(code: string, pkce: PKCEPair): Promise<TokenSet> {
    const params = new URLSearchParams({
      grant_type: 'authorization_code',
      code: code,
      redirect_uri: DAIKIN_MOBILE_CONFIG.redirectUri,
      code_verifier: pkce.verifier,
    });
    return this.requestIdpToken(params, 'Token exchange failed');
  }

  /**
     * POST a grant to the IDP token endpoint (client authenticates with HTTP Basic)
     */
  private async requestIdpToken(params: URLSearchParams, context: string): Promise<TokenSet> {
    const basicAuth = Buffer.from(
      DAIKIN_MOBILE_CONFIG.clientId + ':' + DAIKIN_MOBILE_CONFIG.clientSecret,
    ).toString('base64');

    const response = await this.httpsRequest(
      DAIKIN_MOBILE_CONFIG.idpTokenEndpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Authorization': 'Basic ' + basicAuth,
        },
      },
      params.toString(),
    );

    return parseTokenResponse(response, DAIKIN_MOBILE_CONFIG.idpTokenEndpoint, context);
  }

  // =========================================================================
  // HTTP helper
  // =========================================================================

  /**
     * Network-level failures where no HTTP response was ever received. These are
     * worth retrying: a silently dropped packet, a host that is still booting its
     * network stack, or a flaky DNS resolver all look like this.
     */
  private static readonly RETRYABLE_ERROR_CODES = new Set([
    'ETIMEDOUT',
    'ECONNRESET',
    'ECONNREFUSED',
    'ECONNABORTED',
    'EPIPE',
    'EAI_AGAIN',
    'ENOTFOUND',
    'ENETUNREACH',
    'EHOSTUNREACH',
  ]);

  /**
     * Parse and validate a Gigya response. Non-JSON bodies (proxy/WAF pages)
     * and unexpected shapes become readable errors instead of a SyntaxError.
     * A shape error names the fields that did not validate, never their values.
     */
  private parseGigyaResponse(response: TransportResponse, url: string, context: string): GigyaLoginResult {
    const body = parseJsonBody(response, url, context);
    const result = GigyaLoginResultSchema.safeParse(body);
    if (!result.success) {
      throw new Error(
        `${context}: ${new URL(url).hostname} returned an unexpected response (HTTP ${response.statusCode}, `
        + `missing or malformed: ${describeInvalidFields(result.error)}${describeGigyaError(body)})`,
      );
    }
    return result.data;
  }

  private isRetryableNetworkError(error: NodeJS.ErrnoException): boolean {
    return !!error.code && DaikinMobileOAuth.RETRYABLE_ERROR_CODES.has(error.code);
  }

  /**
     * Turn a bare socket error into something a user can act on. The generic
     * "timed out after 30000ms" gave no hint about which host was unreachable.
     */
  private describeNetworkError(error: NodeJS.ErrnoException, url: string): Error {
    const { hostname } = new URL(url);
    const reason = error.code ? `${error.message} (${error.code})` : error.message;

    if (!this.isRetryableNetworkError(error)) {
      return new Error(`Request to ${hostname} failed: ${reason}`);
    }

    return new Error(
      `Request to ${hostname} failed after ${MAX_RETRY_ATTEMPTS} attempts: ${reason}. `
      + `The Homebridge host could not get a response from https://${hostname}. `
      + 'Verify it is reachable from this host (curl -v), and check for firewall/DNS filtering, '
      + 'broken IPv6 connectivity or a low-MTU link — the Daikin endpoints themselves are usually fine.',
    );
  }

  /**
     * Perform a request, retrying transient network failures with exponential backoff.
     */
  private async httpsRequest(
    url: string,
    options: { method: string; headers?: Record<string, string> },
    postData?: string,
  ): Promise<TransportResponse> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.performHttpsRequest(url, options, postData);
      } catch (error) {
        const err = error as NodeJS.ErrnoException;

        if (attempt >= MAX_RETRY_ATTEMPTS || !this.isRetryableNetworkError(err)) {
          throw this.describeNetworkError(err, url);
        }

        const delay = Math.min(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1), RETRY_MAX_DELAY_MS);
        this.onLog?.(`Request to ${new URL(url).hostname} failed (${err.code}); retrying in ${delay}ms `
          + `(attempt ${attempt + 1}/${MAX_RETRY_ATTEMPTS})`);
        await sleep(delay);
      }
    }
  }

  private performHttpsRequest(
    url: string,
    options: { method: string; headers?: Record<string, string> },
    postData?: string,
  ): Promise<TransportResponse> {
    return httpRequest(url, { method: options.method, headers: options.headers }, postData);
  }
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value ? value : fallback;
}
