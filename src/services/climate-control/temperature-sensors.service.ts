/**
 * Temperature sensor services
 *
 * The HeaterCooler has a single CurrentTemperature, which follows the unit's
 * control mode: on a heat pump controlled by leaving water temperature it shows
 * the water temperature, and no unit shows the outdoor temperature. These
 * optional TemperatureSensor services put the room and outdoor readings of
 * `sensoryData` in the Home app as their own tiles.
 *
 * Each is gated behind its own config option (`showRoomTemperatureSensor`,
 * `showOutdoorTemperatureSensor`) and only added when the device reports that
 * reading.
 */

import type { PlatformAccessory, Service } from 'homebridge';
import type { DaikinCloudAccessoryContext, DaikinCloudPlatform } from '../../platform';
import type { StandaloneFeatureConfigKey } from '../../config/config-manager';

/** HomeKit's default CurrentTemperature range is 0–100 °C; outdoor readings go below zero. */
const SENSOR_TEMP_MIN = -50;
const SENSOR_TEMP_MAX = 100;
const SENSOR_TEMP_STEP = 0.1;

interface SensorDefinition {
  configKey: StandaloneFeatureConfigKey;
  /** Key of the reading in the climateControl `sensoryData` value. */
  dataKey: string;
  subtype: string;
  label: string;
}

const SENSORS: readonly SensorDefinition[] = [
  { configKey: 'showRoomTemperatureSensor', dataKey: 'roomTemperature', subtype: 'room_temperature', label: 'Room Temperature' },
  { configKey: 'showOutdoorTemperatureSensor', dataKey: 'outdoorTemperature', subtype: 'outdoor_temperature', label: 'Outdoor Temperature' },
];

export class TemperatureSensorsService {
  private readonly services = new Map<SensorDefinition, Service>();

  constructor(
    private readonly platform: DaikinCloudPlatform,
    private readonly accessory: PlatformAccessory<DaikinCloudAccessoryContext>,
    private readonly name: string,
    private readonly readTemperature: (dataKey: string) => unknown,
  ) {}

  setup(): void {
    const { Characteristic, Service } = this.platform;

    for (const sensor of SENSORS) {
      const existing = this.accessory.getServiceById(Service.TemperatureSensor, sensor.subtype);
      const temperature = this.read(sensor);

      if (!this.platform.configManager.isFeatureEnabled(sensor.configKey) || temperature === undefined) {
        if (existing) {
          this.platform.log.debug(`[${this.name}] Removing ${sensor.label} sensor`);
          this.accessory.removeService(existing);
        }
        this.services.delete(sensor);
        continue;
      }

      const sensorName = `${this.name} ${sensor.label}`;
      this.platform.log.debug(`[${this.name}] Adding ${sensor.label} sensor`);
      const service = existing || this.accessory.addService(Service.TemperatureSensor, sensorName, sensor.subtype);
      service.setCharacteristic(Characteristic.Name, sensorName);
      service.addOptionalCharacteristic(Characteristic.ConfiguredName);
      service.setCharacteristic(Characteristic.ConfiguredName, sensorName);

      // Widen the range before the first value: an outdoor reading below zero
      // is outside HomeKit's default 0–100 °C.
      service.getCharacteristic(Characteristic.CurrentTemperature)
        .setProps({ minValue: SENSOR_TEMP_MIN, maxValue: SENSOR_TEMP_MAX, minStep: SENSOR_TEMP_STEP })
        .updateValue(temperature);
      this.services.set(sensor, service);
    }
  }

  /** Push the current readings; a reading the device stopped reporting keeps its last value. */
  refresh(): void {
    for (const [sensor, service] of this.services) {
      const temperature = this.read(sensor);
      if (temperature !== undefined) {
        service.getCharacteristic(this.platform.Characteristic.CurrentTemperature).updateValue(temperature);
      }
    }
  }

  private read(sensor: SensorDefinition): number | undefined {
    const value = this.readTemperature(sensor.dataKey);
    if (typeof value !== 'number' || !isFinite(value)) {
      return undefined;
    }
    return Math.max(SENSOR_TEMP_MIN, Math.min(SENSOR_TEMP_MAX, value));
  }
}
