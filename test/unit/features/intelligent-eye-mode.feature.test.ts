import { vi } from 'vitest';
import type { DaikinApi } from '../../../src/api';
import { DaikinCloudDevice } from '../../../src/api';
import { DeviceCapabilityDetector, getCapabilitySummary } from '../../../src/device';
import { FeatureManager } from '../../../src/features/feature-manager';
import type { DaikinCloudAccessoryContext } from '../../../src/platform';
import { PlatformAccessory } from 'homebridge/lib/platformAccessory';
import { dx4Airco } from '../../fixtures/dx4-airco';
import { createTestPlatform, hap, useFakeTimersPerTest } from '../../helpers/platform';

const { Service, Characteristic, uuid } = hap;

useFakeTimersPerTest();

/** dx4 as reported by an FTXM35A2V1B (BRP069C4x) with the Mobile App login. */
const withIntelligentEye = (value: 'on' | 'off'): unknown => {
  const fixture = JSON.parse(JSON.stringify(dx4Airco));
  fixture.managementPoints[1].intelligentEyeMode = { settable: true, values: ['on', 'off'], value };
  return fixture;
};

const build = (fixture: unknown, config: Record<string, unknown>) => {
  const device = new DaikinCloudDevice(JSON.parse(JSON.stringify(fixture)) as any, {} as DaikinApi);
  const setDataMock = vi.fn().mockResolvedValue(undefined);
  device.setData = setDataMock as unknown as typeof device.setData;
  const accessory = new PlatformAccessory<DaikinCloudAccessoryContext>('TEST', uuid.generate(device.getId()));
  accessory.context.device = device;
  new FeatureManager(createTestPlatform(config), accessory, 'climateControl').setupFeatures();
  const getSwitch = () => accessory.getServiceById(Service.Switch, 'climateControl:intelligent_eye_mode');
  return { device, setDataMock, getSwitch };
};

describe('Intelligent Eye switch', () => {
  it('is added when the unit reports intelligentEyeMode and the switch is enabled', () => {
    const { getSwitch } = build(withIntelligentEye('off'), { showIntelligentEyeMode: true });
    expect(getSwitch()).toBeDefined();
    expect(getSwitch()!.getCharacteristic(Characteristic.Name).value).toBe('Intelligent Eye');
  });

  it('follows showExtraFeatures when it has no setting of its own', () => {
    expect(build(withIntelligentEye('off'), { showExtraFeatures: true }).getSwitch()).toBeDefined();
    expect(build(withIntelligentEye('off'), { showExtraFeatures: true, showIntelligentEyeMode: false }).getSwitch()).toBeUndefined();
  });

  it('is not added when the unit does not report intelligentEyeMode', () => {
    expect(build(dx4Airco, { showIntelligentEyeMode: true }).getSwitch()).toBeUndefined();
  });

  it.each([['on', true], ['off', false]] as const)('reads %s as %s', async (value, expected) => {
    const { getSwitch } = build(withIntelligentEye(value), { showIntelligentEyeMode: true });
    await expect(getSwitch()!.getCharacteristic(Characteristic.On).handleGetRequest()).resolves.toBe(expected);
  });

  it('writes on and off to intelligentEyeMode', async () => {
    const { getSwitch, setDataMock } = build(withIntelligentEye('off'), { showIntelligentEyeMode: true });
    const on = getSwitch()!.getCharacteristic(Characteristic.On);
    await on.handleSetRequest(true, undefined as any);
    await on.handleSetRequest(false, undefined as any);
    expect(setDataMock.mock.calls).toEqual([
      ['climateControl', 'intelligentEyeMode', 'on', undefined],
      ['climateControl', 'intelligentEyeMode', 'off', undefined],
    ]);
  });

  it('is listed in the capability summary only when reported', () => {
    const summary = (fixture: unknown) => getCapabilitySummary(
      new DeviceCapabilityDetector(build(fixture, {}).device, 'climateControl').getCapabilities());
    expect(summary(withIntelligentEye('off'))).toContain('intelligent-eye');
    expect(summary(dx4Airco)).not.toContain('intelligent-eye');
  });
});
