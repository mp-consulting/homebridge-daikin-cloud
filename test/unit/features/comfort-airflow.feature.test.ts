import { vi } from 'vitest';
import type { DaikinApi } from '../../../src/api';
import { DaikinCloudDevice } from '../../../src/api';
import { DeviceCapabilityDetector, getCapabilitySummary } from '../../../src/device';
import { FeatureManager } from '../../../src/features/feature-manager';
import type { DaikinCloudAccessoryContext } from '../../../src/platform';
import { PlatformAccessory } from 'homebridge/lib/platformAccessory';
import { dx4Airco } from '../../fixtures/dx4-airco';
import { dx23Airco2 } from '../../fixtures/dx23-airco-2';
import { createTestPlatform, hap, useFakeTimersPerTest } from '../../helpers/platform';

const { Service, Characteristic, uuid } = hap;

useFakeTimersPerTest();

const ENABLED = { showComfortAirflowSwitch: true };
const VERTICAL = '/operationModes/heating/fanDirection/vertical/currentMode';

/** dx4 in the given operation mode, with the given vertical airflow in heating mode. */
const dx4 = (vertical: string, operationMode = 'heating'): unknown => {
  const fixture = JSON.parse(JSON.stringify(dx4Airco));
  const climateControl = fixture.managementPoints[1];
  climateControl.operationMode.value = operationMode;
  climateControl.fanControl.value.operationModes.heating.fanDirection.vertical.currentMode.value = vertical;
  return fixture;
};

const build = (fixture: unknown, config: Record<string, unknown>) => {
  const updateDevice = vi.fn().mockResolvedValue(undefined);
  const device = new DaikinCloudDevice(JSON.parse(JSON.stringify(fixture)) as any, { updateDevice } as unknown as DaikinApi);
  /** [data point, value, path] of every write sent to the cloud. */
  const writes = () => updateDevice.mock.calls.map(([, , dataPoint, value, path]) => [dataPoint, value, path]);
  const accessory = new PlatformAccessory<DaikinCloudAccessoryContext>('TEST', uuid.generate(device.getId()));
  accessory.context.device = device;
  new FeatureManager(createTestPlatform(config), accessory, 'climateControl').setupFeatures();
  const getSwitch = () => accessory.getServiceById(Service.Switch, 'climateControl:comfort_airflow');
  const on = () => getSwitch()!.getCharacteristic(Characteristic.On);
  return { device, writes, getSwitch, on };
};

describe('Comfort airflow switch', () => {
  it('is added when the unit offers windNice and the switch is enabled', () => {
    expect(build(dx4('stop'), ENABLED).getSwitch()?.getCharacteristic(Characteristic.Name).value).toBe('Comfort airflow');
  });

  it('is off by default and not enabled by showExtraFeatures', () => {
    expect(build(dx4('stop'), {}).getSwitch()).toBeUndefined();
    expect(build(dx4('stop'), { showExtraFeatures: true }).getSwitch()).toBeUndefined();
  });

  it('is not added for a unit with vertical swing but no windNice (dx23-2)', () => {
    expect(build(dx23Airco2, ENABLED).getSwitch()).toBeUndefined();
  });

  it('is kept when the plugin starts in fan-only mode, which has no windNice', () => {
    expect(build(dx4('stop', 'fanOnly'), ENABLED).getSwitch()).toBeDefined();
  });

  it.each([['windNice', true], ['swing', false], ['stop', false]] as const)('reads %s as %s', async (value, expected) => {
    await expect(build(dx4(value), ENABLED).on().handleGetRequest()).resolves.toBe(expected);
  });

  it('writes windNice when turned on and stop when turned off', async () => {
    const { on, writes } = build(dx4('swing'), ENABLED);
    await on().handleSetRequest(true, undefined as any);
    await on().handleSetRequest(false, undefined as any);
    expect(writes()).toEqual([['fanControl', 'windNice', VERTICAL], ['fanControl', 'stop', VERTICAL]]);
  });

  it('leaves a vertical swing running when turned off', async () => {
    const { on, writes } = build(dx4('swing'), ENABLED);
    await on().handleSetRequest(false, undefined as any);
    expect(writes()).toEqual([]);
  });

  it('fails without writing when turned on in a mode without windNice', async () => {
    const { on, writes } = build(dx4('stop', 'fanOnly'), ENABLED);
    await expect(on().handleSetRequest(true, undefined as any)).rejects.toBeDefined();
    expect(writes()).toEqual([]);
  });

  it('is listed in the capability summary only when offered', () => {
    const summary = (fixture: unknown) => getCapabilitySummary(
      new DeviceCapabilityDetector(build(fixture, {}).device, 'climateControl').getCapabilities());
    expect(summary(dx4Airco)).toContain('comfort-airflow');
    expect(summary(dx23Airco2)).not.toContain('comfort-airflow');
  });
});
