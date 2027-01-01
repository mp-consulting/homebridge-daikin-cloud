/**
 * Comfort Airflow Feature
 *
 * Keeps the air from blowing directly at people: the flap points down when
 * heating and up when cooling. Daikin stores it as 'windNice', a third value of
 * the vertical fan direction next to 'stop' and 'swing', so turning it on ends a
 * vertical swing and the other way round.
 */

import type { CharacteristicValue } from 'homebridge';
import { OnOffDataPointFeature } from '../on-off-data-point-feature';
import { DataPaths } from '../../device/data-paths';
import { DaikinFanDirectionVerticalModes } from '../../types';

export class ComfortAirflowFeature extends OnOffDataPointFeature {
  protected readonly spec = {
    name: 'Comfort airflow',
    subtype: 'comfort_airflow',
    configKey: 'showComfortAirflowSwitch',
    dataPoint: 'fanControl',
    path: (operationMode: string) => DataPaths.fanDirection(operationMode, 'vertical'),
    onValue: DaikinFanDirectionVerticalModes.WIND_NICE,
    offValue: DaikinFanDirectionVerticalModes.STOP,
    capability: 'hasComfortAirflow',
    skipWhenUnchanged: true,
  } as const;

  async handleSet(value: CharacteristicValue): Promise<void> {
    // Not every operation mode offers it (e.g. fan only).
    const offered = this.getData(this.spec.dataPoint, this.currentPath()).values ?? [];
    if (value && !offered.includes(this.spec.onValue)) {
      this.log.warn(`[${this.name}] ${this.featureName}: not available in ${this.currentOperationMode()} mode`);
      const { HapStatusError, HAPStatus } = this.platform.api.hap;
      throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
    await super.handleSet(value);
  }
}
