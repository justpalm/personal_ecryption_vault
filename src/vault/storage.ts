// AI-assisted: see AI-ATTRIBUTION.md
import {
  type VaultEnvelopeV1,
  validateVaultEnvelope,
} from "../crypto/index";
import {
  DEFAULT_AUTO_LOCK_MINUTES,
  MAX_AUTO_LOCK_MINUTES,
  MIN_AUTO_LOCK_MINUTES,
  SESSION_PENDING_CLIP_KEY,
  SESSION_VAULT_KEY,
  VAULT_SETTINGS_STORAGE_KEY,
  VAULT_STORAGE_KEY,
} from "../shared/constants";
import { ensureTrustedSessionAccess } from "./chromeAdapters";
import {
  type PendingClip,
  type SessionRecord,
  type SessionStorageAreaLike,
  type StorageAreaLike,
  type VaultSettings,
  VaultStorageError,
} from "./types";

export type StoredEnvelopeReadResult =
  | { status: "missing" }
  | { status: "ok"; envelope: VaultEnvelopeV1 }
  | { status: "corrupted"; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidAutoLockMinutes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= MIN_AUTO_LOCK_MINUTES &&
    value <= MAX_AUTO_LOCK_MINUTES
  );
}

function isValidSessionRecord(value: unknown): value is SessionRecord {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value["key"] === "string" &&
    value["key"].length > 0 &&
    typeof value["unlockedAt"] === "string" &&
    !Number.isNaN(Date.parse(value["unlockedAt"])) &&
    typeof value["expiresAt"] === "number" &&
    Number.isFinite(value["expiresAt"])
  );
}

function isValidPendingClip(value: unknown): value is PendingClip {
  if (!isPlainObject(value)) {
    return false;
  }
  const titleValid = value["title"] === undefined || typeof value["title"] === "string";
  const urlValid = value["sourceUrl"] === undefined || typeof value["sourceUrl"] === "string";
  return (
    typeof value["text"] === "string" &&
    value["text"].length > 0 &&
    titleValid &&
    urlValid &&
    typeof value["capturedAt"] === "string" &&
    !Number.isNaN(Date.parse(value["capturedAt"])) &&
    typeof value["expiresAt"] === "number" &&
    Number.isFinite(value["expiresAt"])
  );
}

/**
 * Validates and normalizes VaultSettings.
 */
export function validateVaultSettings(value: unknown): VaultSettings {
  if (!isPlainObject(value) || !isValidAutoLockMinutes(value["autoLockMinutes"])) {
    throw new VaultStorageError(
      `autoLockMinutes must be an integer between ${String(MIN_AUTO_LOCK_MINUTES)} and ${String(MAX_AUTO_LOCK_MINUTES)}.`,
    );
  }
  return { autoLockMinutes: value["autoLockMinutes"] };
}

/**
 * Reads and validates VaultEnvelopeV1 from chrome.storage.local.
 * Distinguishes missing state from corrupted data so corrupted vaults are never silently overwritten.
 */
export async function readStoredEnvelope(
  local: StorageAreaLike,
): Promise<StoredEnvelopeReadResult> {
  const result = await local.get(VAULT_STORAGE_KEY);
  const raw = result[VAULT_STORAGE_KEY];
  if (raw === undefined) {
    return { status: "missing" };
  }

  try {
    const envelope = validateVaultEnvelope(raw);
    return { status: "ok", envelope };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stored vault envelope is invalid.";
    return { status: "corrupted", error: message };
  }
}

/**
 * Validates and persists VaultEnvelopeV1 to chrome.storage.local.
 */
export async function writeStoredEnvelope(
  local: StorageAreaLike,
  envelope: VaultEnvelopeV1,
): Promise<void> {
  const validated = validateVaultEnvelope(envelope);
  await local.set({ [VAULT_STORAGE_KEY]: validated });
}

/**
 * Reads non-secret vault settings from chrome.storage.local, returning defaults if unset.
 */
export async function readVaultSettings(local: StorageAreaLike): Promise<VaultSettings> {
  const result = await local.get(VAULT_SETTINGS_STORAGE_KEY);
  const raw = result[VAULT_SETTINGS_STORAGE_KEY];
  if (raw === undefined) {
    return { autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES };
  }
  if (isPlainObject(raw) && isValidAutoLockMinutes(raw["autoLockMinutes"])) {
    return { autoLockMinutes: raw["autoLockMinutes"] };
  }
  return { autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES };
}

/**
 * Validates and persists non-secret vault settings to chrome.storage.local.
 */
export async function writeVaultSettings(
  local: StorageAreaLike,
  settings: VaultSettings,
): Promise<VaultSettings> {
  const validated = validateVaultSettings(settings);
  await local.set({ [VAULT_SETTINGS_STORAGE_KEY]: validated });
  return validated;
}

/**
 * Reads the active unlocked session from RAM-only chrome.storage.session.
 * Fails closed by clearing malformed or expired records immediately.
 */
export async function readSessionRecord(
  session: SessionStorageAreaLike,
  nowMs: number,
): Promise<SessionRecord | null> {
  await ensureTrustedSessionAccess(session);
  const result = await session.get(SESSION_VAULT_KEY);
  const raw = result[SESSION_VAULT_KEY];
  if (raw === undefined) {
    return null;
  }

  if (!isValidSessionRecord(raw) || nowMs >= raw.expiresAt) {
    await session.remove(SESSION_VAULT_KEY);
    return null;
  }

  return raw;
}

/**
 * Persists the active session record in RAM-only chrome.storage.session with TRUSTED_CONTEXTS enforced.
 */
export async function writeSessionRecord(
  session: SessionStorageAreaLike,
  record: SessionRecord,
): Promise<void> {
  if (!isValidSessionRecord(record)) {
    throw new VaultStorageError("Cannot store invalid session record.");
  }
  await ensureTrustedSessionAccess(session);
  await session.set({ [SESSION_VAULT_KEY]: record });
}

/**
 * Wipes all RAM-only session state (session key and any pending clip).
 */
export async function clearSessionStorage(session: SessionStorageAreaLike): Promise<void> {
  await ensureTrustedSessionAccess(session);
  await session.clear();
}

/**
 * Reads the transient pending right-click clip from RAM-only chrome.storage.session.
 * Fails closed by clearing malformed or expired records immediately.
 */
export async function readPendingClip(
  session: SessionStorageAreaLike,
  nowMs: number,
): Promise<PendingClip | null> {
  await ensureTrustedSessionAccess(session);
  const result = await session.get(SESSION_PENDING_CLIP_KEY);
  const raw = result[SESSION_PENDING_CLIP_KEY];
  if (raw === undefined) {
    return null;
  }

  if (!isValidPendingClip(raw) || nowMs >= raw.expiresAt) {
    await session.remove(SESSION_PENDING_CLIP_KEY);
    return null;
  }

  return raw;
}

/**
 * Persists a transient pending right-click clip in RAM-only chrome.storage.session.
 */
export async function writePendingClip(
  session: SessionStorageAreaLike,
  clip: PendingClip,
): Promise<void> {
  if (!isValidPendingClip(clip)) {
    throw new VaultStorageError("Cannot store invalid pending clip.");
  }
  await ensureTrustedSessionAccess(session);
  await session.set({ [SESSION_PENDING_CLIP_KEY]: clip });
}

/**
 * Removes only the pending right-click clip from chrome.storage.session.
 */
export async function removePendingClip(session: SessionStorageAreaLike): Promise<void> {
  await ensureTrustedSessionAccess(session);
  await session.remove(SESSION_PENDING_CLIP_KEY);
}
