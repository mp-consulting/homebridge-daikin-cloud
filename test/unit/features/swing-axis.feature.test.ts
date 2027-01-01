import { vi } from 'vitest';
import type { DaikinApi } from '../../../src/api';
import { DaikinCloudDevice } from '../../../src/api';
import { FeatureManager } from '../../../src/features/feature-manager';
import type { DaikinCloudAccessoryContext } from '../../../src/platform';
import { PlatformAccessory } from 'homebridge/lib/platformAccessory';
import { dx4Airco } from '../../fixtures/dx4-airco';
import { dx23Airco } from '../../fixtures/dx23-airco';
import { dx23Airco2 } from '../../fixtures/dx23-airco-2';
import { createTestPlatform, hap, useFakeTimersPerTest } from '../../helpers/platform';

const { Service, Characteristic, uuid } = hap;

useFakeTimersPerTest();

type Axis = 'vertical' | 'horizontal';

const BOTH = { showVerticalSwingSwitch: true, showHorizontalSwingSwitch: true };

const path = (axis: Axis, mode = 'heating') => `/operationModes/${mode}/fanDirection/${axis}/currentMode`;

/** dx4 in heating mode with the given swing value per axis. */
const swinging = (axes: Partial<Record<Axis, string>>): any => {
  const fixture = JSON.parse(JSON.stringify(dx4Airco));
  const direction = fixture.managementPoints[1].fanControl.value.operationModes.heating.fanDirection;
  for (const [axis, value] of Object.entries(axes)) {
    direction[axis].currentMode.value = value;
  }
  return fixture;
};

const build = (fixture: unknown, config: Record<string, unknown>) => {
  const updateDevice = vi.fn().mockResolvedValue(undefined);
  const device = new DaikinCloudDevice(JSON.parse(JSON.stringify(fixture)) as any, { updateDevice } as unknown as DaikinApi);
  /** [data point, value, path] of every write sent to the cloud. */
  const writes = () => updateDevice.mock.calls.map(([, , dataPoint, value, dataPath]) => [dataPoint, value, dataPath]);
  const accessory = new PlatformAccessory<DaikinCloudAccessoryContext>('TEST', uuid.generate(device.getId()));
  accessory.context.device = device;
  new FeatureManager(createTestPlatform(config), accessory, 'climateControl').setupFeatures();
  const getSwitch = (axis: Axis) => accessory.getServiceById(Service.Switch, `climateControl:${axis}_swing`);
  const on = (axis: Axis) => getSwitch(axis)!.getCharacteristic(Characteristic.On);
  return { writes, getSwitch, on };
};

describe('Vertical and Horizontal swing switches', () => {
  it('are added for a unit with both axes (dx4)', () => {
    const { getSwitch } = build(dx4Airco, BOTH);
    expect(getSwitch('vertical')?.getCharacteristic(Characteristic.Name).value).toBe('Vertical swing');
    expect(getSwitch('horizontal')?.getCharacteristic(Characteristic.Name).value).toBe('Horizontal swing');
  });

  it('are added only for the axis the unit has (dx23-2 has vertical only)', () => {
    const { getSwitch } = build(dx23Airco2, BOTH);
    expect(getSwitch('vertical')).toBeDefined();
    expect(getSwitch('horizontal')).toBeUndefined();
  });

  it('are not added for a unit without swing (dx23)', () => {
    const { getSwitch } = build(dx23Airco, BOTH);
    expect(getSwitch('vertical')).toBeUndefined();
    expect(getSwitch('horizontal')).toBeUndefined();
  });

  it('are enabled one by one, and never by showExtraFeatures', () => {
    const one = build(dx4Airco, { showHorizontalSwingSwitch: true });
    expect(one.getSwitch('horizontal')).toBeDefined();
    expect(one.getSwitch('vertical')).toBeUndefined();

    const extra = build(dx4Airco, { showExtraFeatures: true });
    expect(extra.getSwitch('horizontal')).toBeUndefined();
    expect(extra.getSwitch('vertical')).toBeUndefined();
  });

  it('read their own axis only', async () => {
    const { on } = build(swinging({ horizontal: 'swing', vertical: 'stop' }), BOTH);
    await expect(on('horizontal').handleGetRequest()).resolves.toBe(true);
    await expect(on('vertical').handleGetRequest()).resolves.toBe(false);
  });

  it.each(['vertical', 'horizontal'] as const)('%s writes its own axis only', async (axis) => {
    const { on, writes } = build(dx4Airco, BOTH);
    await on(axis).handleSetRequest(true, undefined as any);
    await on(axis).handleSetRequest(false, undefined as any);
    expect(writes()).toEqual([
      ['fanControl', 'swing', path(axis)],
      ['fanControl', 'stop', path(axis)],
    ]);
  });

  it('write to the current operation mode', async () => {
    const fixture = swinging({});
    fixture.managementPoints[1].operationMode.value = 'cooling';
    const { on, writes } = build(fixture, BOTH);
    await on('vertical').handleSetRequest(true, undefined as any);
    expect(writes()).toEqual([['fanControl', 'swing', path('vertical', 'cooling')]]);
  });

  it('read Comfort airflow (windNice) as off, and turning off leaves it running', async () => {
    const { on, writes } = build(swinging({ vertical: 'windNice' }), BOTH);
    await expect(on('vertical').handleGetRequest()).resolves.toBe(false);
    await on('vertical').handleSetRequest(false, undefined as any);
    expect(writes()).toEqual([]);
  });

  it('skip the write when the axis is already swinging', async () => {
    const { on, writes } = build(swinging({ vertical: 'swing' }), BOTH);
    await on('vertical').handleSetRequest(true, undefined as any);
    expect(writes()).toEqual([]);
  });
});
