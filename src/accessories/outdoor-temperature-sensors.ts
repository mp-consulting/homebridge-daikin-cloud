/**
 * Outdoor temperature sensor accessories
 *
 * The outdoor temperature is measured by the outdoor unit, not in the room of
 * the indoor unit that reports it. It is therefore its own platform accessory,
 * which the Home app lets the user put in any room, rather than a service of
 * the indoor unit's accessory.
 *
 * There is one accessory per device that reports the reading. Daikin gives the
 * outdoor unit no identifier, so indoor units sharing one outdoor unit cannot
 * be told apart from units that each have their own.
 */

import type { PlatformAccessory, Service } from 'homebridge';
import type { DaikinCloudDevice } from '../api';
import type { DaikinCloudAccessoryContext, DaikinCloudPlatform } from '../platform';
import { PLATFORM_NAME, PLUGIN_NAME } from '../settings';

/** HomeKit's default CurrentTemperature range is 0–100 °C; outdoor readings go below zero. */
export const SENSOR_TEMP_MIN = -50;
export const SENSOR_TEMP_MAX = 100;
export const SENSOR_TEMP_STEP = 0.1;

const UUID_SUFFIX = ':outdoor-temperature';
const LABEL = 'Outdoor Temperature';

/** Context of an outdoor temperature accessory: the id of the device whose reading it shows. */
export interface OutdoorTemperatureAccessoryContext {
  outdoorTemperatureOf: string;
}

type OutdoorAccessory = PlatformAccessory<OutdoorTemperatureAccessoryContext>;

export class OutdoorTemperatureSensors {
  /** Accessories set up since startup, by UUID. Cached ones stay in `platform.accessories` until then. */
  private readonly active = new Map<string, OutdoorAccessory>();

  constructor(private readonly platform: DaikinCloudPlatform) {}

  /** The outdoor temperature accessory of a device, cached or created since startup. */
  get(deviceId: string): OutdoorAccessory | undefined {
    const uuid = this.uuid(deviceId);
    return this.active.get(uuid) ?? this.cached().find(accessory => accessory.UUID === uuid);
  }

  /**
   * Push a device's outdoor temperature to its accessory.
   *
   * The accessory is created once the device reports the reading. One that
   * exists is kept with its last value while the reading is missing: removing
   * it would lose its room and automations in the Home app.
   */
  update(parent: PlatformAccessory<DaikinCloudAccessoryContext>, temperature: number | undefined): void {
    const device = parent.context.device;
    const deviceId = device.getId();
    if (!this.platform.configManager.isFeatureEnabled('showOutdoorTemperatureSensor')) {
      this.remove(deviceId);
      return;
    }

    const uuid = this.uuid(deviceId);
    let accessory = this.active.get(uuid);
    if (!accessory) {
      accessory = this.cached().find(candidate => candidate.UUID === uuid);
      if (!accessory && temperature === undefined) {
        return;
      }
      accessory = accessory ?? this.create(deviceId, uuid, `${parent.displayName} ${LABEL}`);
      this.configure(accessory, device);
      this.active.set(uuid, accessory);
    }

    if (temperature !== undefined) {
      this.sensorOf(accessory).getCharacteristic(this.platform.Characteristic.CurrentTemperature)
        .updateValue(Math.max(SENSOR_TEMP_MIN, Math.min(SENSOR_TEMP_MAX, temperature)));
    }
  }

  /** Unregister a device's outdoor temperature accessory, if it has one. */
  remove(deviceId: string): void {
    const accessory = this.get(deviceId);
    if (accessory) {
      this.unregister([accessory]);
    }
  }

  /**
   * Unregister the accessories that are no longer wanted: all of them once the
   * option is turned off, else those of devices that left the account.
   */
  prune(deviceIds: ReadonlySet<string>): void {
    const enabled = this.platform.configManager.isFeatureEnabled('showOutdoorTemperatureSensor');
    const known = [...new Set([...this.active.values(), ...this.cached()])];
    this.unregister(known.filter(accessory => !enabled || !deviceIds.has(accessory.context.outdoorTemperatureOf)));
  }

  private uuid(deviceId: string): string {
    return this.platform.api.hap.uuid.generate(deviceId + UUID_SUFFIX);
  }

  /** The outdoor temperature accessories Homebridge restored from its cache. */
  private cached(): OutdoorAccessory[] {
    return (this.platform.accessories as unknown as OutdoorAccessory[])
      .filter(accessory => typeof accessory.context?.outdoorTemperatureOf === 'string');
  }

  private create(deviceId: string, uuid: string, name: string): OutdoorAccessory {
    this.platform.log.info(`[Platform] Adding new accessory: ${name} (id: ${deviceId})`);
    const accessory = new this.platform.api.platformAccessory<OutdoorTemperatureAccessoryContext>(
      name, uuid, this.platform.api.hap.Categories.SENSOR);
    accessory.context.outdoorTemperatureOf = deviceId;
    this.sensorOf(accessory);
    this.platform.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
    return accessory;
  }

  private sensorOf(accessory: OutdoorAccessory): Service {
    return accessory.getService(this.platform.Service.TemperatureSensor)
      ?? accessory.addService(this.platform.Service.TemperatureSensor, accessory.displayName);
  }

  private configure(accessory: OutdoorAccessory, device: DaikinCloudDevice): void {
    const { Characteristic, Service } = this.platform;
    const info = accessory.getService(Service.AccessoryInformation) ?? accessory.addService(Service.AccessoryInformation);
    info
      .setCharacteristic(Characteristic.Manufacturer, 'Daikin')
      .setCharacteristic(Characteristic.Model, this.model(device))
      .setCharacteristic(Characteristic.SerialNumber, this.serialNumber(device));

    // Widen the range before the first value: a reading below zero is outside
    // HomeKit's default 0–100 °C.
    this.sensorOf(accessory).getCharacteristic(Characteristic.CurrentTemperature)
      .setProps({ minValue: SENSOR_TEMP_MIN, maxValue: SENSOR_TEMP_MAX, minStep: SENSOR_TEMP_STEP });
  }

  /** The outdoor unit's model when Daikin reports it, else the device's. */
  private model(device: DaikinCloudDevice): string {
    return this.stringValue(device, 'outdoorUnit', 'modelInfo')
      ?? this.stringValue(device, 'gateway', 'modelInfo')
      ?? device.getDescription().deviceModel
      ?? 'Unknown';
  }

  /** Daikin reports no outdoor unit serial number: derive one from the gateway's. */
  private serialNumber(device: DaikinCloudDevice): string {
    return `${this.stringValue(device, 'gateway', 'serialNumber') ?? device.getId()}-OUT`;
  }

  private stringValue(device: DaikinCloudDevice, managementPointType: string, dataPoint: string): string | undefined {
    const managementPoint = device.desc.managementPoints.find(point => point.managementPointType === managementPointType);
    const value = (managementPoint as Record<string, { value?: unknown } | undefined> | undefined)?.[dataPoint]?.value;
    return typeof value === 'string' && value !== '' ? value : undefined;
  }

  private unregister(accessories: OutdoorAccessory[]): void {
    if (accessories.length === 0) {
      return;
    }
    for (const accessory of accessories) {
      this.platform.log.info(`[Platform] Removing accessory: ${accessory.displayName}`);
      this.active.delete(accessory.UUID);
      const index = (this.platform.accessories as unknown[]).indexOf(accessory);
      if (index !== -1) {
        this.platform.accessories.splice(index, 1);
      }
    }
    this.platform.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, accessories);
  }
}
