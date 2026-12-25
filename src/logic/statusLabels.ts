import type { CloudStatus, SensorStatus } from '../state/useGameStore';

// Profile's Settings rows show these, and feedback sends them along: one wording for both.

const CLOUD_LABEL: Record<CloudStatus, string> = {
  connecting: 'Connecting…',
  online: 'Connected',
  offline: 'Offline',
  signin_disabled: 'Unavailable',
};

/** "Connected · 2 changes to sync". */
export function syncLabel(cloud: CloudStatus, pending: number): string {
  if (pending <= 0) return CLOUD_LABEL[cloud];
  return `${CLOUD_LABEL[cloud]} · ${pending} ${pending === 1 ? 'change' : 'changes'} to sync`;
}

/** `accessOff`: Health Connect is on the phone, but may not be read. */
export function stepSensorLabel(sensor: SensorStatus, accessOff: boolean): string {
  if (sensor === 'live') return accessOff ? 'Only while open' : 'Connected';
  if (sensor === 'checking') return 'Checking…';
  return sensor === 'denied' || accessOff ? 'Off in phone settings' : 'Not available';
}
