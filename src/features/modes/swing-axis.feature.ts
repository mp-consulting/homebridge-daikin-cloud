/**
 * Swing Axis Features
 *
 * Vertical (up-down) and horizontal (left-right) swing as separate switches.
 * The HeaterCooler's SwingMode and the Oscillation switch always move both axes
 * together; these write one axis and leave the other as it is.
 *
 * The vertical axis can also be on Comfort airflow ('windNice'). That reads as
 * off here, and turning swing off leaves it running.
 */

import type { CharacteristicValue } from 'homebridge';
import { OnOffDataPointFeature } from '../on-off-data-point-feature';
import { DataPaths } from '../../device/data-paths';
import { DaikinFanDirectionHorizontalModes } from '../../types';

abstract class SwingAxisFeature extends OnOffDataPointFeature {
  async handleSet(value: CharacteristicValue): Promise<void> {
    if (!value && !(await this.handleGet())) {
      this.log.debug(`[${this.name}] SET ${this.featureName} skipped — not swinging`);
      return;
    }
    await super.handleSet(value);
  }
}

export class VerticalSwingFeature extends SwingAxisFeature {
  protected readonly spec = {
    name: 'Vertical swing',
    subtype: 'vertical_swing',
    configKey: 'showVerticalSwingSwitch',
    dataPoint: 'fanControl',
    path: (operationMode: string) => DataPaths.fanDirection(operationMode, 'vertical'),
    onValue: DaikinFanDirectionHorizontalModes.SWING,
    offValue: DaikinFanDirectionHorizontalModes.STOP,
    capability: 'hasSwingModeVertical',
  } as const;
}

export class HorizontalSwingFeature extends SwingAxisFeature {
  protected readonly spec = {
    name: 'Horizontal swing',
    subtype: 'horizontal_swing',
    configKey: 'showHorizontalSwingSwitch',
    dataPoint: 'fanControl',
    path: (operationMode: string) => DataPaths.fanDirection(operationMode, 'horizontal'),
    onValue: DaikinFanDirectionHorizontalModes.SWING,
    offValue: DaikinFanDirectionHorizontalModes.STOP,
    capability: 'hasSwingModeHorizontal',
  } as const;
}
