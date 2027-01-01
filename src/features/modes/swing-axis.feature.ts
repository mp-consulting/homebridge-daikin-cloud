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

import { OnOffDataPointFeature } from '../on-off-data-point-feature';
import { DataPaths } from '../../device/data-paths';
import { DaikinFanDirectionHorizontalModes, DaikinFanDirectionVerticalModes } from '../../types';

export class VerticalSwingFeature extends OnOffDataPointFeature {
  protected readonly spec = {
    name: 'Vertical swing',
    subtype: 'vertical_swing',
    configKey: 'showVerticalSwingSwitch',
    dataPoint: 'fanControl',
    path: (operationMode: string) => DataPaths.fanDirection(operationMode, 'vertical'),
    onValue: DaikinFanDirectionVerticalModes.SWING,
    offValue: DaikinFanDirectionVerticalModes.STOP,
    capability: 'hasSwingModeVertical',
    skipWhenUnchanged: true,
  } as const;
}

export class HorizontalSwingFeature extends OnOffDataPointFeature {
  protected readonly spec = {
    name: 'Horizontal swing',
    subtype: 'horizontal_swing',
    configKey: 'showHorizontalSwingSwitch',
    dataPoint: 'fanControl',
    path: (operationMode: string) => DataPaths.fanDirection(operationMode, 'horizontal'),
    onValue: DaikinFanDirectionHorizontalModes.SWING,
    offValue: DaikinFanDirectionHorizontalModes.STOP,
    capability: 'hasSwingModeHorizontal',
    skipWhenUnchanged: true,
  } as const;
}
