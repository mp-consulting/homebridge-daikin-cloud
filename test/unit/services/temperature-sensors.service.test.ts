import { vi } from 'vitest';
import { ClimateControlService } from '../../../src/services';
import type { DaikinApi } from '../../../src/api';
import { DaikinCloudDevice } from '../../../src/api';
import type { DaikinCloudAccessoryContext, DaikinCloudPlatform } from '../../../src/platform';
import { PlatformAccessory } from 'homebridge/lib/platformAccessory';
import { dx4Airco } from '../../fixtures/dx4-airco';
import { dx23Airco } from '../../fixtures/dx23-airco';
import { althermaHeatPump } from '../../fixtures/altherma-heat-pump';
import { unknownJan } from '../../fixtures/unknown-jan';
import { createTestPlatform, hap, useFakeTimersPerTest } from '../../helpers/platform';

const { Characteristic, Service, uuid } = hap;

useFakeTimersPerTest();

const ROOM = 'room_temperature';
const LEGACY_OUTDOOR = 'outdoor_temperature';

type Accessory = PlatformAccessory<DaikinCloudAccessoryContext>;

const buildAccessory = (fixture: unknown): Accessory => {
  const mockApi = { updateDevice: vi.fn().mockResolvedValue(undefined) } as unknown as DaikinApi;
  const device = new DaikinCloudDevice(JSON.parse(JSON.stringify(fixture)) as any, mockApi);
  const accessory = new PlatformAccessory<DaikinCloudAccessoryContext>('TEST', uuid.generate(device.getId()));
  accessory.context.device = device;
  return accessory;
};

const buildService = (
  accessory: Accessory,
  config: Record<string, unknown>,
  platform: DaikinCloudPlatform = createTestPlatform(config),
): ClimateControlService => {
  const mp = accessory.context.device.desc.managementPoints.find(point => point.managementPointType === 'climateControl')!;
  return new ClimateControlService(platform, accessory, mp.embeddedId);
};

/** A platform started with `config`, with the accessories an earlier run left in the Homebridge cache. */
const restartPlatform = (config: Record<string, unknown>, cached: PlatformAccessory[] = []): DaikinCloudPlatform => {
  const platform = createTestPlatform(config);
  cached.forEach(accessory => platform.configureAccessory(accessory as any));
  return platform;
};

const sensor = (accessory: Accessory, subtype: string) => accessory.getServiceById(Service.TemperatureSensor, subtype);

const outdoorAccessory = (service: ClimateControlService) =>
  service.platform.outdoorTemperatureSensors.get(service.accessory.context.device.getId());

const outdoorTemperature = (service: ClimateControlService) =>
  outdoorAccessory(service)!.getService(Service.TemperatureSensor)!.getCharacteristic(Characteristic.CurrentTemperature);

const setSensoryValue = (accessory: Accessory, key: string, value: unknown): void => {
  const mp = accessory.context.device.desc.managementPoints.find(point => point.managementPointType === 'climateControl') as any;
  if (value === undefined) {
    delete mp.sensoryData.value[key];
  } else {
    mp.sensoryData.value[key] = { ...mp.sensoryData.value[key], value };
  }
};

describe('ClimateControlService — room temperature sensor', () => {
  it('adds no sensor by default (altherma)', () => {
    const accessory = buildAccessory(althermaHeatPump);
    const service = buildService(accessory, {});
    expect(sensor(accessory, ROOM)).toBeUndefined();
    expect(outdoorAccessory(service)).toBeUndefined();
  });

  it('adds only the sensor that is enabled (altherma)', () => {
    const accessory = buildAccessory(althermaHeatPump);
    const service = buildService(accessory, { showOutdoorTemperatureSensor: true });
    expect(sensor(accessory, ROOM)).toBeUndefined();
    expect(outdoorAccessory(service)).toBeDefined();
  });

  it('shows the room and outdoor readings, not the leaving water temperature (altherma)', () => {
    const accessory = buildAccessory(althermaHeatPump);
    setSensoryValue(accessory, 'roomTemperature', 21.5);
    setSensoryValue(accessory, 'outdoorTemperature', 4);
    const service = buildService(accessory, { showRoomTemperatureSensor: true, showOutdoorTemperatureSensor: true });

    expect(sensor(accessory, ROOM)!.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(21.5);
    expect(sensor(accessory, ROOM)!.getCharacteristic(Characteristic.ConfiguredName).value).toBe('TEST Room Temperature');
    expect(outdoorTemperature(service).value).toBe(4);
  });

  it('removes a cached sensor once its option is turned off', () => {
    const accessory = buildAccessory(dx4Airco);
    buildService(accessory, { showRoomTemperatureSensor: true });
    expect(sensor(accessory, ROOM)).toBeDefined();

    buildService(accessory, {});
    expect(sensor(accessory, ROOM)).toBeUndefined();
  });

  it('keeps a cached sensor when its reading is missing at startup (altherma on leaving water control)', () => {
    const accessory = buildAccessory(althermaHeatPump);
    setSensoryValue(accessory, 'roomTemperature', 21.5);
    buildService(accessory, { showRoomTemperatureSensor: true });
    const cached = sensor(accessory, ROOM);
    expect(cached).toBeDefined();

    // Restart while the unit leaves roomTemperature out of sensoryData
    setSensoryValue(accessory, 'roomTemperature', undefined);
    buildService(accessory, { showRoomTemperatureSensor: true });
    expect(sensor(accessory, ROOM)).toBe(cached);
    expect(cached!.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(21.5);
  });

  it('adds the sensor once a reading that was missing at startup appears', () => {
    const accessory = buildAccessory(althermaHeatPump);
    setSensoryValue(accessory, 'roomTemperature', undefined);
    const service = buildService(accessory, { showRoomTemperatureSensor: true });
    expect(sensor(accessory, ROOM)).toBeUndefined();

    setSensoryValue(accessory, 'roomTemperature', 19);
    service.refreshValues();
    const characteristic = sensor(accessory, ROOM)!.getCharacteristic(Characteristic.CurrentTemperature);
    expect(characteristic.value).toBe(19);
    expect(characteristic.props.minValue).toBe(-50);
  });

  it('does not add a sensor on refresh while its option is off', () => {
    const accessory = buildAccessory(althermaHeatPump);
    const service = buildService(accessory, {});
    service.refreshValues();
    expect(sensor(accessory, ROOM)).toBeUndefined();
    expect(outdoorAccessory(service)).toBeUndefined();
  });
});

describe('ClimateControlService — outdoor temperature sensor', () => {
  const ENABLED = { showOutdoorTemperatureSensor: true };

  it('is an accessory of its own, not a service of the indoor unit', () => {
    const accessory = buildAccessory(dx4Airco);
    const platform = restartPlatform(ENABLED);
    const registerSpy = vi.spyOn(platform.api, 'registerPlatformAccessories');
    const service = buildService(accessory, ENABLED, platform);

    const outdoor = outdoorAccessory(service)!;
    expect(outdoor.UUID).not.toBe(accessory.UUID);
    expect(outdoor.UUID).toBe(uuid.generate(accessory.context.device.getId() + ':outdoor-temperature'));
    expect(outdoor.displayName).toBe('TEST Outdoor Temperature');
    expect(outdoor.context).toEqual({ outdoorTemperatureOf: accessory.context.device.getId() });
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(registerSpy).toHaveBeenCalledWith('@mp-consulting/homebridge-daikin-cloud', 'DaikinCloud', [outdoor]);
    expect(sensor(accessory, LEGACY_OUTDOOR)).toBeUndefined();
    expect(accessory.getService(Service.TemperatureSensor)).toBeUndefined();
  });

  it('describes the accessory as a Daikin sensor', () => {
    const accessory = buildAccessory(dx4Airco);
    const service = buildService(accessory, ENABLED);
    const info = outdoorAccessory(service)!.getService(Service.AccessoryInformation)!;
    const gateway = accessory.context.device.desc.managementPoints.find(point => point.managementPointType === 'gateway') as any;

    expect(info.getCharacteristic(Characteristic.Manufacturer).value).toBe('Daikin');
    expect(info.getCharacteristic(Characteristic.Model).value).toBe(gateway.modelInfo.value);
    expect(info.getCharacteristic(Characteristic.SerialNumber).value).toBe(`${gateway.serialNumber.value}-OUT`);
  });

  it('uses the outdoor unit model when the device reports one', () => {
    const accessory = buildAccessory(unknownJan);
    setSensoryValue(accessory, 'outdoorTemperature', 12);
    const service = buildService(accessory, ENABLED);
    const info = outdoorAccessory(service)!.getService(Service.AccessoryInformation)!;
    expect(info.getCharacteristic(Characteristic.Model).value).toBe('RXYSA6A7V1B');
  });

  it('accepts an outdoor temperature below zero', () => {
    const accessory = buildAccessory(althermaHeatPump);
    setSensoryValue(accessory, 'outdoorTemperature', -12);
    const service = buildService(accessory, ENABLED);

    const characteristic = outdoorTemperature(service);
    expect(characteristic.props).toMatchObject({ minValue: -50, maxValue: 100, minStep: 0.1 });
    expect(characteristic.value).toBe(-12);
  });

  it('follows the device on refresh and keeps the last value when the reading disappears', () => {
    const accessory = buildAccessory(dx4Airco);
    const platform = restartPlatform(ENABLED);
    const registerSpy = vi.spyOn(platform.api, 'registerPlatformAccessories');
    const unregisterSpy = vi.spyOn(platform.api, 'unregisterPlatformAccessories');
    const service = buildService(accessory, ENABLED, platform);
    const outdoor = outdoorAccessory(service);

    setSensoryValue(accessory, 'outdoorTemperature', 7);
    service.refreshValues();
    expect(outdoorTemperature(service).value).toBe(7);

    setSensoryValue(accessory, 'outdoorTemperature', undefined);
    service.refreshValues();
    expect(outdoorAccessory(service)).toBe(outdoor);
    expect(outdoorTemperature(service).value).toBe(7);
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(unregisterSpy).not.toHaveBeenCalled();
  });

  it('adds no accessory for a device that does not report the reading (dx23)', () => {
    const accessory = buildAccessory(dx23Airco);
    const service = buildService(accessory, { showRoomTemperatureSensor: true, ...ENABLED });
    expect(sensor(accessory, ROOM)).toBeDefined();
    expect(outdoorAccessory(service)).toBeUndefined();
  });

  it('adds the accessory once a reading that was missing at startup appears', () => {
    const accessory = buildAccessory(dx4Airco);
    setSensoryValue(accessory, 'outdoorTemperature', undefined);
    const service = buildService(accessory, ENABLED);
    expect(outdoorAccessory(service)).toBeUndefined();

    setSensoryValue(accessory, 'outdoorTemperature', -3);
    service.refreshValues();
    expect(outdoorTemperature(service).value).toBe(-3);
  });

  it('restores the cached accessory after a restart, even while the reading is missing', () => {
    const accessory = buildAccessory(dx4Airco);
    setSensoryValue(accessory, 'outdoorTemperature', 9);
    const cached = outdoorAccessory(buildService(accessory, ENABLED))!;

    setSensoryValue(accessory, 'outdoorTemperature', undefined);
    const platform = restartPlatform(ENABLED, [accessory, cached]);
    const registerSpy = vi.spyOn(platform.api, 'registerPlatformAccessories');
    const unregisterSpy = vi.spyOn(platform.api, 'unregisterPlatformAccessories');
    const service = buildService(accessory, ENABLED, platform);

    expect(outdoorAccessory(service)).toBe(cached);
    expect(outdoorTemperature(service).value).toBe(9);
    expect(outdoorTemperature(service).props.minValue).toBe(-50);
    expect(registerSpy).not.toHaveBeenCalled();
    expect(unregisterSpy).not.toHaveBeenCalled();
  });

  it('unregisters the cached accessory once the option is turned off', () => {
    const accessory = buildAccessory(dx4Airco);
    const cached = outdoorAccessory(buildService(accessory, ENABLED))!;

    const platform = restartPlatform({}, [accessory, cached]);
    const unregisterSpy = vi.spyOn(platform.api, 'unregisterPlatformAccessories');
    const service = buildService(accessory, {}, platform);

    expect(unregisterSpy).toHaveBeenCalledTimes(1);
    expect(unregisterSpy).toHaveBeenCalledWith('@mp-consulting/homebridge-daikin-cloud', 'DaikinCloud', [cached]);
    expect(outdoorAccessory(service)).toBeUndefined();
    expect(platform.accessories).toEqual([accessory]);

    service.refreshValues();
    expect(unregisterSpy).toHaveBeenCalledTimes(1);
  });

  it('gives each device its own accessory', () => {
    const platform = restartPlatform(ENABLED);
    const first = buildService(buildAccessory(dx4Airco), ENABLED, platform);
    const second = buildService(buildAccessory({ ...dx4Airco, id: 'another-device-id' }), ENABLED, platform);

    expect(outdoorAccessory(first)).toBeDefined();
    expect(outdoorAccessory(second)).toBeDefined();
    expect(outdoorAccessory(second)!.UUID).not.toBe(outdoorAccessory(first)!.UUID);
  });

  it('removes the outdoor sensor service an earlier build left on the indoor unit', () => {
    const accessory = buildAccessory(dx4Airco);
    accessory.addService(Service.TemperatureSensor, 'TEST Outdoor Temperature', LEGACY_OUTDOOR);

    const service = buildService(accessory, ENABLED);
    expect(sensor(accessory, LEGACY_OUTDOOR)).toBeUndefined();
    expect(outdoorAccessory(service)).toBeDefined();

    accessory.addService(Service.TemperatureSensor, 'TEST Outdoor Temperature', LEGACY_OUTDOOR);
    buildService(accessory, {});
    expect(sensor(accessory, LEGACY_OUTDOOR)).toBeUndefined();
  });
});
