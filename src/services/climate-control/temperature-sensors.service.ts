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
 * `showOutdoorTemperatureSensor`) and only added once the device reports that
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
  constructor(
    private readonly platform: DaikinCloudPlatform,
    private readonly accessory: PlatformAccessory<DaikinCloudAccessoryContext>,
    private readonly name: string,
    private readonly readTemperature: (dataKey: string) => unknown,
  ) {}

  /**
   * Remove the sensors whose option is off and restore or add the others.
   *
   * A sensor whose option is on but whose reading is missing is kept if it is
   * cached: an Altherma leaves `roomTemperature` out while it is controlled by
   * leaving water temperature, and removing the service would lose its room and
   * automations in the Home app.
   */
  setup(): void {
    for (const sensor of SENSORS) {
      const existing = this.find(sensor);
      if (!this.platform.configManager.isFeatureEnabled(sensor.configKey)) {
        if (existing) {
          this.platform.log.debug(`[${this.name}] Removing ${sensor.label} sensor`);
          this.accessory.removeService(existing);
        }
        continue;
      }
      if (existing) {
        this.configure(sensor, existing);
      }
      this.update(sensor);
    }
  }

  /**
   * Push the current readings. A reading the device stopped reporting keeps its
   * last value, and one it starts reporting gets its sensor then.
   */
  refresh(): void {
    for (const sensor of SENSORS) {
      if (this.platform.configManager.isFeatureEnabled(sensor.configKey)) {
        this.update(sensor);
      }
    }
  }

  private find(sensor: SensorDefinition): Service | undefined {
    return this.accessory.getServiceById(this.platform.Service.TemperatureSensor, sensor.subtype);
  }

  private update(sensor: SensorDefinition): void {
    const temperature = this.read(sensor);
    if (temperature === undefined) {
      return;
    }
    const service = this.find(sensor) ?? this.add(sensor);
    service.getCharacteristic(this.platform.Characteristic.CurrentTemperature).updateValue(temperature);
  }

  private add(sensor: SensorDefinition): Service {
    this.platform.log.debug(`[${this.name}] Adding ${sensor.label} sensor`);
    const service = this.accessory.addService(
      this.platform.Service.TemperatureSensor, `${this.name} ${sensor.label}`, sensor.subtype);
    return this.configure(sensor, service);
  }

  private configure(sensor: SensorDefinition, service: Service): Service {
    const { Characteristic } = this.platform;
    const sensorName = `${this.name} ${sensor.label}`;
    service.setCharacteristic(Characteristic.Name, sensorName);
    service.addOptionalCharacteristic(Characteristic.ConfiguredName);
    service.setCharacteristic(Characteristic.ConfiguredName, sensorName);

    // Widen the range before the first value: an outdoor reading below zero
    // is outside HomeKit's default 0–100 °C.
    service.getCharacteristic(Characteristic.CurrentTemperature)
      .setProps({ minValue: SENSOR_TEMP_MIN, maxValue: SENSOR_TEMP_MAX, minStep: SENSOR_TEMP_STEP });
    return service;
  }

  private read(sensor: SensorDefinition): number | undefined {
    const value = this.readTemperature(sensor.dataKey);
    if (typeof value !== 'number' || !isFinite(value)) {
      return undefined;
    }
    return Math.max(SENSOR_TEMP_MIN, Math.min(SENSOR_TEMP_MAX, value));
  }
}
