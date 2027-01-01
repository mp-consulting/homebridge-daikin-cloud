/**
 * Intelligent Eye Mode Feature
 *
 * Enables/disables the unit's Intelligent Eye motion sensor function. The cloud
 * only reports whether the function is on, not whether anyone is detected.
 */

import { OnOffDataPointFeature } from '../on-off-data-point-feature';
import { DaikinIntelligentEyeModes } from '../../types';

export class IntelligentEyeModeFeature extends OnOffDataPointFeature {
  protected readonly spec = {
    name: 'Intelligent Eye',
    subtype: 'intelligent_eye_mode',
    configKey: 'showIntelligentEyeMode',
    dataPoint: 'intelligentEyeMode',
    onValue: DaikinIntelligentEyeModes.ON,
    offValue: DaikinIntelligentEyeModes.OFF,
    capability: 'hasIntelligentEyeMode',
  } as const;
}
