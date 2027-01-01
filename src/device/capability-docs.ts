/**
 * Device Documentation
 *
 * Utility for generating human-readable capability documentation from device data.
 * Useful for debugging and understanding what features a device supports.
 */

import type { DeviceCapabilities } from '../types';

/**
 * Generate a compact summary of device capabilities.
 */
export function getCapabilitySummary(capabilities: DeviceCapabilities): string {
  const features: string[] = [];

  if (capabilities.hasPowerfulMode) {
    features.push('powerful');
  }
  if (capabilities.hasEconoMode) {
    features.push('econo');
  }
  if (capabilities.hasStreamerMode) {
    features.push('streamer');
  }
  if (capabilities.hasIntelligentEyeMode) {
    features.push('intelligent-eye');
  }
  if (capabilities.hasOutdoorSilentMode) {
    features.push('outdoor-silent');
  }
  if (capabilities.hasIndoorSilentMode) {
    features.push('indoor-silent');
  }
  if (capabilities.hasAutoFanMode) {
    features.push('auto-fan');
  }
  if (capabilities.hasFanControl) {
    features.push('fan-speed');
  }
  if (capabilities.hasSwingModeVertical || capabilities.hasSwingModeHorizontal) {
    features.push('swing');
  }
  if (capabilities.hasComfortAirflow) {
    features.push('comfort-airflow');
  }
  if (capabilities.hasDryOperationMode) {
    features.push('dry-mode');
  }
  if (capabilities.hasFanOnlyOperationMode) {
    features.push('fan-only');
  }
  if (capabilities.hasHolidayMode) {
    features.push('holiday');
  }

  return features.length > 0 ? features.join(', ') : 'basic';
}
