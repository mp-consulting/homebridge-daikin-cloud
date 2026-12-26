import { vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  computePollInterval,
  DISCOVERY_RETRY_INITIAL_DELAY_MS,
  DISCOVERY_RETRY_MAX_DELAY_MS,
  WEBSOCKET_SAFETY_POLL_INTERVAL_MS,
  LOW_QUOTA_POLL_INTERVAL_MS,
} from '../../src/platform';
import type { DaikinCloudDevice } from '../../src/api';
import { CredentialsRejectedError, RegistrationPendingError } from '../../src/api/daikin-mobile-oauth';
import { OAuthTokenError } from '../../src/api/token-client';
import { DaikinCloudController } from '../../src/api';
import { AirConditioningAccessory, AlthermaAccessory } from '../../src/accessories';
import { createTestApi, createTestPlatform, useFakeTimersPerTest } from '../helpers/platform';

// Use vi.hoisted so the mock is available when vi.mock factory runs (hoisted)
const { MockDaikinCloudController, MockAirConditioningAccessory, MockAlthermaAccessory } = vi.hoisted(() => ({
  MockDaikinCloudController: vi.fn(),
  MockAirConditioningAccessory: vi.fn(),
  MockAlthermaAccessory: vi.fn(),
}));

vi.mock('../../src/api/daikin-controller', () => ({
  DaikinCloudController: MockDaikinCloudController,
}));
vi.mock('homebridge');
vi.mock('../../src/accessories/air-conditioning-accessory', () => ({
  AirConditioningAccessory: MockAirConditioningAccessory,
}));
vi.mock('../../src/accessories/altherma-accessory', () => ({
  AlthermaAccessory: MockAlthermaAccessory,
}));

/**
 * Make the mocked DaikinCloudController behave like a real EventEmitter with
 * stubbed API methods, so tests can emit controller events.
 */
function mockController(devices: DaikinCloudDevice[], overrides: Record<string, unknown> = {}) {
  MockDaikinCloudController.mockImplementation(function(this: any) {
    EventEmitter.call(this);
    Object.setPrototypeOf(this, EventEmitter.prototype);
    this.getCloudDevices = vi.fn().mockResolvedValue(devices);
    this.isAuthenticated = vi.fn().mockReturnValue(true);
    this.updateAllDeviceData = vi.fn().mockResolvedValue(undefined);
    this.isWebSocketConnected = vi.fn().mockReturnValue(false);
    this.enableWebSocket = vi.fn().mockResolvedValue(undefined);
    this.disableWebSocket = vi.fn();
    this.authenticateMobile = vi.fn().mockResolvedValue({});
    Object.assign(this, overrides);
  });
}

function airco(id = 'MOCK_ID', deviceModel = 'Airco'): DaikinCloudDevice {
  return {
    getId: () => id,
    getDescription: () => ({ deviceModel }),
    getData: () => 'MOCK_DATE',
    desc: { managementPoints: [{ embeddedId: 'climateControl', managementPointType: 'climateControl' }] },
  } as unknown as DaikinCloudDevice;
}

async function startPlatform(config: Record<string, unknown> = {}) {
  const api = createTestApi();
  const platform = createTestPlatform({ showExtraFeatures: true, ...config }, api);
  api.signalFinished();
  await vi.advanceTimersByTimeAsync(100);
  const controller = platform.controller as any;
  return { api, platform, controller, updateSpy: controller.updateAllDeviceData as ReturnType<typeof vi.fn> };
}

useFakeTimersPerTest();

afterEach(() => {
  vi.resetAllMocks();
});

test('Initialize platform', async () => {
  const api = createTestApi();
  const platform = createTestPlatform({}, api);

  expect(DaikinCloudController).toHaveBeenCalledWith(expect.objectContaining({
    'authMode': 'developer_portal',
    'clientId': 'CLIENT_ID',
    'clientSecret': 'CLIENT_SECRET',
    'callbackServerExternalAddress': 'SERVER_EXTERNAL_ADDRESS',
    'callbackServerPort': 8583,
    'oidcCallbackServerBindAddr': 'SERVER_BIND_ADDRESS',
    'tokenFilePath': path.join(api.user.storagePath(), '.daikin-controller-cloud-tokenset'),
  }));
  expect(platform.updateIntervalDelay).toBe(900000);
});

test('DaikinCloudPlatform with new Aircondition accessory', async () => {
  const mockDevice = {
    getId: () => 'MOCK_ID',
    getDescription: () => ({
      deviceModel: 'Airco',
    }),
    getData: () => 'MOCK_DATE',
    desc: {
      managementPoints: [
        {
          'embeddedId': 'climateControl',
          'managementPointType': 'climateControl',
        },
      ],
    },
  } as unknown as DaikinCloudDevice;

  mockController([mockDevice]);

  const api = createTestApi();

  const registerPlatformAccessoriesSpy = vi.spyOn(api, 'registerPlatformAccessories');

  createTestPlatform({ showExtraFeatures: true }, api);
  api.signalFinished();

  // Wait for async device discovery to complete using fake timers
  await vi.advanceTimersByTimeAsync(100);

  expect(AirConditioningAccessory).toHaveBeenCalled();
  expect(AlthermaAccessory).not.toHaveBeenCalled();
  expect(registerPlatformAccessoriesSpy).toHaveBeenCalledWith('@mp-consulting/homebridge-daikin-cloud', 'DaikinCloud', expect.anything());
});

test('DaikinCloudPlatform excludes device when its raw Daikin device ID is in excludedDevicesByDeviceId', async () => {
  const mockDevice = {
    getId: () => 'efd08509-2edb-41d0-a9ab-ce913323d811',
    getDescription: () => ({ deviceModel: 'Airco' }),
    getData: () => 'MOCK_DATE',
    desc: { managementPoints: [{ embeddedId: 'climateControl', managementPointType: 'climateControl' }] },
  } as unknown as DaikinCloudDevice;

  mockController([mockDevice]);

  const api = createTestApi();
  const registerSpy = vi.spyOn(api, 'registerPlatformAccessories');

  // The custom UI saves the raw Daikin device ID (the value returned by device.getId()).
  createTestPlatform({ showExtraFeatures: true, excludedDevicesByDeviceId: ['efd08509-2edb-41d0-a9ab-ce913323d811'] }, api);
  api.signalFinished();
  await vi.advanceTimersByTimeAsync(100);

  expect(AirConditioningAccessory).not.toHaveBeenCalled();
  expect(registerSpy).not.toHaveBeenCalled();
});

test('DaikinCloudPlatform registers the accessory when its raw device ID is NOT in excludedDevicesByDeviceId', async () => {
  const mockDevice = {
    getId: () => 'efd08509-2edb-41d0-a9ab-ce913323d811',
    getDescription: () => ({ deviceModel: 'Airco' }),
    getData: () => 'MOCK_DATE',
    desc: { managementPoints: [{ embeddedId: 'climateControl', managementPointType: 'climateControl' }] },
  } as unknown as DaikinCloudDevice;

  mockController([mockDevice]);

  const api = createTestApi();
  const registerSpy = vi.spyOn(api, 'registerPlatformAccessories');

  // A HAP UUID in the config must NOT match — only raw Daikin device IDs are honoured.
  const excludedDevicesByDeviceId = [api.hap.uuid.generate('efd08509-2edb-41d0-a9ab-ce913323d811')];
  createTestPlatform({ showExtraFeatures: true, excludedDevicesByDeviceId }, api);
  api.signalFinished();
  await vi.advanceTimersByTimeAsync(100);

  expect(AirConditioningAccessory).toHaveBeenCalled();
  expect(registerSpy).toHaveBeenCalled();
});

describe('outdoor temperature accessories', () => {
  const PLUGIN = ['@mp-consulting/homebridge-daikin-cloud', 'DaikinCloud'] as const;

  /** Start a platform whose Homebridge cache holds the accessory of a device and outdoor temperature accessories. */
  async function startWithCache(config: Record<string, unknown>, outdoorOf: string[], devices = [airco()]) {
    mockController(devices);
    const api = createTestApi();
    const unregisterSpy = vi.spyOn(api, 'unregisterPlatformAccessories');
    const registerSpy = vi.spyOn(api, 'registerPlatformAccessories');
    const platform = createTestPlatform(config, api);

    const indoor = new api.platformAccessory('Airco', api.hap.uuid.generate('MOCK_ID'));
    const outdoor = outdoorOf.map((deviceId) => {
      const accessory = new api.platformAccessory(`${deviceId} Outdoor Temperature`, api.hap.uuid.generate(`${deviceId}:outdoor-temperature`));
      accessory.context.outdoorTemperatureOf = deviceId;
      return accessory;
    });
    [indoor, ...outdoor].forEach(accessory => platform.configureAccessory(accessory));

    api.signalFinished();
    await vi.advanceTimersByTimeAsync(100);
    return { platform, indoor, outdoor, registerSpy, unregisterSpy };
  }

  test('a cached one is kept and is not set up as a device', async () => {
    const { platform, indoor, outdoor, registerSpy, unregisterSpy } = await startWithCache({ showOutdoorTemperatureSensor: true }, ['MOCK_ID']);

    expect(unregisterSpy).not.toHaveBeenCalled();
    expect(registerSpy).not.toHaveBeenCalled();
    expect(AirConditioningAccessory).toHaveBeenCalledTimes(1);
    expect(AirConditioningAccessory).toHaveBeenCalledWith(platform, indoor);
    expect(platform.accessories).toEqual([indoor, ...outdoor]);
    expect(platform.outdoorTemperatureSensors.get('MOCK_ID')).toBe(outdoor[0]);
  });

  test('all are unregistered once the option is turned off', async () => {
    const { platform, indoor, outdoor, unregisterSpy } = await startWithCache({}, ['MOCK_ID', 'GONE_ID']);

    expect(unregisterSpy).toHaveBeenCalledTimes(1);
    expect(unregisterSpy).toHaveBeenCalledWith(...PLUGIN, outdoor);
    expect(platform.accessories).toEqual([indoor]);
  });

  test('the one of a device that left the account is unregistered', async () => {
    const { platform, indoor, outdoor, unregisterSpy } = await startWithCache({ showOutdoorTemperatureSensor: true }, ['MOCK_ID', 'GONE_ID']);

    expect(unregisterSpy).toHaveBeenCalledTimes(1);
    expect(unregisterSpy).toHaveBeenCalledWith(...PLUGIN, [outdoor[1]]);
    expect(platform.accessories).toEqual([indoor, outdoor[0]]);
  });

  test('the one of an excluded device is unregistered with it', async () => {
    const { platform, indoor, outdoor, unregisterSpy } = await startWithCache(
      { showOutdoorTemperatureSensor: true, excludedDevicesByDeviceId: ['MOCK_ID'] }, ['MOCK_ID']);

    expect(AirConditioningAccessory).not.toHaveBeenCalled();
    expect(unregisterSpy).toHaveBeenCalledWith(...PLUGIN, [indoor]);
    expect(unregisterSpy).toHaveBeenCalledWith(...PLUGIN, outdoor);
    expect(platform.outdoorTemperatureSensors.get('MOCK_ID')).toBeUndefined();
  });
});

test('forceUpdateDevices debounces rapid changes into a single poll fired after the last change', async () => {
  const mockDevice = {
    getId: () => 'MOCK_ID',
    getDescription: () => ({ deviceModel: 'Airco' }),
    getData: () => 'MOCK_DATE',
    desc: { managementPoints: [{ embeddedId: 'climateControl', managementPointType: 'climateControl' }] },
  } as unknown as DaikinCloudDevice;

  mockController([mockDevice]);

  const api = createTestApi();
  const platform = createTestPlatform({ showExtraFeatures: true, forceUpdateDelay: 10000 }, api);
  api.signalFinished();
  await vi.advanceTimersByTimeAsync(100);

  const updateSpy = (platform.controller as any).updateAllDeviceData as ReturnType<typeof vi.fn>;
  updateSpy.mockClear();

  // Three rapid SETs, each within the 10s debounce window of the previous one.
  platform.forceUpdateDevices();
  await vi.advanceTimersByTimeAsync(3000);
  platform.forceUpdateDevices();
  await vi.advanceTimersByTimeAsync(3000);
  platform.forceUpdateDevices();

  // 9s after the last call the timer has not yet elapsed (it was reset each time).
  await vi.advanceTimersByTimeAsync(9000);
  expect(updateSpy).not.toHaveBeenCalled();

  // The poll fires exactly once, 10s after the *last* change.
  await vi.advanceTimersByTimeAsync(1000);
  expect(updateSpy).toHaveBeenCalledTimes(1);
});

test('forceUpdateDevices performs a single poll for an isolated change', async () => {
  const mockDevice = {
    getId: () => 'MOCK_ID',
    getDescription: () => ({ deviceModel: 'Airco' }),
    getData: () => 'MOCK_DATE',
    desc: { managementPoints: [{ embeddedId: 'climateControl', managementPointType: 'climateControl' }] },
  } as unknown as DaikinCloudDevice;

  mockController([mockDevice]);

  const api = createTestApi();
  const platform = createTestPlatform({ showExtraFeatures: true, forceUpdateDelay: 10000 }, api);
  api.signalFinished();
  await vi.advanceTimersByTimeAsync(100);

  const updateSpy = (platform.controller as any).updateAllDeviceData as ReturnType<typeof vi.fn>;
  updateSpy.mockClear();

  platform.forceUpdateDevices();
  await vi.advanceTimersByTimeAsync(10000);

  expect(updateSpy).toHaveBeenCalledTimes(1);
});

test('DaikinCloudPlatform with new Altherma accessory', async () => {
  const mockDevice = {
    getId: () => 'MOCK_ID',
    getDescription: () => ({
      deviceModel: 'Altherma',
    }),
    getData: () => 'MOCK_DATE',
    desc: {
      managementPoints: [
        {
          'embeddedId': 'climateControl',
          'managementPointType': 'climateControl',
        },
      ],
    },
  } as unknown as DaikinCloudDevice;

  mockController([mockDevice]);

  const api = createTestApi();

  const registerPlatformAccessoriesSpy = vi.spyOn(api, 'registerPlatformAccessories');

  createTestPlatform({ showExtraFeatures: true }, api);
  api.signalFinished();

  // Wait for async device discovery to complete using fake timers
  await vi.advanceTimersByTimeAsync(100);

  expect(AlthermaAccessory).toHaveBeenCalled();
  expect(AirConditioningAccessory).not.toHaveBeenCalled();
  expect(registerPlatformAccessoriesSpy).toHaveBeenCalledWith('@mp-consulting/homebridge-daikin-cloud', 'DaikinCloud', expect.anything());
});

describe('polling scheduler', () => {
  const FIFTEEN_MIN = 15 * 60 * 1000;

  test('a write during an in-flight forced update leaves exactly one periodic poll scheduled', async () => {
    mockController([airco()]);
    const { platform, updateSpy } = await startPlatform({ forceUpdateDelay: 10000 });
    updateSpy.mockClear();

    let release!: () => void;
    updateSpy.mockImplementationOnce(() => new Promise<void>((resolve) => {
      release = resolve;
    }));

    platform.forceUpdateDevices();
    await vi.advanceTimersByTimeAsync(10000);
    expect(updateSpy).toHaveBeenCalledTimes(1); // forced GET now in flight

    // A write lands while the GET is still running
    platform.forceUpdateDevices();
    release();
    await vi.advanceTimersByTimeAsync(10000);
    expect(updateSpy).toHaveBeenCalledTimes(2);

    // From here on, exactly one poll per interval (a leaked interval would double this)
    updateSpy.mockClear();
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN * 3);
    expect(updateSpy).toHaveBeenCalledTimes(3);
  });

  test('overlapping polls share the in-flight request', async () => {
    mockController([airco()]);
    const { controller, updateSpy } = await startPlatform();
    controller.emit('websocket_connected'); // first connection: no catch-up poll
    expect(updateSpy).not.toHaveBeenCalled();

    let release!: () => void;
    updateSpy.mockImplementationOnce(() => new Promise<void>((resolve) => {
      release = resolve;
    }));
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN);
    expect(updateSpy).toHaveBeenCalledTimes(1);

    // A reconnect while that GET is in flight reuses it
    controller.emit('websocket_connected');
    await vi.advanceTimersByTimeAsync(0);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
  });

  test('shutdown clears all timers and prevents any restart', async () => {
    mockController([airco()]);
    const { api, platform, controller, updateSpy } = await startPlatform({ forceUpdateDelay: 10000 });
    updateSpy.mockClear();

    platform.forceUpdateDevices();
    api.signalShutdown();

    expect(controller.disableWebSocket).toHaveBeenCalled();
    platform.forceUpdateDevices();
    controller.emit('websocket_disconnected', { reconnecting: false });
    controller.emit('websocket_connected');
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN * 8);

    expect(updateSpy).not.toHaveBeenCalled();
  });

  test('a connected WebSocket stretches polling and skips forced updates; reconnect catches up, disconnect restores', async () => {
    mockController([airco()]);
    const { platform, controller, updateSpy } = await startPlatform({ forceUpdateDelay: 10000 });
    updateSpy.mockClear();

    controller.isWebSocketConnected.mockReturnValue(true);
    controller.emit('websocket_connected');

    platform.forceUpdateDevices();
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN * 3);
    expect(updateSpy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN);
    expect(updateSpy).toHaveBeenCalledTimes(1); // 60 min safety poll

    // Disconnect: back to the configured 15 min interval
    controller.isWebSocketConnected.mockReturnValue(false);
    controller.emit('websocket_disconnected', { reconnecting: true });
    updateSpy.mockClear();
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN);
    expect(updateSpy).toHaveBeenCalledTimes(1);

    // Reconnect: one immediate catch-up poll
    controller.isWebSocketConnected.mockReturnValue(true);
    controller.emit('websocket_connected');
    await vi.advanceTimersByTimeAsync(0);
    expect(updateSpy).toHaveBeenCalledTimes(2);
  });

  test('consecutive poll failures back off exponentially (capped) and reset on success', async () => {
    mockController([airco()]);
    const { updateSpy } = await startPlatform();
    updateSpy.mockClear();
    updateSpy.mockRejectedValue(new Error('Bad Gateway'));

    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN); // fail #1 -> next in 30
    expect(updateSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN * 2); // fail #2 -> next in 60
    expect(updateSpy).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN * 3);
    expect(updateSpy).toHaveBeenCalledTimes(2);
    updateSpy.mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN); // success -> back to 15
    expect(updateSpy).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(FIFTEEN_MIN);
    expect(updateSpy).toHaveBeenCalledTimes(4);
  });
});

describe('rate limit status', () => {
  test('warns when no calls are left and writes the status file (throttled)', async () => {
    const writeSpy = vi.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);
    const renameSpy = vi.spyOn(fs.promises, 'rename').mockResolvedValue(undefined);
    mockController([airco()]);
    const { api, platform, controller } = await startPlatform();
    const warnSpy = vi.spyOn(platform.log, 'warn');

    controller.emit('rate_limit_status', { remainingDay: 0, limitDay: 200 });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('only have 0 calls left'));

    await vi.advanceTimersByTimeAsync(0);
    expect(writeSpy).toHaveBeenCalledTimes(1);
    const [tmpPath, content] = writeSpy.mock.calls[0] as [string, string];
    expect(tmpPath).toBe(path.join(api.user.storagePath(), '.daikin-rate-limit.json.tmp'));
    expect(JSON.parse(content)).toMatchObject({ remainingDay: 0, limitDay: 200, mode: 'developer_portal' });
    expect(renameSpy).toHaveBeenCalledWith(tmpPath, path.join(api.user.storagePath(), '.daikin-rate-limit.json'));

    // A burst within the throttle window results in a single trailing write of the latest value
    controller.emit('rate_limit_status', { remainingDay: 150, limitDay: 200 });
    controller.emit('rate_limit_status', { remainingDay: 149, limitDay: 200 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(writeSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(writeSpy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(writeSpy.mock.calls[1][1] as string)).toMatchObject({ remainingDay: 149 });
  });

  test('a failing status file write is swallowed', async () => {
    vi.spyOn(fs.promises, 'writeFile').mockRejectedValue(new Error('EACCES'));
    mockController([airco()]);
    const { controller } = await startPlatform();
    controller.emit('rate_limit_status', { remainingDay: 100, limitDay: 200 });
    await vi.advanceTimersByTimeAsync(0);
  });

  test('a low daily quota stretches the poll interval', async () => {
    mockController([airco()]);
    const { controller, updateSpy } = await startPlatform();
    updateSpy.mockClear();
    vi.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);
    vi.spyOn(fs.promises, 'rename').mockResolvedValue(undefined);

    controller.emit('rate_limit_status', { remainingDay: 10, limitDay: 200 });
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000); // already-scheduled poll runs
    expect(updateSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(45 * 60 * 1000);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(updateSpy).toHaveBeenCalledTimes(2);
  });
});

test('invalid_grant during discovery removes the token file', async () => {
  const unlinkSpy = vi.spyOn(fs, 'unlinkSync').mockImplementation(() => undefined);
  const invalidGrant = new OAuthTokenError('Token refresh failed: invalid_grant - refresh token expired (HTTP 400)', 'invalid_grant');
  mockController([], { getCloudDevices: vi.fn().mockRejectedValue(invalidGrant) });
  const { api, controller } = await startPlatform();

  expect(unlinkSpy).toHaveBeenCalledWith(path.join(api.user.storagePath(), '.daikin-controller-cloud-tokenset'));
  expect(controller.updateAllDeviceData).not.toHaveBeenCalled();
});

describe('computePollInterval', () => {
  const base = { configuredMs: 15 * 60 * 1000, webSocketConnected: false, consecutiveFailures: 0 };

  test('uses the configured interval by default', () => {
    expect(computePollInterval(base)).toBe(base.configuredMs);
  });

  test('stretches to the safety interval while the WebSocket is connected', () => {
    expect(computePollInterval({ ...base, webSocketConnected: true })).toBe(WEBSOCKET_SAFETY_POLL_INTERVAL_MS);
    expect(computePollInterval({ ...base, configuredMs: 2 * WEBSOCKET_SAFETY_POLL_INTERVAL_MS, webSocketConnected: true }))
      .toBe(2 * WEBSOCKET_SAFETY_POLL_INTERVAL_MS);
  });

  test('backs off exponentially on failures, capped at 4x', () => {
    expect(computePollInterval({ ...base, consecutiveFailures: 1 })).toBe(base.configuredMs * 2);
    expect(computePollInterval({ ...base, consecutiveFailures: 2 })).toBe(base.configuredMs * 4);
    expect(computePollInterval({ ...base, consecutiveFailures: 10 })).toBe(base.configuredMs * 4);
  });

  test('stretches when the daily quota is low', () => {
    expect(computePollInterval({ ...base, remainingDay: 0 })).toBe(LOW_QUOTA_POLL_INTERVAL_MS);
    expect(computePollInterval({ ...base, remainingDay: 500 })).toBe(base.configuredMs);
  });
});

test('a group update fetches devices even while the WebSocket is connected', async () => {
  mockController([airco()]);
  const { controller, updateSpy } = await startPlatform({ forceUpdateDelay: 10000 });
  updateSpy.mockClear();

  controller.isWebSocketConnected.mockReturnValue(true);
  controller.emit('websocket_connected');

  // A device update was already applied to the device, so no fetch is needed
  controller.emit('websocket_device_update', { deviceId: 'MOCK_ID', characteristicName: 'onOffMode' });
  await vi.advanceTimersByTimeAsync(10000 + 100);
  expect(updateSpy).not.toHaveBeenCalled();

  // A group frame names no device, so the only way to reflect it is to poll
  controller.emit('websocket_group_update', {
    groupId: 'group-1',
    siteId: 'site-1',
    characteristicName: 'onOffMode',
    data: { name: 'onOffMode', value: 'on' },
  });
  await vi.advanceTimersByTimeAsync(10000 + 100);
  expect(updateSpy).toHaveBeenCalledTimes(1);
});

test('retries device discovery when the first attempt fails', async () => {
  const getCloudDevices = vi.fn().mockRejectedValueOnce(new Error('fetch failed')).mockResolvedValue([airco()]);
  mockController([], { getCloudDevices });

  const api = createTestApi();
  createTestPlatform({}, api);
  api.signalFinished();
  await vi.advanceTimersByTimeAsync(100);

  // No devices, so no accessory and no polling yet.
  expect(AirConditioningAccessory).not.toHaveBeenCalled();
  expect(getCloudDevices).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_INITIAL_DELAY_MS + 100);

  expect(getCloudDevices).toHaveBeenCalledTimes(2);
  expect(AirConditioningAccessory).toHaveBeenCalled();
});

test('does not retry discovery for an account without devices', async () => {
  const getCloudDevices = vi.fn().mockResolvedValue([]);
  mockController([], { getCloudDevices });
  const api = createTestApi();
  const platform = createTestPlatform({}, api);
  const warn = vi.spyOn(platform.log, 'warn');
  api.signalFinished();

  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_MAX_DELAY_MS * 2);

  expect(getCloudDevices).toHaveBeenCalledTimes(1);
  expect((platform.controller as any).updateAllDeviceData).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('No devices found'));
  expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('retrying'));
});

test('does not retry discovery after invalid_grant in Developer Portal mode', async () => {
  vi.spyOn(fs, 'unlinkSync').mockImplementation(() => undefined);
  const invalidGrant = new OAuthTokenError('Token refresh failed: invalid_grant (HTTP 400)', 'invalid_grant');
  // DaikinApi wraps a refresh that failed on a 401; the code is found through `cause`
  const getCloudDevices = vi.fn().mockRejectedValue(new Error('Unauthorized (401): Token refresh failed.', { cause: invalidGrant }));
  mockController([], { getCloudDevices });
  await startPlatform();

  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_MAX_DELAY_MS * 2);

  expect(fs.unlinkSync).toHaveBeenCalled();
  expect(getCloudDevices).toHaveBeenCalledTimes(1);
});

test('does not retry discovery when the configured credentials are rejected', async () => {
  const rejected = new CredentialsRejectedError('Login failed (403042): Invalid LoginID', 403042);
  const authenticateMobile = vi.fn().mockRejectedValue(rejected);
  const getCloudDevices = vi.fn();
  mockController([], { isAuthenticated: vi.fn().mockReturnValue(false), authenticateMobile, getCloudDevices });
  const api = createTestApi();
  const platform = createTestPlatform({ authMode: 'mobile_app', daikinEmail: 'a@b.c', daikinPassword: 'pw' }, api);
  const error = vi.spyOn(platform.log, 'error');
  const warn = vi.spyOn(platform.log, 'warn');
  api.signalFinished();

  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_MAX_DELAY_MS * 2);

  expect(authenticateMobile).toHaveBeenCalledTimes(1);
  expect(getCloudDevices).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(expect.stringContaining('Fix the email or password in the plugin settings, then restart Homebridge.'));
  expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('retrying'));
});

test('does not retry discovery when Daikin keeps the registration pending', async () => {
  const authenticateMobile = vi.fn().mockRejectedValue(new RegistrationPendingError());
  const getCloudDevices = vi.fn();
  mockController([], { isAuthenticated: vi.fn().mockReturnValue(false), authenticateMobile, getCloudDevices });
  const api = createTestApi();
  const platform = createTestPlatform({ authMode: 'mobile_app', daikinEmail: 'a@b.c', daikinPassword: 'pw' }, api);
  const error = vi.spyOn(platform.log, 'error');
  const warn = vi.spyOn(platform.log, 'warn');
  api.signalFinished();

  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_MAX_DELAY_MS * 2);

  expect(authenticateMobile).toHaveBeenCalledTimes(1);
  expect(getCloudDevices).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/Finish the registration in the Daikin Onecta app.*then restart Homebridge\./));
  expect(error).not.toHaveBeenCalledWith(expect.stringContaining('email or password'));
  expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('retrying'));
});

test('retries the startup login after a transient failure', async () => {
  const authenticateMobile = vi.fn()
    .mockRejectedValueOnce(new Error('getaddrinfo ENOTFOUND id.daikin.eu'))
    .mockResolvedValue({});
  const isAuthenticated = vi.fn().mockReturnValue(false);
  mockController([airco()], { isAuthenticated, authenticateMobile });
  const { controller } = await startPlatform({ authMode: 'mobile_app', daikinEmail: 'a@b.c', daikinPassword: 'pw' });

  expect(controller.getCloudDevices).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_INITIAL_DELAY_MS + 100);

  expect(authenticateMobile).toHaveBeenCalledTimes(2);
  expect(controller.getCloudDevices).toHaveBeenCalledTimes(1);
  expect(AirConditioningAccessory).toHaveBeenCalled();
});

test('does not retry discovery when Developer Portal mode is not authenticated', async () => {
  const getCloudDevices = vi.fn();
  mockController([], { isAuthenticated: vi.fn().mockReturnValue(false), getCloudDevices });
  await startPlatform();

  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_MAX_DELAY_MS * 2);

  expect(getCloudDevices).not.toHaveBeenCalled();
});

test('backs off the discovery retry and stops it on shutdown', async () => {
  const getCloudDevices = vi.fn().mockRejectedValue(new Error('fetch failed'));
  mockController([], { getCloudDevices });

  const api = createTestApi();
  createTestPlatform({}, api);
  api.signalFinished();
  await vi.advanceTimersByTimeAsync(100);

  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_INITIAL_DELAY_MS + 100);
  expect(getCloudDevices).toHaveBeenCalledTimes(2);

  // Third attempt is two minutes after the second
  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_INITIAL_DELAY_MS + 100);
  expect(getCloudDevices).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_INITIAL_DELAY_MS);
  expect(getCloudDevices).toHaveBeenCalledTimes(3);

  api.signalShutdown();
  const callsAtShutdown = getCloudDevices.mock.calls.length;
  await vi.advanceTimersByTimeAsync(DISCOVERY_RETRY_MAX_DELAY_MS * 2);
  expect(getCloudDevices).toHaveBeenCalledTimes(callsAtShutdown);
});
