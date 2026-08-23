import { Room } from 'livekit-client';

/**
 * Media device enumeration and selection.
 *
 * The privacy wrinkle that governs this file: before the user grants permission,
 * `enumerateDevices()` returns entries with EMPTY labels and, in Firefox, empty deviceIds.
 * So a device picker shown on a pre-join screen is useless until permission exists. We
 * therefore enumerate, and re-enumerate after any successful capture, rather than caching
 * one list forever.
 *
 * Stored deviceIds are also not guaranteed stable across browser restarts or origins, so
 * a remembered device may simply be gone. Every lookup falls back to the system default
 * rather than failing.
 */

export type DeviceKind = 'audioinput' | 'audiooutput' | 'videoinput';

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: DeviceKind;
  isDefault: boolean;
}

const FRIENDLY_FALLBACKS: Record<DeviceKind, string> = {
  audioinput: 'Microphone',
  audiooutput: 'Speaker',
  videoinput: 'Camera',
};

export async function listDevices(kind: DeviceKind): Promise<MediaDeviceOption[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === kind)
      .map((device, index) => ({
        deviceId: device.deviceId,
        // Unlabelled entries mean "permission not granted yet" — give them a usable name
        // instead of showing the user a list of blanks.
        label: device.label || `${FRIENDLY_FALLBACKS[kind]} ${index + 1}`,
        kind,
        isDefault: device.deviceId === 'default' || device.deviceId === '',
      }));
  } catch {
    return [];
  }
}

export async function listAllDevices(): Promise<Record<DeviceKind, MediaDeviceOption[]>> {
  const [audioinput, audiooutput, videoinput] = await Promise.all([
    listDevices('audioinput'),
    listDevices('audiooutput'),
    listDevices('videoinput'),
  ]);
  return { audioinput, audiooutput, videoinput };
}

/**
 * Ask for permission purely so that device labels become readable.
 * Immediately stops the tracks — this is not how we capture for real.
 */
export async function primeDevicePermissions(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    return true;
  } catch {
    return false;
  }
}

/** True when the stored deviceId still exists. */
export function deviceExists(devices: MediaDeviceOption[], deviceId: string | null): boolean {
  if (!deviceId) return false;
  return devices.some((device) => device.deviceId === deviceId);
}

/**
 * Switch a live room to a different device.
 * Returns false when the browser refuses (notably output selection in Firefox).
 */
export async function switchDevice(
  room: Room,
  kind: MediaDeviceKind,
  deviceId: string,
): Promise<boolean> {
  try {
    await room.switchActiveDevice(kind, deviceId);
    return true;
  } catch {
    return false;
  }
}
