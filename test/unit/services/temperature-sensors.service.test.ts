import { vi } from 'vitest';
import { ClimateControlService } from '../../../src/services';
import type { DaikinApi } from '../../../src/api';
import { DaikinCloudDevice } from '../../../src/api';
import type { DaikinCloudAccessoryContext } from '../../../src/platform';
import { PlatformAccessory } from 'homebridge/lib/platformAccessory';
import { dx4Airco } from '../../fixtures/dx4-airco';
import { dx23Airco } from '../../fixtures/dx23-airco';
import { althermaHeatPump } from '../../fixtures/altherma-heat-pump';
import { createTestPlatform, hap, useFakeTimersPerTest } from '../../helpers/platform';

const { Characteristic, Service, uuid } = hap;

useFakeTimersPerTest();

const ROOM = 'room_temperature';
const OUTDOOR = 'outdoor_temperature';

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
): ClimateControlService => {
  const mp = accessory.context.device.desc.managementPoints.find(point => point.managementPointType === 'climateControl')!;
  return new ClimateControlService(createTestPlatform(config), accessory, mp.embeddedId);
};

const sensor = (accessory: Accessory, subtype: string) => accessory.getServiceById(Service.TemperatureSensor, subtype);

const setSensoryValue = (accessory: Accessory, key: string, value: unknown): void => {
  const mp = accessory.context.device.desc.managementPoints.find(point => point.managementPointType === 'climateControl') as any;
  if (value === undefined) {
    delete mp.sensoryData.value[key];
  } else {
    mp.sensoryData.value[key] = { ...mp.sensoryData.value[key], value };
  }
};

describe('ClimateControlService — temperature sensors', () => {
  it('adds no sensor by default (altherma)', () => {
    const accessory = buildAccessory(althermaHeatPump);
    buildService(accessory, {});
    expect(sensor(accessory, ROOM)).toBeUndefined();
    expect(sensor(accessory, OUTDOOR)).toBeUndefined();
  });

  it('adds only the sensor that is enabled (altherma)', () => {
    const accessory = buildAccessory(althermaHeatPump);
    buildService(accessory, { showOutdoorTemperatureSensor: true });
    expect(sensor(accessory, ROOM)).toBeUndefined();
    expect(sensor(accessory, OUTDOOR)).toBeDefined();
  });

  it('shows the room and outdoor readings, not the leaving water temperature (altherma)', () => {
    const accessory = buildAccessory(althermaHeatPump);
    setSensoryValue(accessory, 'roomTemperature', 21.5);
    setSensoryValue(accessory, 'outdoorTemperature', 4);
    buildService(accessory, { showRoomTemperatureSensor: true, showOutdoorTemperatureSensor: true });

    expect(sensor(accessory, ROOM)!.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(21.5);
    expect(sensor(accessory, OUTDOOR)!.getCharacteristic(Characteristic.CurrentTemperature).value).toBe(4);
    expect(sensor(accessory, ROOM)!.getCharacteristic(Characteristic.ConfiguredName).value).toBe('TEST Room Temperature');
    expect(sensor(accessory, OUTDOOR)!.getCharacteristic(Characteristic.ConfiguredName).value).toBe('TEST Outdoor Temperature');
  });

  it('accepts an outdoor temperature below zero', () => {
    const accessory = buildAccessory(althermaHeatPump);
    setSensoryValue(accessory, 'outdoorTemperature', -12);
    buildService(accessory, { showOutdoorTemperatureSensor: true });

    const characteristic = sensor(accessory, OUTDOOR)!.getCharacteristic(Characteristic.CurrentTemperature);
    expect(characteristic.props.minValue).toBeLessThanOrEqual(-12);
    expect(characteristic.value).toBe(-12);
  });

  it('follows the device on refresh and keeps the last value when a reading disappears', () => {
    const accessory = buildAccessory(dx4Airco);
    const service = buildService(accessory, { showRoomTemperatureSensor: true, showOutdoorTemperatureSensor: true });
    const outdoor = sensor(accessory, OUTDOOR)!.getCharacteristic(Characteristic.CurrentTemperature);

    setSensoryValue(accessory, 'outdoorTemperature', 7);
    service.refreshValues();
    expect(outdoor.value).toBe(7);

    setSensoryValue(accessory, 'outdoorTemperature', undefined);
    service.refreshValues();
    expect(outdoor.value).toBe(7);
  });

  it('adds no sensor for a reading the device does not report (dx23 has no outdoor temperature)', () => {
    const accessory = buildAccessory(dx23Airco);
    buildService(accessory, { showRoomTemperatureSensor: true, showOutdoorTemperatureSensor: true });
    expect(sensor(accessory, ROOM)).toBeDefined();
    expect(sensor(accessory, OUTDOOR)).toBeUndefined();
  });

  it('removes a cached sensor once its option is turned off', () => {
    const accessory = buildAccessory(dx4Airco);
    buildService(accessory, { showRoomTemperatureSensor: true, showOutdoorTemperatureSensor: true });
    expect(sensor(accessory, ROOM)).toBeDefined();

    buildService(accessory, { showOutdoorTemperatureSensor: true });
    expect(sensor(accessory, ROOM)).toBeUndefined();
    expect(sensor(accessory, OUTDOOR)).toBeDefined();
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
    expect(sensor(accessory, OUTDOOR)).toBeUndefined();
  });
});
