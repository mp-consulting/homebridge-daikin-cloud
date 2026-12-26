import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import type { ClientRequest, RequestOptions } from 'node:http';
import {
  CredentialsRejectedError,
  DaikinMobileOAuth,
  RegistrationPendingError,
  findCredentialsRejected,
  isCredentialsRejected,
} from '../../../src/api/daikin-mobile-oauth';
import type { TokenSet } from '../../../src/api/daikin-types';
import * as https from 'node:https';

vi.mock('node:https');
vi.mock('../../../src/api/token-storage', () => ({
  loadTokenFromFile: vi.fn().mockReturnValue(null),
  saveTokenToFile: vi.fn(),
  deleteTokenFile: vi.fn(),
}));

const mockConfig = {
  email: 'john.doe@example.com',
  password: 'test-password',
  tokenFilePath: '/tmp/test-token.json',
};

/**
 * Helper to create a mock HTTPS response with the given status, headers, and body.
 */
function mockHttpsResponse(statusCode: number, body: string, headers: Record<string, string | string[]> = {}) {
  return (_options: unknown, callback: (res: any) => void) => {
    const res = {
      statusCode,
      headers,
      on: vi.fn((event: string, handler: (data?: string) => void) => {
        if (event === 'data') {
          handler(body);
        }
        if (event === 'end') {
          handler();
        }
        return res;
      }),
    };
    callback(res);
    // Only the members DaikinMobileOAuth uses.
    return {
      on: vi.fn().mockReturnThis(),
      write: vi.fn(),
      end: vi.fn(),
      setTimeout: vi.fn(),
      destroy: vi.fn(),
    } as unknown as ClientRequest;
  };
}

/**
 * Helper to create a mock HTTPS request that fails at the socket level, i.e.
 * before any HTTP response is received.
 */
function mockHttpsNetworkError(code: string) {
  return () => {
    const req: any = {
      on: vi.fn((event: string, handler: (err: NodeJS.ErrnoException) => void) => {
        if (event === 'error') {
          const error: NodeJS.ErrnoException = new Error(`connect ${code}`);
          error.code = code;
          setTimeout(() => handler(error), 0);
        }
        return req;
      }),
      write: vi.fn(),
      end: vi.fn(),
      setTimeout: vi.fn(),
      destroy: vi.fn(),
    };
    return req;
  };
}

type MockResponse = ReturnType<typeof mockHttpsResponse>;

/**
 * Replays the given responses in order and records the host and path of each request.
 */
function mockSequence(responses: MockResponse[]): string[] {
  const urls: string[] = [];
  vi.mocked(https.request).mockImplementation(((options: RequestOptions, callback: (res: any) => void) => {
    urls.push(`${options.hostname}${options.path}`);
    const next = responses[urls.length - 1] ?? mockHttpsResponse(500, 'Unexpected call');
    return next(options, callback);
  }) as typeof https.request);
  return urls;
}

const gigyaResponse = (body: Record<string, unknown>) => mockHttpsResponse(200, JSON.stringify(body));
const oidcRedirect = (ctx: string) => mockHttpsResponse(302, '', {
  location: 'https://id.daikin.eu/?context=' + ctx + '&mode=login',
});
const sdkBootstrap = mockHttpsResponse(200, '{}', { 'set-cookie': ['gig_canary=abc; Path=/'] });
const pendingRegistration = gigyaResponse({
  errorCode: 206001,
  errorMessage: 'Account Pending Registration',
  regToken: 'reg-token-abc',
  data: { profile: { countryResidence: 'FR', communicationLanguage: 'fr' } },
  profile: { firstName: 'Jean', lastName: 'Dupont' },
});
const loginSuccess = (loginToken: string) => gigyaResponse({ errorCode: 0, sessionInfo: { login_token: loginToken } });
const codeRedirect = (code: string) => mockHttpsResponse(302, '', { location: 'daikinunified://login?code=' + code });
const tokenResponse = (accessToken: string) => mockHttpsResponse(200, JSON.stringify({
  access_token: accessToken, refresh_token: 'rt', token_type: 'Bearer', expires_in: 3600,
}));

describe('DaikinMobileOAuth', () => {
  let onTokenUpdate: Mock<(tokenSet: TokenSet) => void>;
  let onError: Mock<(error: Error) => void>;
  let onLog: Mock<(message: string) => void>;

  beforeEach(() => {
    vi.clearAllMocks();
    onTokenUpdate = vi.fn();
    onError = vi.fn();
    onLog = vi.fn();
  });

  describe('gigyaLogin - pending registration (206001)', () => {
    it('should complete pending registration when 206001 with regToken is returned', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);
      const urls = mockSequence([
        // The first OAuth transaction reaches 206001 and completes the registration
        oidcRedirect('ctx-1'),
        sdkBootstrap,
        pendingRegistration,
        loginSuccess('login-token-xyz'),
        // A fresh OAuth transaction logs in again, authorizes, and exchanges the code
        oidcRedirect('ctx-2'),
        sdkBootstrap,
        loginSuccess('fresh-login-token'),
        codeRedirect('fresh-auth-code-456'),
        tokenResponse('access-token-final'),
      ]);

      const tokenSet = await oauth.authenticate();

      expect(tokenSet.access_token).toBe('access-token-final');
      expect(onLog).toHaveBeenCalledWith(
        expect.stringContaining('Account has pending registration (206001)'),
      );
      expect(onLog).toHaveBeenCalledWith(
        expect.stringContaining('Pending registration completed successfully'),
      );
      expect(onLog).toHaveBeenCalledWith(
        expect.stringContaining('restarting authentication with a fresh OAuth transaction'),
      );
      expect(urls).toHaveLength(9);
      // Should use existing profile data, not derive from email
      expect(onLog).not.toHaveBeenCalledWith(
        expect.stringContaining('Using derived name'),
      );
    });

    it('should restart even when accounts.register returns no login_token', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);
      const urls = mockSequence([
        oidcRedirect('ctx-1'),
        sdkBootstrap,
        pendingRegistration,
        gigyaResponse({ errorCode: 0, sessionInfo: {} }),
        oidcRedirect('ctx-2'),
        sdkBootstrap,
        loginSuccess('fresh'),
        codeRedirect('fresh-code'),
        tokenResponse('at'),
      ]);

      const tokenSet = await oauth.authenticate();

      expect(tokenSet.access_token).toBe('at');
      expect(urls).toHaveLength(9);
      expect(urls[7]).toContain('context=ctx-2');
      expect(urls[7]).toContain('login_token=fresh');
    });

    it('should stop for good, without registering again, when the restarted login is still pending', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);
      const urls = mockSequence([
        oidcRedirect('ctx-1'),
        sdkBootstrap,
        pendingRegistration,
        gigyaResponse({ errorCode: 0 }),
        oidcRedirect('ctx-2'),
        sdkBootstrap,
        pendingRegistration,
      ]);

      const error = await oauth.authenticate().catch((e: Error) => e);

      expect(error).toBeInstanceOf(RegistrationPendingError);
      expect(isCredentialsRejected(error)).toBe(true);
      expect(findCredentialsRejected(new Error('wrapped', { cause: error }))).toBe(error);
      expect((error as Error).message).toMatch(/^Login failed \(206001\): .*registration of this account is still pending/);
      expect((error as RegistrationPendingError).remedy).toContain('Finish the registration in the Daikin Onecta app');
      expect(urls).toHaveLength(7);
      expect(urls.filter(u => u.includes('accounts.register'))).toHaveLength(1);
    });

    it('should stop for good when 206001 comes with neither a login_token nor a regToken', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);
      const urls = mockSequence([
        oidcRedirect('ctx-1'),
        sdkBootstrap,
        gigyaResponse({ errorCode: 206001, errorMessage: 'Account Pending Registration' }),
      ]);

      await expect(oauth.authenticate()).rejects.toBeInstanceOf(RegistrationPendingError);
      expect(urls).toHaveLength(3);
    });

    it('should not treat rejected credentials as a pending registration', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);
      mockSequence([
        oidcRedirect('ctx-1'),
        sdkBootstrap,
        gigyaResponse({ errorCode: 403042, errorMessage: 'Invalid LoginID' }),
      ]);

      const error = await oauth.authenticate().catch((e: Error) => e);

      expect(error).not.toBeInstanceOf(RegistrationPendingError);
      expect(findCredentialsRejected(error)?.remedy).toBe('Fix the email or password in the plugin settings');
    });

    it('should derive name from email when profile names are missing', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);
      mockSequence([
        oidcRedirect('ctx-1'),
        sdkBootstrap,
        // 206001 with regToken but NO profile names
        gigyaResponse({
          errorCode: 206001,
          errorMessage: 'Account Pending Registration',
          regToken: 'reg-token-abc',
          data: { profile: {} },
        }),
        loginSuccess('login-token-xyz'),
        oidcRedirect('ctx-2'),
        sdkBootstrap,
        loginSuccess('fresh-login-token'),
        codeRedirect('fresh-auth-code'),
        tokenResponse('at'),
      ]);

      await oauth.authenticate();

      // Should derive "John" and "Doe" from john.doe@example.com
      expect(onLog).toHaveBeenCalledWith(
        expect.stringContaining('Using derived name for registration: John Doe'),
      );
    });

    it('should use sessionInfo.login_token from 206001 response if present', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      const requestMock = vi.mocked(https.request);
      let callIndex = 0;

      requestMock.mockImplementation((...args: any[]) => {
        callIndex++;
        const urlArg = typeof args[0] === 'string' ? args[0] : args[0]?.href || '';
        const callback = typeof args[1] === 'function' ? args[1] : args[2];

        if (callIndex === 1) {
          return mockHttpsResponse(302, '', {
            location: 'https://id.daikin.eu/?context=ctx&mode=login',
          })(urlArg, callback);
        }
        if (callIndex === 2) {
          return mockHttpsResponse(200, '{}', {
            'set-cookie': ['gig_canary=abc; Path=/'],
          })(urlArg, callback);
        }
        // gigyaLogin: 206001 but WITH sessionInfo.login_token already present
        if (callIndex === 3) {
          return mockHttpsResponse(200, JSON.stringify({
            errorCode: 206001,
            errorMessage: 'Account Pending Registration',
            sessionInfo: { login_token: 'already-has-token' },
            regToken: 'reg-token-unused',
          }))(urlArg, callback);
        }
        // No registration needed — goes straight to authorize
        if (callIndex === 4) {
          return mockHttpsResponse(302, '', {
            location: 'daikinunified://login?code=auth-code',
          })(urlArg, callback);
        }
        if (callIndex === 5) {
          return mockHttpsResponse(200, JSON.stringify({
            access_token: 'at',
            refresh_token: 'rt',
            token_type: 'Bearer',
            expires_in: 3600,
          }))(urlArg, callback);
        }
        return mockHttpsResponse(500, 'Unexpected')(urlArg, callback);
      });

      const tokenSet = await oauth.authenticate();

      expect(tokenSet.access_token).toBe('at');
      // Should NOT have called completePendingRegistration
      expect(onLog).not.toHaveBeenCalledWith(
        expect.stringContaining('Completing pending registration'),
      );
      // Total calls: oidc + bootstrap + login + authorize + token exchange = 5 (not 6)
      expect(callIndex).toBe(5);
    });

    it('should throw if registration completion fails', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      const requestMock = vi.mocked(https.request);
      let callIndex = 0;

      requestMock.mockImplementation((...args: any[]) => {
        callIndex++;
        const urlArg = typeof args[0] === 'string' ? args[0] : args[0]?.href || '';
        const callback = typeof args[1] === 'function' ? args[1] : args[2];

        if (callIndex === 1) {
          return mockHttpsResponse(302, '', {
            location: 'https://id.daikin.eu/?context=ctx&mode=login',
          })(urlArg, callback);
        }
        if (callIndex === 2) {
          return mockHttpsResponse(200, '{}', {
            'set-cookie': ['gig_canary=abc; Path=/'],
          })(urlArg, callback);
        }
        // gigyaLogin: 206001
        if (callIndex === 3) {
          return mockHttpsResponse(200, JSON.stringify({
            errorCode: 206001,
            regToken: 'reg-token-abc',
            data: { profile: {} },
          }))(urlArg, callback);
        }
        // completePendingRegistration: fails
        if (callIndex === 4) {
          return mockHttpsResponse(200, JSON.stringify({
            errorCode: 400006,
            errorMessage: 'Unallowed value',
          }))(urlArg, callback);
        }
        return mockHttpsResponse(500, 'Unexpected')(urlArg, callback);
      });

      await expect(oauth.authenticate()).rejects.toThrow(
        'Registration completion failed (400006): Unallowed value',
      );
    });

    it('should throw original error for non-206001 error codes', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      const requestMock = vi.mocked(https.request);
      let callIndex = 0;

      requestMock.mockImplementation((...args: any[]) => {
        callIndex++;
        const urlArg = typeof args[0] === 'string' ? args[0] : args[0]?.href || '';
        const callback = typeof args[1] === 'function' ? args[1] : args[2];

        if (callIndex === 1) {
          return mockHttpsResponse(302, '', {
            location: 'https://id.daikin.eu/?context=ctx&mode=login',
          })(urlArg, callback);
        }
        if (callIndex === 2) {
          return mockHttpsResponse(200, '{}', {
            'set-cookie': ['gig_canary=abc; Path=/'],
          })(urlArg, callback);
        }
        // gigyaLogin: different error (invalid credentials)
        if (callIndex === 3) {
          return mockHttpsResponse(200, JSON.stringify({
            errorCode: 403042,
            errorMessage: 'Invalid LoginID',
          }))(urlArg, callback);
        }
        return mockHttpsResponse(500, 'Unexpected')(urlArg, callback);
      });

      const error = await oauth.authenticate().catch((e: Error) => e);
      expect(error).toBeInstanceOf(CredentialsRejectedError);
      expect((error as Error).message).toBe('Login failed (403042): Invalid LoginID');
    });
  });

  describe('unexpected Gigya responses', () => {
    const loginError = (loginBody: string) => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);
      mockSequence([oidcRedirect('ctx-1'), sdkBootstrap, mockHttpsResponse(200, loginBody)]);
      return oauth.authenticate().catch((e: Error) => e) as Promise<Error>;
    };

    it('should name the malformed fields without their values', async () => {
      const error = await loginError(JSON.stringify({
        errorCode: 0,
        regToken: 12345,
        profile: { firstName: { secret: 'first-name-value' } },
        sessionInfo: { login_token: ['token-value'] },
      }));

      expect(error.message).toBe(
        'Login failed: cdc.daikin.eu returned an unexpected response '
        + '(HTTP 200, missing or malformed: regToken, profile.firstName, sessionInfo.login_token; Gigya error 0)',
      );
      expect(error.message).not.toMatch(/12345|first-name-value|token-value/);
    });

    it('should report a missing errorCode', async () => {
      const error = await loginError(JSON.stringify({ statusCode: 200, UID: 'uid-value' }));

      expect(error.message).toBe(
        'Login failed: cdc.daikin.eu returned an unexpected response (HTTP 200, missing or malformed: errorCode)',
      );
    });

    it('should report a JSON body that is not an object', async () => {
      const error = await loginError('[]');

      expect(error.message).toContain('missing or malformed: (body)');
    });

    it('should include the Gigya errorCode and errorMessage of a body that does not validate', async () => {
      const error = await loginError(JSON.stringify({
        errorCode: 400006,
        errorMessage: 'Invalid parameter value',
        errorDetails: { field: 'detail-value' },
        sessionInfo: 'session-value',
      }));

      expect(error.message).toBe(
        'Login failed: cdc.daikin.eu returned an unexpected response '
        + '(HTTP 200, missing or malformed: errorDetails, sessionInfo; Gigya error 400006: Invalid parameter value)',
      );
      expect(error.message).not.toMatch(/detail-value|session-value/);
    });

    it('should surface a Gigya error response without sessionInfo or UID as its own error', async () => {
      // The documented error shape: no sessionInfo, no UID, no profile
      const error = await loginError(JSON.stringify({
        callId: 'call-id',
        errorCode: 500001,
        errorDetails: 'Internal server error',
        errorMessage: 'General Server Error',
        apiVersion: 2,
        statusCode: 500,
        statusReason: 'Internal Server Error',
        time: '2026-01-01T00:00:00.000Z',
      }));

      expect(error.message).toBe('Login failed (500001): General Server Error');
      expect(isCredentialsRejected(error)).toBe(false);
    });
  });

  describe('network resilience', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('should send a User-Agent header (WAFs drop requests without one)', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      vi.mocked(https.request).mockImplementation((...args: any[]) => {
        const urlArg = typeof args[0] === 'string' ? args[0] : args[0]?.href || '';
        const callback = typeof args[1] === 'function' ? args[1] : args[2];
        return mockHttpsResponse(302, '', {
          location: 'https://id.daikin.eu/?context=ctx&mode=login',
        })(urlArg, callback);
      });

      await oauth.authenticate().catch(() => undefined);

      const options = vi.mocked(https.request).mock.calls[0][0] as any;
      expect(options.headers['User-Agent']).toBeTruthy();
      // A browser UA on a Node TLS fingerprint trips AWS WAF Bot Control's
      // impersonation-mismatch rule (issue #6), so never claim to be one.
      expect(options.headers['User-Agent']).not.toMatch(/Mozilla|Chrome|Safari|Firefox/);
    });

    it('should offer the generic OpenSSL cipher list, not the Node-specific one (issue #6)', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      vi.mocked(https.request).mockImplementation((...args: any[]) => {
        const urlArg = typeof args[0] === 'string' ? args[0] : args[0]?.href || '';
        const callback = typeof args[1] === 'function' ? args[1] : args[2];
        return mockHttpsResponse(302, '', {
          location: 'https://id.daikin.eu/?context=ctx&mode=login',
        })(urlArg, callback);
      });

      await oauth.authenticate().catch(() => undefined);

      const options = vi.mocked(https.request).mock.calls[0][0] as any;
      expect(options.ciphers).toBe('DEFAULT');
    });

    it('should use Happy Eyeballs so broken IPv6 does not stall the connect', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      vi.mocked(https.request).mockImplementation((...args: any[]) => {
        const urlArg = typeof args[0] === 'string' ? args[0] : args[0]?.href || '';
        const callback = typeof args[1] === 'function' ? args[1] : args[2];
        return mockHttpsResponse(302, '', {
          location: 'https://id.daikin.eu/?context=ctx&mode=login',
        })(urlArg, callback);
      });

      await oauth.authenticate().catch(() => undefined);

      const options = vi.mocked(https.request).mock.calls[0][0] as any;
      expect(options.autoSelectFamily).toBe(true);
    });

    it('should retry transient network failures and report the unreachable host', async () => {
      vi.useFakeTimers();
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      vi.mocked(https.request).mockImplementation(() => mockHttpsNetworkError('ETIMEDOUT')());

      const promise = oauth.authenticate();
      const assertion = expect(promise).rejects.toThrow(/cdc\.daikin\.eu.*after 3 attempts/s);
      await vi.runAllTimersAsync();
      await assertion;

      expect(vi.mocked(https.request)).toHaveBeenCalledTimes(3);
      expect(onLog).toHaveBeenCalledWith(expect.stringContaining('retrying in'));
    });

    it('should succeed when a retry recovers from a transient failure', async () => {
      vi.useFakeTimers();
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      let failuresLeft = 1;
      let step = 0;

      vi.mocked(https.request).mockImplementation((...args: any[]) => {
        if (failuresLeft > 0) {
          failuresLeft--;
          return mockHttpsNetworkError('ECONNRESET')() as any;
        }

        step++;
        const urlArg = typeof args[0] === 'string' ? args[0] : args[0]?.href || '';
        const callback = typeof args[1] === 'function' ? args[1] : args[2];

        if (step === 1) {
          return mockHttpsResponse(302, '', {
            location: 'https://id.daikin.eu/?context=ctx&mode=login',
          })(urlArg, callback);
        }
        if (step === 2) {
          return mockHttpsResponse(200, '{}', { 'set-cookie': ['gig_canary=abc; Path=/'] })(urlArg, callback);
        }
        if (step === 3) {
          return mockHttpsResponse(200, JSON.stringify({
            errorCode: 0,
            sessionInfo: { login_token: 'login-token-xyz' },
          }))(urlArg, callback);
        }
        if (step === 4) {
          return mockHttpsResponse(302, '', { location: 'daikinunified://login?code=auth-code-456' })(urlArg, callback);
        }
        return mockHttpsResponse(200, JSON.stringify({
          access_token: 'access-token-final',
          token_type: 'Bearer',
          expires_in: 3600,
        }))(urlArg, callback);
      });

      const promise = oauth.authenticate();
      await vi.runAllTimersAsync();

      await expect(promise).resolves.toMatchObject({ access_token: 'access-token-final' });
    });

    it('should report a non-JSON token response instead of a JSON parse error', async () => {
      const oauth = new DaikinMobileOAuth(mockConfig, onTokenUpdate, onError, onLog);

      let step = 0;
      vi.mocked(https.request).mockImplementation((...args: any[]) => {
        step++;
        const urlArg = typeof args[0] === 'string' ? args[0] : args[0]?.href || '';
        const callback = typeof args[1] === 'function' ? args[1] : args[2];

        if (step === 1) {
          return mockHttpsResponse(302, '', {
            location: 'https://id.daikin.eu/?context=ctx&mode=login',
          })(urlArg, callback);
        }
        if (step === 2) {
          return mockHttpsResponse(200, '{}', { 'set-cookie': ['gig_canary=abc; Path=/'] })(urlArg, callback);
        }
        if (step === 3) {
          return mockHttpsResponse(200, JSON.stringify({
            errorCode: 0,
            sessionInfo: { login_token: 'login-token-xyz' },
          }))(urlArg, callback);
        }
        if (step === 4) {
          return mockHttpsResponse(302, '', { location: 'daikinunified://login?code=auth-code-456' })(urlArg, callback);
        }
        // The token endpoint answers with a CloudFront error page, not JSON
        return mockHttpsResponse(403, '<!DOCTYPE html><html>Forbidden</html>')(urlArg, callback);
      });

      await expect(oauth.authenticate()).rejects.toThrow(
        /Token exchange failed: idp\.onecta\.daikineurope\.com returned a non-JSON response \(HTTP 403\)/,
      );
    });
  });
});
