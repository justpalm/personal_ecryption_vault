// AI-assisted: see AI-ATTRIBUTION.md
import {
  AUTO_LOCK_ALARM_NAME,
  PENDING_CLIP_ALARM_NAME,
  PENDING_CLIP_TTL_MINUTES,
} from "../shared/constants";
import { resolveRuntimeDeps } from "./chromeAdapters";
import { clearSessionStorage, removePendingClip } from "./storage";
import type { AlarmsLike, VaultRuntimeDeps } from "./types";

/**
 * Schedules or resets the one-shot auto-lock alarm for delayInMinutes.
 */
export async function scheduleAutoLockAlarm(
  alarms: AlarmsLike,
  delayInMinutes: number,
): Promise<void> {
  await alarms.create(AUTO_LOCK_ALARM_NAME, { delayInMinutes });
}

/**
 * Cancels the active auto-lock alarm if present.
 */
export async function clearAutoLockAlarm(alarms: AlarmsLike): Promise<void> {
  await alarms.clear(AUTO_LOCK_ALARM_NAME);
}

/**
 * Schedules or resets the transient pending-clip expiration alarm.
 */
export async function schedulePendingClipAlarm(
  alarms: AlarmsLike,
  delayInMinutes = PENDING_CLIP_TTL_MINUTES,
): Promise<void> {
  await alarms.create(PENDING_CLIP_ALARM_NAME, { delayInMinutes });
}

/**
 * Cancels the pending-clip expiration alarm if present.
 */
export async function clearPendingClipAlarm(alarms: AlarmsLike): Promise<void> {
  await alarms.clear(PENDING_CLIP_ALARM_NAME);
}

/**
 * Handles MV3 chrome.alarms.onAlarm events for vault auto-lock and pending-clip expiration.
 */
export async function handleVaultAlarm(
  alarmName: string,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<void> {
  if (alarmName !== AUTO_LOCK_ALARM_NAME && alarmName !== PENDING_CLIP_ALARM_NAME) {
    return;
  }

  const deps = resolveRuntimeDeps(runtimeDeps);
  await deps.withLock(async () => {
    if (alarmName === AUTO_LOCK_ALARM_NAME) {
      await clearSessionStorage(deps.session);
      await clearAutoLockAlarm(deps.alarms);
      await clearPendingClipAlarm(deps.alarms);
      return;
    }

    await removePendingClip(deps.session);
    await clearPendingClipAlarm(deps.alarms);
  });
}
