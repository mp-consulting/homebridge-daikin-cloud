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

const verticalDirection = (operationMode: string): string => DataPaths.fanDirection(operationMode, 'vertical');

export class ComfortAirflowFeature extends OnOffDataPointFeature {
  protected readonly spec = {
    name: 'Comfort airflow',
    subtype: 'comfort_airflow',
    configKey: 'showComfortAirflowSwitch',
    dataPoint: 'fanControl',
    path: verticalDirection,
    onValue: DaikinFanDirectionVerticalModes.WIND_NICE,
    offValue: DaikinFanDirectionVerticalModes.STOP,
    capability: 'hasComfortAirflow',
  } as const;

  async handleSet(value: CharacteristicValue): Promise<void> {
    if (!value && !(await this.handleGet())) {
      this.log.debug(`[${this.name}] SET ${this.featureName} skipped — not active`);
      return;
    }
    if (value) {
      // Not every operation mode offers it (e.g. fan only).
      const operationMode = String(this.getData('operationMode').value);
      const offered = this.getData('fanControl', verticalDirection(operationMode)).values ?? [];
      if (!offered.includes(DaikinFanDirectionVerticalModes.WIND_NICE)) {
        await this.write(this.featureName, () => Promise.reject(new Error(`not available in ${operationMode} mode`)));
      }
    }
    await super.handleSet(value);
  }
}
