# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Temperature sensors** (`showRoomTemperatureSensor`, `showOutdoorTemperatureSensor`): the room and outdoor temperatures the unit reports can each appear in the Home app as their own temperature sensor tile. Useful for Altherma heat pumps, whose main tile shows the leaving water temperature. Both are off by default and only appear when the device reports the reading (#38).
- **Outdoor temperature sensor as its own accessory**: the outdoor sensor is a separate accessory named "<device name> Outdoor Temperature", so it can be put in another room than the indoor unit. The room sensor stays part of the indoor unit. There is one outdoor accessory per device that reports the reading: Daikin does not say which indoor units share an outdoor unit, so a multi-split system gets one per indoor unit.
- **Intelligent Eye switch** (`showIntelligentEyeMode`): turns the unit's Intelligent Eye function on or off, for units that report it. Follows `showExtraFeatures`. It does not report motion to HomeKit (#9).
- **Separate swing switches** (`showVerticalSwingSwitch`, `showHorizontalSwingSwitch`): up-down and left-right swing can each have their own switch, for units that support them. Both are off by default and do not follow `showExtraFeatures`. The Oscillation switch and the built-in swing toggle still change both (#42).
- **Comfort airflow switch** (`showComfortAirflowSwitch`): directs the air away from people, for units that offer it. Off by default and does not follow `showExtraFeatures`. Comfort airflow is a setting of the up-down flap, so it replaces the up-down swing while it is on.

## [1.8.6] - 2026-12-26

### Fixed

- **Mobile app login**: an account whose Daikin registration is still pending (Gigya code 206001) now signs in. The plugin completes the registration, then starts the login again from the beginning instead of reusing the token of the abandoned attempt. Thanks to @nawak88 (#37).
- **Mobile app login**: when the registration cannot be completed, the plugin stops and says to finish it in the Daikin Onecta app, instead of repeating the login on every retry. The settings page login test shows the same message.
- **Mobile app login**: an unexpected answer from Daikin's login service now names the missing or malformed fields and Daikin's error code and message, instead of only "unexpected response (HTTP 200)" (#44).
- **Mobile app mode**: when Daikin no longer accepts the refresh token, the plugin logs in again with the configured email and password instead of failing every request until Homebridge is restarted. Credentials Daikin rejected are not sent again.
- **Startup**: when the Daikin cloud is unreachable at boot, device discovery is retried (after one minute, doubling up to five) instead of leaving the plugin without accessories until a restart.
- **WebSocket**: group characteristic updates are no longer dropped; they trigger a device refresh.

### Notes

- Dependencies: `ws` 8.23.4 and `@homebridge/plugin-ui-utils` 2.3.1, plus development dependency updates. Tests now pass on Windows.

## [1.8.5] - 2026-10-22

### Changed

- **Daikin API**: `zod` 4.6.7, the library that validates Daikin API responses (patch release).

### Notes

- Development dependencies: vitest 5.0.5, ESLint 10.13, typescript-eslint 8.71.2, `@types/node` 26.6.5, vite 8.3.4 and `bootstrap-icons` 1.13.2. The settings page bundles `bootstrap-icons`, but 1.13.2 changes no icons.

## [1.8.4] - 2026-10-22

### Changed

- **Assistant** uses `@mp-consulting/homebridge-ai-core` 2.2.0. Cancelling an Assistant request now stops the provider call instead of letting it run to the end. Provider requests are retried on network errors, HTTP 408, 429 and 5xx (`maxRetries` in the `HomebridgeAiKit` block, default 2, 0 turns it off). OpenAI uses the Responses API by default (`openaiApi: 'chat'` keeps Chat Completions for proxies and local servers), and Claude requests use prompt caching. The default OpenAI model is now `gpt-6.1-sol` and the default Gemini model `gemini-3.8-flash`; configs that name a model are unaffected.

## [1.8.3] - 2026-10-21

### Fixed

- **Settings page**: the "Manual entry" fallback for the sign-in callback opens again (it relied on Bootstrap's JavaScript, which the Homebridge UI does not load).
- **Settings page**: a new error or status message is no longer hidden early by the timer of the previous one, long errors and unit names wrap instead of overflowing, the force-update delay accepts only the 5–300s the config schema allows, operation modes read "Fan only" rather than "FanOnly", device counts are pluralised and rate limits use thousands separators.

### Changed

- **Settings page** uses `@mp-consulting/homebridge-ui-kit` 1.4.0: long device names wrap to two lines, tabs scroll instead of wrapping, buttons press in, hover effects only apply with a mouse or trackpad, dialogs and toasts ease in and out, and the Assistant glow no longer repaints every frame.
- **Settings page**: the loading overlay only appears for requests slower than 300ms, errors slide in, and the setup steps fill their connector and pop the final check (opacity only with reduced motion). Countdown digits no longer jitter.

## [1.8.2] - 2026-10-04

### Fixed

- **Assistant suggested-config header in narrow panels** (`@mp-consulting/homebridge-ui-kit` 1.2.2). The header of the suggested config diff now wraps like the answer panel header: the title stays next to the "Assistant" badge only when there is room for it, otherwise it moves onto its own line below the badge (with the +/− stats at its end), so in a narrow panel it is no longer squeezed and broken word by word. Normal widths are unchanged.

### Changed

- **The publish workflow skips a version that is already on npm**, so re-running it (or a release whose version was already published) no longer fails on `npm publish`.

## [1.8.1] - 2026-10-04

### Fixed

- **Assistant answer panel layout.** The UI now uses `@mp-consulting/homebridge-ui-kit` 1.2.1, whose Assistant panel fills its slot (`width: 100%`, `box-sizing: border-box`, `min-width: 0`), so it can never force a device row wider than the list, and whose header wraps, so a long title (e.g. "Why does <long unit name> need attention?") moves below the "Assistant" badge instead of being squeezed next to it. The plugin's answer slots were already full-width lines below each device row and each error, with no scroll box or max height that could clip them, so the markup is unchanged.

## [1.8.0] - 2026-10-04

### Removed

- **Node.js 20 is no longer supported.** The plugin now requires Node.js 22.10+, 24 or 26, matching `@mp-consulting/homebridge-ai-core` (the Assistant's runtime dependency since 1.7.0), so installing on Node 20 no longer gives an engine warning for a dependency. Node.js 20 reached end of life in April 2026; update Node before updating the plugin. CI no longer tests Node 20.

## [1.7.0] - 2026-10-04

### Added

- **Assistant in the settings UI.** When an AI provider is set up in Homebridge AI Kit (the shared `HomebridgeAiKit` platform block), an **Explain** button appears next to a failed connection test, a failed Mobile App login, a Developer Portal login that cannot start or complete, a failed device list, and units the Onecta cloud reports as offline. The explanation streams into an Assistant panel, with Daikin context (Developer Portal vs Mobile App, callback server, API quotas, common errors such as `invalid_grant`, 429 and 502/503/504). Only the error, the authentication method, polling/WebSocket/transport settings and non-sensitive unit facts (name, device ID, model, type, online flag, feature switches) are sent: never the Daikin login, Client ID/Secret, tokens or addresses; e-mail and IP addresses in error messages are masked. Without the AI Kit nothing changes, apart from a small tip in the Settings tab.
- **Describe Your Setup** (Settings tab): describe a change in plain language and the Assistant proposes a config diff to apply or reject. Credentials and the callback/bind addresses are kept out of the request and merged back on apply.
- `homebridge-ui/assistant.js` registers the `/ai/status`, `/ai/explain`, `/ai/ask` and `/ai/config` routes with `registerAiRoutes` from `@mp-consulting/homebridge-ai-core/plugin` (new runtime dependency: the slim core of Homebridge AI Kit, so the plugin does not pull in the MCP SDK, socket.io or a second copy of zod). The UI server is CommonJS and ai-core is ESM-only, so it is loaded with `import()`; the server reports ready once the routes are registered, and the UI simply hides the Assistant if ai-core cannot be loaded.

### Changed

- **UI assets are copied with `mp-ui-kit-copy --vendor`** from `@mp-consulting/homebridge-ui-kit` 1.2.0 instead of a hand-written copy script; `homebridge-ui/public/lib/` keeps the same layout and now also contains `ai.css`.

## [1.6.3] - 2026-10-03

### Changed

- **Dependabot is enabled.** It opens pull requests for outdated npm dependencies (weekly) and GitHub Actions (monthly), and GitHub now alerts on and fixes vulnerable dependencies. The plugin itself is unchanged.

## [1.6.2] - 2026-10-03

### Fixed

- **Config UI icons were invisible**: the settings UI uses Bootstrap Icons (header, phone, check and lock icons) but never loaded the icon font, relying on Homebridge to provide it — and neither homebridge-config-ui-x nor the glass UI ships Bootstrap Icons. The font is now self-hosted in `homebridge-ui/public/lib`, like the other @mp-consulting plugins.

### Changed

- **Support footer rendered by the UI kit**: the GitHub / npm links at the bottom of the config UI are now drawn by `MpKit.Footer.render` instead of hand-written markup, so every @mp-consulting plugin shows the same links, separators and icons.
- **`@mp-consulting/homebridge-ui-kit` 1.1.0**: helper output is HTML-escaped, settings cards and tab borders are visible in the light theme, the active tab keeps WCAG AA contrast in dark mode, and the footer icons are inline SVG so they no longer depend on an icon font.

## [1.6.1] - 2026-10-03

### Fixed

- **Settings UI failed to start on Node 22.10/22.11 and Node 20.5-20.18**: `@homebridge/plugin-ui-utils` is ESM-only and was loaded with `require()`, which those versions do not support for ES modules. The UI server now falls back to `import()`. (Present since the dependency moved to v2; the plugin itself was not affected.)

### Tests

- CI now starts the settings UI server on the minimum supported Node versions and makes a request (`npm run smoke:ui`).

## [1.6.0] - 2026-10-03

### Security

- **OAuth callback page XSS**: values reflected on the callback page are now HTML-escaped, the `state` parameter is required (and checked) before an `error` response is handled, and the page is served with a restrictive Content-Security-Policy.
- **OAuth callback server exposure**: the callback server now honours `oidcCallbackServerBindAddr` (default `0.0.0.0`) and stops automatically after 10 minutes. The settings UI refuses to start authentication with a loopback bind address and a non-loopback callback address, since the browser's redirect could never reach it.
- **Manual callback** (pasting the redirect URL) now requires a matching `state`.
- **curl transport hardening**: header and body values containing CR, LF or NUL are rejected, and curl runs with `-q` (no user `.curlrc`) and `--proto =https`.
- **URL path segments** (device and management-point IDs) are now percent-encoded.
- **Token files** are written atomically and `0600` permissions are enforced on existing files.
- **Settings UI**: values inserted via `innerHTML` are escaped.
- The authorization URL (which carries the OAuth `state`) is no longer logged.

### Fixed

- **Polling interval leak** that stacked timers and multiplied API calls over time; polling also no longer restarts after Homebridge shutdown.
- **Update failures logged as `{}`**: errors are now logged with their message.
- The rate-limit warning now also fires when 0 calls remain.
- **Altherma Powerful switch could be removed** by the climate-control feature manager: switches are now looked up by subtype and switches owned by other features are preserved.
- **WebSocket reconnect flapping**: the backoff resets only after 60 s of stable connection and reconnects are jittered; fixed a possible crash when shutting down during the handshake.
- **Altherma hot water tank** can be turned back on from HomeKit by choosing a heat/auto mode.
- The capability log reported every feature as supported.
- `config.schema.json` was missing 8 feature toggles and stated a 5000/day Mobile App limit (it is 3000).

### Performance

- While the WebSocket is connected, polling stretches to at least 60 minutes and forced refreshes after HomeKit writes are skipped (push updates already deliver the change).
- Polling GETs are no longer retried on 502/503/504 (the next poll is the retry), and consecutive poll failures back off the poll interval exponentially.
- Rapid HomeKit writes to the same setting are coalesced into a single API call.
- AUTO-mode threshold sync runs once per update, and equality guards skip redundant work when values have not changed.
- Settings UI: concurrent device-list requests are deduplicated and the list is cached for 5 minutes; the rate-limit display reads a status file written by the plugin instead of calling the API.

### Changed

- Removed the unused `class-validator` dependency.
- Removed the outdated planning docs (`docs/NEXT_STEPS.md`, `docs/IMPROVEMENTS_SUMMARY.md`, `docs/IMPLEMENTATION_GUIDE.md`) and the empty `config.md`.
- Removed `UpdateMapper`: WebSocket updates are applied to the device, which emits `'updated'` and refreshes the accessory.
- Both OAuth flows share a single token client.
- `ClimateControlService` split into focused modules (`src/services/climate-control/`).
- `ConfigManager` is the single source of plugin configuration.

### Tests

- Test suite grew from 246 to 541+ tests; the custom UI server (`homebridge-ui/server.js`) is now tested.
- CI enforces coverage thresholds, smoke-tests the minimum supported Node versions (20.5.0, 22.10.0), and the publish workflow runs lint, build and tests before publishing.

## [1.5.2] - 2026-09-10

### Changed

- **Dependencies**: Updated all dependencies to latest compatible versions, including `zod` ^4.5.4, `ws` ^8.21.3 and `@homebridge/plugin-ui-utils` ^2.2.6, plus dev-only major bumps for `vitest` (4→5) and `@types/node` (25→26).

## [1.5.1] - 2026-08-16

### Fixed

- **Restored Node.js 20 support** ([#6](https://github.com/mp-consulting/homebridge-daikin-cloud/issues/6)): `engines.node` had dropped the 20.x line in v1.3.30 as housekeeping, not for any technical reason. The side effect only surfaced now: HOOBS and Homebridge plugin browsers filter the registry by `engines`, so hosts running Node 20 stopped being offered new versions altogether, and a manual `npm install` warned `EBADENGINE`. That left exactly the users hitting the WAF blocking in #6 unable to install the v1.5.0 curl transport built to fix it. Nothing in the plugin requires Node 22+ — the build targets ES2022 and no runtime dependency asks for more — and the full test suite passes on Node 20, which is now back in the CI matrix alongside 22, 24 and 26.

  Note that Node 20 reached end-of-life in April 2026 and receives no further security patches; it is supported here for compatibility with appliance-style hosts that pin it, and upgrading remains recommended where possible.

## [1.5.0] - 2026-08-15

### Added

- **curl transport as a WAF-fingerprint escape hatch** (`httpTransport: "curl"`, or env `DAIKIN_HTTP_TRANSPORT=curl`) ([#6](https://github.com/mp-consulting/homebridge-daikin-cloud/issues/6)): on some networks the WAF in front of the Daikin endpoints drops Node's TLS ClientHello outright — the handshake completes, then no HTTP response ever arrives — and field testing showed that matching the cipher list and User-Agent (v1.3.33) is not enough: the fingerprint parts Node cannot change (extension order, ALPN set) are still being matched. The new opt-in transport routes every plugin HTTP request (mobile auth, developer-portal OAuth, Onecta API — and the setup wizard in the custom UI) through the system `curl` binary, whose fingerprint passes on those networks. Secrets never touch the command line: URL, headers and body travel via a 0600 config file in a private temp dir, and curl exit codes map onto Node-style error codes so retry/backoff behaves identically. Selectable in the custom UI (Settings → Network) and the config schema; requires the `curl` binary. WebSocket connections still use Node TLS — disable WebSocket if it cannot connect on such a network.

### Changed

- All HTTP requests now go through a single shared transport layer (`node` mode is the default and behaves exactly as before), replacing three separate `https.request` implementations.

## [1.4.0] - 2026-08-15

### Added

- **Manage gateway firmware updates from HomeKit** (`showFirmwareUpdateSwitch`): the plugin now detects when Daikin stages a firmware update for a unit (the gateway management point's `firmwareUpdate` characteristic, which only appears while an update is available) and logs the staged version and description. A new "Firmware Update" switch installs it via the dedicated `PUT …/management-points/gateway/firmware/{firmwareId}` endpoint — the same mechanism the official Onecta app uses — so updates no longer require the Daikin app. The switch stays ON while the update runs (`firmwareUpdateStatus: in-progress`) and the outcome (`succeeded`/`failed`) is logged. Turning it on with nothing staged, or off mid-update, is a safe no-op that snaps the switch back to reality. Deliberately excluded from the legacy `showExtraFeatures` catch-all — it must be enabled explicitly (config schema and custom UI both expose the toggle), so an "all switches on" scene can never trigger an install.
- **Firmware version in accessory details**: each accessory's HomeKit information now shows the gateway's real firmware version (e.g. `4.0.3`) as its Firmware Revision.

### Changed

- **Actionable message for writes rejected while a unit is locked**: commands sent while a unit is powered off, mid-firmware-update, or controlled elsewhere used to surface as raw `Bad Request (400): {"code":"READ_ONLY_CHARACTERISTIC",…}` JSON. The log now explains the unit is temporarily read-only and will accept commands again once back online.

## [1.3.33] - 2026-08-15

### Fixed

- **Auth requests silently dropped by the WAF in front of the Daikin endpoints** ([#6](https://github.com/mp-consulting/homebridge-daikin-cloud/issues/6)): for some users the TLS handshake to `idp.onecta.daikineurope.com` or `cdc.daikin.eu` completed but no HTTP response ever arrived, so every attempt died at the 30s timeout — while `curl` from the same host worked. Two client-identification signals caused this. First, Node's hand-picked default cipher list produces the canonical "Node.js" TLS ClientHello fingerprint (JA3), which bot-control WAFs single out; all plugin requests now offer OpenSSL's `DEFAULT` cipher list instead, yielding the generic OpenSSL fingerprint shared by curl and countless other clients. Second, v1.3.32 sent a Chrome `User-Agent` — a browser UA on a non-browser TLS fingerprint trips the WAF's impersonation-mismatch rule, which is why Gigya started failing for users it had previously worked for. The plugin now identifies as `okhttp/4.12.0`, matching the official Onecta app whose OAuth client the mobile flow already emulates. Both knobs are overridable without a rebuild via `DAIKIN_TLS_CIPHERS` and `DAIKIN_USER_AGENT`. The same defaults now also apply to the Developer Portal OAuth flow, the Onecta API client and the WebSocket connection, which previously sent no `User-Agent` and used Node's default ciphers.

## [1.3.32] - 2026-08-15

### Fixed

- **README documented the wrong config keys for Mobile App mode** ([#7](https://github.com/mp-consulting/homebridge-daikin-cloud/issues/7)): the Configuration Options table listed `email`/`password`, while the code, `config.schema.json` and the custom UI have always used `daikinEmail`/`daikinPassword`. A config written against the README looked complete but produced only a generic `Daikin email and/or password not configured` warning, with nothing pointing at the field names. The table is corrected, the Mobile App setup section now shows a full `config.json` example, and the startup warning names the exact keys it expects. `email`/`password` are also accepted as deprecated aliases — configs already written against the old docs keep working, with a warning telling you to rename them.

### Changed

- **Mobile OAuth requests survive transient network failures** ([#6](https://github.com/mp-consulting/homebridge-daikin-cloud/issues/6)): every step of the mobile auth flow now retries socket-level failures (timeouts, resets, DNS hiccups) up to `MAX_RETRY_ATTEMPTS` with exponential backoff, instead of giving up on the first one. Requests also carry a `User-Agent` — Node sends none by default, and WAFs in front of the Daikin endpoints are known to silently drop such requests — and enable Happy Eyeballs (`autoSelectFamily`), so hosts advertising broken IPv6 fall back to IPv4 rather than stalling until the timeout. Failures now name the unreachable host and the likely causes rather than reporting a bare `Mobile OAuth request timed out after 30000ms`, and a non-JSON reply (e.g. a CloudFront error page) is reported with its status and body instead of surfacing as `Unexpected end of JSON input`.

## [1.3.31] - 2026-08-10

### Fixed

- **The Homebridge log showed `[DaikinCloud]` instead of `[Daikin Cloud]`**: Homebridge derives a plugin's log prefix from `name` in its platform config, falling back to the plugin alias when that key is absent. `config.schema.json` had no `name` property at all, so the settings form never offered the field and nothing ever wrote it into `config.json`. `name` is now the first control in the form and defaults to `Daikin Cloud`. The custom UI's first-run fallback also seeds the name when no platform block exists yet.

## [1.3.30] - 2026-08-09

### Changed

- **Node.js support is now `^22.10.0 || ^24.0.0 || ^26.0.0`**: adds Node 26, which Homebridge 2.3.0 supports as of this release, and drops Node 20. Homebridge 2.x has never accepted Node 20 (it has required `^22 || ^24` since 2.0.0), so the previous range advertised a combination that could not actually run. CI now builds on Node 22.x, 24.x and 26.x.

## [1.3.27] - 2026-07-04

### Fixed

- **Fan mode reverting from auto/quiet to fixed when adjusting other characteristics** ([#4](https://github.com/mp-consulting/homebridge-daikin-cloud/issues/4)): HomeKit hubs replay a service's cached `RotationSpeed` as a "cache verification" write whenever another characteristic on the same `HeaterCooler` changes (e.g. adjusting the target temperature). Because `handleRotationSpeedSet` unconditionally flipped `fanSpeed/currentMode` to `fixed`, that replay silently kicked the unit out of `auto`/`quiet` back to a fixed speed. Three changes stop this: (1) `refreshValues` and (2) the initial characteristic seed now only push `RotationSpeed` to HomeKit when the device is actually in `fixed` mode, so the cache is never seeded with a misleading value; and (3) `handleRotationSpeedSet` skips the write when the device is in `auto`/`quiet` mode and the incoming speed already matches the stored fixed value — the signature of a cache replay rather than a real user change. Genuine slider moves to a different speed still switch to fixed mode as before. Thanks to @stoyanov-x for the detailed report and reference implementation.

## [1.3.25] - 2026-05-29

### Added

- **Oscillation switch** (`showOscillationSwitch`): exposes fan oscillation (swing) as its own HomeKit switch, in addition to the built-in `SwingMode` on the HeaterCooler. When the accessory is grouped into a single tile in the Home app, Apple hides the built-in swing toggle (and the fan speed slider) — a standalone switch keeps oscillation toggleable from the grouped view. ON sets both fan-direction axes to `swing`, OFF to `stop`, mirroring the existing `SwingMode` handlers so the two stay in sync. Honors both the per-feature toggle and the legacy `showExtraFeatures` flag.
- **Separate Fan tile** (`showSeparateFanControl`): exposes fan speed and oscillation as a standalone `Fanv2` service, so both controls stay visible even when the air conditioner is grouped into a single tile. Its `Active` mirrors the unit on/off and its `RotationSpeed`/`SwingMode` reuse the HeaterCooler handlers. Only added when the device exposes a fixed fan speed and/or swing; defaults off and is never enabled implicitly by `showExtraFeatures`.
- Both options are configurable from the plugin's custom UI (Features tab), not just the fallback schema form.

### Fixed

- **Auto fan mode switch not turning off when moving the fan speed slider**: `setData` wrote to the cloud but never updated the in-memory cache, so reads returned the stale value until the next poll (up to a minute on Developer Portal). Moving the slider flips `fanSpeed/currentMode` to `fixed`, but the Auto fan mode switch kept reading `auto` and stayed on. `setData` now optimistically applies each successful write to the local cache, and `handleRotationSpeedSet` refreshes the fan-mode switches immediately — so the Auto fan (and Indoor quiet) switch reflects the change at once instead of waiting for a poll. The next full poll reconciles any drift.

## [1.3.24] - 2026-05-29

### Added

- **Auto fan mode switch** (`showAutoFanMode`): exposes Daikin's automatic fan-speed mode as a HomeKit switch. HomeKit's HeaterCooler `RotationSpeed` is a single 0-100% slider with no native concept of an "Auto" fan mode, so Auto is surfaced as its own switch next to the manual speed slider and the existing Indoor quiet switch. Turning it ON sets `fanSpeed/currentMode` to `auto`; OFF returns it to `fixed` (manual). The switch only appears when the current operation mode advertises both `auto` and `fixed`, moving the speed slider flips it back off, and it stays mutually exclusive with the Indoor quiet switch via the existing `FeatureManager.refreshAll()` refresh path. Honors both the per-feature toggle and the legacy `showExtraFeatures` flag.

## [1.3.23] - 2026-05-28

### Fixed

- **Auto mode showing stale setpoint in the Daikin app**: HomeKit HeaterCooler exposes Auto as a temperature range (heating threshold + cooling threshold), while Daikin's auto operationMode uses a single setpoint. The threshold setters now also mirror the heating/cooling midpoint to `/operationModes/auto/setpoints/roomTemperature` whenever the device exposes one, so the Daikin app reflects the HomeKit choice instead of keeping a stale value (e.g. "auto 25°" after setting HomeKit to 19-21°). Best-effort: failures (Altherma's `weatherDependentHeatingFixedCooling` doesn't resolve a setpoint for auto, etc.) silently skip the sync — the primary heating/cooling write still succeeds.
- **CI lint**: a debug template literal in `handleRotationSpeedGet` exceeded the 160-char `max-len` rule. Local builds passed only because of a stale `.eslintcache`; CI caught it on the v1.3.22 release. The line is split now.

## [1.3.22] - 2026-05-28

### Fixed

- **RotationSpeed 400 errors**: Zod 4 silently stripped `minValue`/`maxValue`/`stepValue` from `fanSpeed.modes.*` because the schema only declared `value`. `setProps` then ran with `undefined` ranges, the iOS slider kept its 0-100 default, and Daikin rejected values like 36/93/100 with `INVALID_CHARACTERISTIC_VALUE`. Schema now wraps every nested characteristic object with a `chr()` helper (`z.object(...).loose()`) so unknown metadata Daikin returns (`settable`, `ref`, `unit`, `values`, …) survives parsing across the board.
- **WebSocket data destruction**: `applyWebSocketUpdate` now deep-merges partial sub-trees instead of replacing whole `value` objects. Daikin pushes characteristics like `fanControl` with only the changed `operationMode`/sub-path — the previous assignment-style update wiped every sibling out of memory until the next 5-min poll, causing `hasSwingModeFeature` to flap and HomeKit setters to silently skip writes with `value === undefined`.
- **RotationSpeed slider display**: Device fan speed (typically 1-5) is now mapped to HomeKit's 0-100 percentage in both directions, so max device speed shows as a full slider bar instead of "5%". `setProps` is also called before `updateValue` (and uses `minValue: 0`) so stale characteristic state from a prior session can't trip HAP's `validateUserInput` on plugin reload.
- **Feature switches not pushed from the Daikin app**: PowerfulMode, EconoMode, StreamerMode, OutdoorSilentMode, IndoorSilentMode and the dry/fan-only mode switches now push their state to HomeKit on every WebSocket update via a new `BaseFeature.refresh()` / `FeatureManager.refreshAll()`. Toggling these in the Onecta app now reflects in the Home app immediately instead of waiting for the next user-initiated GET.

### Added

- **Schema-drift checker** (`npm run schema:check`): fetches live devices from Daikin Cloud, diffs the raw payload against the Zod-parsed result, and reports every silently-stripped key path. `--dump-fixtures` additionally writes per-device fixtures to `test/fixtures/live/` (gitignored). Catches the class of bug that hid the RotationSpeed 400 for months.

### Changed

- **Less log spam**: dropped per-axis `hasSwingModeFeature` debug logs that fired multiple times on every WebSocket-driven refresh, and silenced `[UpdateMapper] Unhandled characteristic: <name>` — the `refreshValues` path already covers every characteristic from in-memory state on each `'updated'` event, so missing a fast-path mapping is not an error.

## [1.3.21] - 2026-04-17

### Fixed

- **Zod 4 migration**: Pass explicit key schema to `z.record()` calls and rename `ZodError.errors` to `ZodError.issues` — tsc errors that blocked the v1.3.20 npm publish

## [1.3.20] - 2026-04-17

### Changed

- **Dependencies**: Updated all dependencies to latest versions, including major bumps for `zod` (3→4), `@homebridge/plugin-ui-utils` (1→2), `eslint` (9→10), `typescript` (5→6), and `@types/node` (24→25)

### Fixed

- **Error handling**: Attach original error as `cause` when re-throwing in SSL generation, OAuth callback URL parsing, token exchange, and Zod validation, complying with the new `preserve-caught-error` ESLint rule and preserving the original stack trace

## [1.3.19] - 2026-04-04

### Changed

- **Node.js**: Add Node.js 24.x support to CI matrix and standardize engines to `^20.18.0 || ^22.10.0 || ^24.0.0`

## [1.3.18] - 2026-03-30

### Changed

- **Dependencies**: Add `class-validator` as a direct dependency for `homebridge-config-ui-x` compatibility
- **Node.js**: Standardize `.tool-versions` to Node 20.22.2

## [1.3.17] - 2026-03-26

### Fixed

- **Mobile-app authentication fails with error 206001 "Account Pending Registration"**: Accounts created via social login or with incomplete registration fields were permanently locked out. The plugin now detects Gigya error `206001` and automatically completes the pending registration via `accounts.register` with `finalizeRegistration`, using existing profile data when available and deriving name from email as a fallback. Closes #3.

### Changed

- **Refactored Gigya request helpers**: Extracted shared POST headers, SDK params, and login token validation into reusable helpers (`gigyaPostHeaders`, `gigyaSdkParams`, `extractLoginToken`) to reduce duplication across Gigya endpoints.

## [1.3.16] - 2026-03-26

### Changed

- **Dependencies**: Updated all dependencies to latest compatible versions

## [1.3.15] - 2026-03-05

### Fixed

- **Config UI light mode**: Hardcoded `data-bs-theme="dark"` broke layout in light mode. Added early inline theme detection from `window.matchMedia` and confirmed via `homebridge.getUserSettings()` after ready.

## [1.3.14] - 2026-03-05

### Fixed

- **HomeKit scene shows "Failed" then recovers**: The global write queue serialized all PATCH requests across all devices, causing a scene with 4 devices × 6 writes each to take ~10+ seconds — exceeding HomeKit's timeout. Replaced the single global queue with per-device queues so each device's writes are serialized independently while different devices write in parallel. Scene execution time drops from ~10s to ~3s.

## [1.3.13] - 2026-03-05

### Fixed

- **Scene turning off active devices then re-activating them**: `handleTargetHeaterCoolerStateSet` was unconditionally enqueuing `onOffMode=ON` after setting the operation mode. In a "turn off all" scene, HomeKit fires both `TargetHeaterCoolerState` and `Active=INACTIVE` simultaneously; the `Active=INACTIVE` write was landing in the queue before the deferred `onOffMode=ON` write, causing some devices to end up ON. The operation mode handler now only sets `operationMode` — `onOffMode` is controlled exclusively by the `Active` characteristic, which iOS always sends alongside any mode change.
- **Idempotency guard never firing**: `value as boolean` cast did not convert HAP's numeric `0`/`1` to a JavaScript boolean, so the strict `===` comparison against a boolean always returned `false`. Fixed to `value === Characteristic.Active.ACTIVE`.

## [1.3.12] - 2026-03-05

### Changed

- **HAP characteristic sync after every poll**: `updateRawData()` now emits the `updated` event (previously only WebSocket updates did), and all services push current device state to HAP via `updateValue()` after every poll or WebSocket update — HomeKit always sees an accurate state, which allows it to self-filter redundant scene commands before they reach `onSet`

## [1.3.11] - 2026-03-05

### Fixed

- **Scene turning on already-off devices**: Set handlers now skip the API call when the device is already in the desired state — prevents the Daikin API from cycling a device that is already off when a "turn off all" scene fires

## [1.3.10] - 2026-03-04

### Fixed

- **HomeKit scene partial execution**: Write requests are now serialized through a queue with a 400ms inter-request delay — prevents burst rate limiting when a scene targets multiple devices simultaneously, which previously caused ~50% of commands to be silently dropped

## [1.3.9] - 2026-03-04

### Changed

- **Config UI**: Device list now shows ON/OFF badge before the name, Online/Offline badge pushed to the far right, and grey meta labels (Room, Outdoor, Mode, Model) on a subtle second line
- **Config UI**: Added GitHub and npm footer links
- **Config UI**: Auth status token timer moved before the Connected badge in the header

## [1.3.8] - 2026-03-04

### Changed

- **Config UI**: Migrate to homebridge-ui-kit design system (Bootstrap 5.3 + Bootstrap Icons, shared kit.css/kit.js, `data-bs-theme="dark"` dark mode)
- **Config UI**: Replace emoji icons with Bootstrap Icons throughout

## [1.3.7] - 2026-03-04

### Fixed

- **Proper HAP error handling for offline devices**: Set handlers now throw `HapStatusError(SERVICE_COMMUNICATION_FAILURE)` instead of raw errors, so HomeKit shows "No Response" and Homebridge no longer logs "This plugin threw an error from the characteristic" warnings
- **Device offline guard**: `setData()` now checks `isCloudConnectionUp` before making API calls, avoiding wasted requests and rate limit consumption when a device's cloud connection is down
- **Reduced log noise**: Replaced verbose error logging (full device JSON dump on every failed write) with concise warning messages

### Changed

- Refactored set handlers in `ClimateControlService` and `HotWaterTankService` to use a shared `setDeviceData()` helper that centralizes error handling and `forceUpdateDevices()` calls

## [1.3.6] - 2026-02-21

### Fixed

- **`holidayMode` schema mismatch**: Corrected Zod schema and TypeScript type for `holidayMode` — the Daikin API returns `value` as an object (`{ enabled: boolean, startDate?, endDate? }`) not a string, preventing all devices from loading on startup
- **Error mutation crash**: Fixed `TypeError: Cannot set property message of [object Object] which has only a getter` in `discoverDevices` by avoiding mutation of the `Error.message` property

### Changed

- Updated Mobile App daily API rate limit from 5000 to 3000 across all documentation, UI labels, and code comments to reflect the current Daikin Cloud limit

## [1.3.5] - 2026-01-10

### Fixed

- **Device Visibility initialization**: Fixed "Token expired or invalid" error in Device Visibility section while Discovered Devices worked correctly. Settings.load() now waits for AuthMode initialization to complete before loading device toggles, ensuring the correct authentication token is used.

## [1.3.4] - 2026-01-10

### Fixed

- **UI error message display**: Device Visibility section now displays specific error messages from the backend instead of generic text. Users can now see helpful messages distinguishing between authentication failures and empty device lists, making troubleshooting easier.

## [1.3.3] - 2026-01-10

### Fixed

- **UI initialization race condition**: Fixed "Token expired or invalid" error on initial UI load. The device list now waits for `AuthMode` initialization to complete before fetching devices. Backend now gracefully falls back to active token if the requested mode's token is unavailable, ensuring device list loads even during initialization.

## [1.3.2] - 2026-01-10

### Fixed

- **UI JavaScript error**: Fixed "Can't find variable: AuthModeManager" error by correcting variable reference to `AuthMode`. This error prevented the device list from loading in the plugin UI.

## [1.3.1] - 2026-01-10

### Fixed

- **UI device list authentication**: Fixed `/devices/list` endpoint to use the token matching the configured `authMode` instead of always prioritizing mobile token. Previously, if both mobile_app and developer_portal tokens existed, the endpoint would always use the mobile token regardless of the configured authMode setting, causing authentication mismatches.

## [1.3.0] - 2026-01-10

### Added

- **Strict TypeScript checking**: Enabled `strict`, `noImplicitAny`, `strictNullChecks`, `strictFunctionTypes`, and `strictPropertyInitialization` for improved type safety
- **Runtime validation with Zod**: Added comprehensive validation schemas for API responses, WebSocket messages, and configuration
  - Token set validation
  - Device data validation
  - Configuration validation with helpful error messages
- **Utility modules** for improved reliability:
  - `retry.ts`: Exponential backoff retry logic with configurable options
  - `daikin-device-tracker.ts`: Device state tracking with change detection and error history
- **Comprehensive documentation** in `docs/` folder:
  - `ARCHITECTURE.md`: System architecture, component design, and extension guides
  - `IMPLEMENTATION_GUIDE.md`: Step-by-step guide for future improvements
  - `IMPROVEMENTS_SUMMARY.md`: Executive summary of completed work
  - `NEXT_STEPS.md`: Quick-start guide for continuing development
- **Enhanced CLAUDE.md**: Project-specific development guidelines and workflows

### Changed

- Consolidated WebSocket update logic using UpdateMapper (removed 180+ lines of duplication)
- Updated GitHub Actions workflows from v2/v3 to v4 (removed deprecation warnings)
- Improved test coverage with strict TypeScript compatibility

### Fixed

- 2 implicit `any` type errors in daikin-cloud.repository.ts
- Test compatibility issues with strict TypeScript mode
- UpdateMapper type compatibility issue

### Security

- Verified token file permissions (already secure at mode 0o600)
- Updated CI/CD dependencies to latest versions

### Documentation

- Moved all architectural and implementation documentation to `docs/` folder
- Enhanced project documentation for maintainers and contributors
- Added code examples and usage patterns for utilities

## [1.2.5] - 2026-01-10

### Fixed

- Fix API request format for temperature control to match mobile app format
- Path parameter now sent in request body instead of URL, resolving 504 Gateway Timeout errors when setting temperature

## [1.2.4] - 2026-01-09

### Fixed

- Handle API gateway timeout errors (502, 503, 504) with automatic retry and exponential backoff
- Requests now retry up to 3 times before failing, resolving most transient Daikin API issues

## [1.2.3] - 2026-01-09

### Fixed

- Check getData value property instead of result object in service
- Enable skipped tests and fix test isolation

### Added

- Automatic token refresh with exponential backoff for 401 errors
