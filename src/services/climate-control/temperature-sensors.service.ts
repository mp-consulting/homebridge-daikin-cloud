/**
 * Temperature sensor services
 *
 * The HeaterCooler has a single CurrentTemperature, which follows the unit's
 * control mode: on a heat pump controlled by leaving water temperature it shows
 * the water temperature, and no unit shows the outdoor temperature. These
 * optional sensors put the room and outdoor readings of `sensoryData` in the
 * Home app as their own tiles.
 *
 * The room sensor is a TemperatureSensor service of the unit's accessory. The
 * outdoor sensor is its own accessory (see OutdoorTemperatureSensors), so it
 * can be put in another room than the indoor unit.
 *
 * Each is gated behind its own config option (`showRoomTemperatureSensor`,
 * `showOutdoorTemperatureSensor`) and only added once the device reports that
 * reading.
 */

import type { PlatformAccessory, Service } from 'homebridge';
import type { DaikinCloudAccessoryContext, DaikinCloudPlatform } from '../../platform';
import type { StandaloneFeatureConfigKey } from '../../config/config-manager';

import { SENSOR_TEMP_MAX, SENSOR_TEMP_MIN, SENSOR_TEMP_STEP } from '../../accessories/outdoor-temperature-sensors';

const OUTDOOR_DATA_KEY = 'outdoorTemperature';
/** Subtype of the outdoor sensor service earlier builds added to the unit's accessory. */
const LEGACY_OUTDOOR_SUBTYPE = 'outdoor_temperature';

interface SensorDefinition {
  configKey: StandaloneFeatureConfigKey;
  /** Key of the reading in the climateControl `sensoryData` value. */
  dataKey: string;
  subtype: string;
  label: string;
}

const SENSORS: readonly SensorDefinition[] = [
  { configKey: 'showRoomTemperatureSensor', dataKey: 'roomTemperature', subtype: 'room_temperature', label: 'Room Temperature' },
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
    const legacyOutdoor = this.accessory.getServiceById(this.platform.Service.TemperatureSensor, LEGACY_OUTDOOR_SUBTYPE);
    if (legacyOutdoor) {
      this.platform.log.debug(`[${this.name}] Removing Outdoor Temperature sensor service, now its own accessory`);
      this.accessory.removeService(legacyOutdoor);
    }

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
    this.updateOutdoor();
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
    this.updateOutdoor();
  }

  /** The outdoor sensor is an accessory of its own, added, kept and removed by the platform. */
  private updateOutdoor(): void {
    this.platform.outdoorTemperatureSensors.update(this.accessory, this.readNumber(OUTDOOR_DATA_KEY));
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

    // Widen the range before the first value, as HomeKit's default is 0–100 °C.
    service.getCharacteristic(Characteristic.CurrentTemperature)
      .setProps({ minValue: SENSOR_TEMP_MIN, maxValue: SENSOR_TEMP_MAX, minStep: SENSOR_TEMP_STEP });
    return service;
  }

  private read(sensor: SensorDefinition): number | undefined {
    const value = this.readNumber(sensor.dataKey);
    return value === undefined ? undefined : Math.max(SENSOR_TEMP_MIN, Math.min(SENSOR_TEMP_MAX, value));
  }

  private readNumber(dataKey: string): number | undefined {
    const value = this.readTemperature(dataKey);
    return typeof value === 'number' && isFinite(value) ? value : undefined;
  }
}
