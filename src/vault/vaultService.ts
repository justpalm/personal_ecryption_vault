// AI-assisted: see AI-ATTRIBUTION.md
import {
  createEmptyVaultData,
  decryptVault,
  decryptVaultWithKey,
  encryptVault,
  encryptVaultWithKey,
  exportSessionKey,
  importSessionKey,
  parseVaultEnvelope,
  validateVaultData,
  type VaultDataV1,
  type VaultEnvelopeV1,
  type VaultItemV1,
} from "../crypto/index";
import {
  MAX_MASTER_PASSWORD_LENGTH,
  MIN_MASTER_PASSWORD_LENGTH,
  MS_PER_MINUTE,
  PENDING_CLIP_TTL_MINUTES,
} from "../shared/constants";
import {
  clearAutoLockAlarm,
  clearPendingClipAlarm,
  scheduleAutoLockAlarm,
  schedulePendingClipAlarm,
} from "./autoLock";
import { ensureTrustedSessionAccess, resolveRuntimeDeps } from "./chromeAdapters";
import {
  clearSessionStorage,
  readPendingClip,
  readSessionRecord,
  readStoredEnvelope,
  readVaultSettings,
  removePendingClip,
  writePendingClip,
  writeSessionRecord,
  writeStoredEnvelope,
  writeVaultSettings,
} from "./storage";
import {
  type CreateVaultOptions,
  type ImportVaultOptions,
  type NewVaultItemInput,
  type PendingClip,
  type PendingClipInput,
  type SessionRecord,
  type UpdateVaultItemInput,
  VaultAlreadyExistsError,
  VaultCorruptedError,
  VaultItemNotFoundError,
  VaultLockedError,
  VaultNotFoundError,
  VaultPasswordPolicyError,
  type VaultRuntimeDeps,
  type VaultStatus,
  VaultStorageError,
} from "./types";

function assertValidNewPassword(password: string): void {
  if (typeof password !== "string") {
    throw new VaultPasswordPolicyError("Master password must be a string.");
  }
  if (password.trim().length === 0) {
    throw new VaultPasswordPolicyError("Master password cannot be blank or whitespace only.");
  }
  if (password.length < MIN_MASTER_PASSWORD_LENGTH) {
    throw new VaultPasswordPolicyError(
      `Master password must be at least ${String(MIN_MASTER_PASSWORD_LENGTH)} characters long.`,
    );
  }
  if (password.length > MAX_MASTER_PASSWORD_LENGTH) {
    throw new VaultPasswordPolicyError(
      `Master password must be at most ${String(MAX_MASTER_PASSWORD_LENGTH)} characters long.`,
    );
  }
}

async function requireStoredEnvelope(deps: VaultRuntimeDeps): Promise<VaultEnvelopeV1> {
  const envelopeResult = await readStoredEnvelope(deps.local);
  if (envelopeResult.status === "missing") {
    throw new VaultNotFoundError("No vault exists yet.");
  }
  if (envelopeResult.status === "corrupted") {
    throw new VaultCorruptedError(`Stored vault is corrupted: ${envelopeResult.error}`);
  }
  return envelopeResult.envelope;
}

async function requireUnlockedContext(deps: VaultRuntimeDeps): Promise<{
  envelope: VaultEnvelopeV1;
  session: SessionRecord;
  key: CryptoKey;
  data: VaultDataV1;
}> {
  const envelope = await requireStoredEnvelope(deps);
  const session = await readSessionRecord(deps.session, deps.now());
  if (session === null) {
    await clearAutoLockAlarm(deps.alarms);
    throw new VaultLockedError("Vault is locked.");
  }

  let key: CryptoKey;
  try {
    key = await importSessionKey(session.key, false);
  } catch (error) {
    await clearSessionStorage(deps.session);
    await clearAutoLockAlarm(deps.alarms);
    await clearPendingClipAlarm(deps.alarms);
    throw new VaultLockedError("Session key is invalid; vault has been locked.", { cause: error });
  }

  const data = await decryptVaultWithKey(envelope, key);
  return { envelope, session, key, data };
}

async function refreshActiveSession(
  deps: VaultRuntimeDeps,
  session: SessionRecord,
): Promise<number> {
  const settings = await readVaultSettings(deps.local);
  const expiresAt = deps.now() + settings.autoLockMinutes * MS_PER_MINUTE;
  await writeSessionRecord(deps.session, {
    key: session.key,
    unlockedAt: session.unlockedAt,
    expiresAt,
  });
  await scheduleAutoLockAlarm(deps.alarms, settings.autoLockMinutes);
  return expiresAt;
}

/**
 * Ensures TRUSTED_CONTEXTS session access and cleans up any expired session or pending clip.
 */
export async function initializeVaultRuntime(runtimeDeps?: VaultRuntimeDeps): Promise<void> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  await deps.withLock(async () => {
    await ensureTrustedSessionAccess(deps.session);
    const nowMs = deps.now();
    const session = await readSessionRecord(deps.session, nowMs);
    if (session === null) {
      await clearAutoLockAlarm(deps.alarms);
    }
    const pendingClip = await readPendingClip(deps.session, nowMs);
    if (pendingClip === null) {
      await clearPendingClipAlarm(deps.alarms);
    }
  });
}

/**
 * Returns the current vault lifecycle status without revealing secrets or keys.
 */
export async function getVaultStatus(runtimeDeps?: VaultRuntimeDeps): Promise<VaultStatus> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const nowMs = deps.now();
    const pendingClip = await readPendingClip(deps.session, nowMs);
    if (pendingClip === null) {
      await clearPendingClipAlarm(deps.alarms);
    }
    const hasPendingClip = pendingClip !== null;

    const envelopeResult = await readStoredEnvelope(deps.local);
    if (envelopeResult.status === "missing") {
      return { state: "uninitialized", hasPendingClip };
    }
    if (envelopeResult.status === "corrupted") {
      return { state: "corrupted", error: envelopeResult.error, hasPendingClip };
    }

    const session = await readSessionRecord(deps.session, nowMs);
    if (session === null) {
      await clearAutoLockAlarm(deps.alarms);
      return { state: "locked", hasPendingClip };
    }

    return {
      state: "unlocked",
      expiresAt: session.expiresAt,
      hasPendingClip,
    };
  });
}

/**
 * Creates a new encrypted empty vault and opens an unlocked session.
 */
export async function createVault(
  masterPassword: string,
  options?: CreateVaultOptions,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<VaultDataV1> {
  assertValidNewPassword(masterPassword);
  const deps = resolveRuntimeDeps(runtimeDeps);

  return deps.withLock(async () => {
    const existing = await readStoredEnvelope(deps.local);
    if (existing.status === "ok") {
      throw new VaultAlreadyExistsError("A vault already exists.");
    }
    if (existing.status === "corrupted" && options?.overwriteCorrupted !== true) {
      throw new VaultAlreadyExistsError(
        "Existing vault data is corrupted; explicit reset is required.",
      );
    }

    const nowMs = deps.now();
    const emptyData = createEmptyVaultData(new Date(nowMs));
    const { envelope, key } = await encryptVault(emptyData, masterPassword);
    const exportedKey = await exportSessionKey(key);
    const settings = await readVaultSettings(deps.local);
    const expiresAt = nowMs + settings.autoLockMinutes * MS_PER_MINUTE;

    await writeStoredEnvelope(deps.local, envelope);
    await clearSessionStorage(deps.session);
    await clearPendingClipAlarm(deps.alarms);
    await writeSessionRecord(deps.session, {
      key: exportedKey,
      unlockedAt: new Date(nowMs).toISOString(),
      expiresAt,
    });
    await scheduleAutoLockAlarm(deps.alarms, settings.autoLockMinutes);

    return emptyData;
  });
}

/**
 * Verifies the master password, decrypts the vault, and stores the session key in RAM-only storage.
 * Preserves any unexpired pending clip so callers can prompt/save it immediately after unlocking.
 */
export async function unlockVault(
  masterPassword: string,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<VaultDataV1> {
  if (typeof masterPassword !== "string" || masterPassword.length === 0) {
    throw new VaultPasswordPolicyError("Master password is required.");
  }

  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const envelope = await requireStoredEnvelope(deps);
    const { data, key } = await decryptVault(envelope, masterPassword);
    const exportedKey = await exportSessionKey(key);

    const nowMs = deps.now();
    const settings = await readVaultSettings(deps.local);
    const expiresAt = nowMs + settings.autoLockMinutes * MS_PER_MINUTE;

    await writeSessionRecord(deps.session, {
      key: exportedKey,
      unlockedAt: new Date(nowMs).toISOString(),
      expiresAt,
    });
    await scheduleAutoLockAlarm(deps.alarms, settings.autoLockMinutes);

    return data;
  });
}

/**
 * Locks the vault immediately, wiping all RAM-only session state and clearing vault alarms.
 */
export async function lockVault(runtimeDeps?: VaultRuntimeDeps): Promise<void> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  await deps.withLock(async () => {
    await clearSessionStorage(deps.session);
    await clearAutoLockAlarm(deps.alarms);
    await clearPendingClipAlarm(deps.alarms);
  });
}

/**
 * Extends the active unlocked session and resets the auto-lock alarm.
 * Returns true if the vault was unlocked and refreshed, or false if locked/expired.
 */
export async function touchAutoLock(runtimeDeps?: VaultRuntimeDeps): Promise<boolean> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const session = await readSessionRecord(deps.session, deps.now());
    if (session === null) {
      await clearAutoLockAlarm(deps.alarms);
      return false;
    }

    await refreshActiveSession(deps, session);
    return true;
  });
}

/**
 * Decrypts and returns the current vault payload while unlocked, refreshing the idle timer.
 */
export async function loadVaultData(runtimeDeps?: VaultRuntimeDeps): Promise<VaultDataV1> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const { session, data } = await requireUnlockedContext(deps);
    await refreshActiveSession(deps, session);
    return data;
  });
}

/**
 * Appends a new item to the unlocked vault, re-encrypts with a fresh IV, and resets auto-lock.
 */
export async function addVaultItem(
  input: NewVaultItemInput,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<{ data: VaultDataV1; item: VaultItemV1 }> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const { envelope, session, key, data } = await requireUnlockedContext(deps);
    const nowIso = new Date(deps.now()).toISOString();

    const newItem: VaultItemV1 = {
      id: deps.randomUuid(),
      title: input.title,
      secret: input.secret,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (input.notes !== undefined) {
      newItem.notes = input.notes;
    }
    if (input.sourceUrl !== undefined) {
      newItem.sourceUrl = input.sourceUrl;
    }

    const updatedData = validateVaultData({
      ...data,
      updatedAt: nowIso,
      items: [...data.items, newItem],
    });

    const updatedEnvelope = await encryptVaultWithKey(updatedData, key, envelope.kdf, {
      previousIv: envelope.cipher.iv,
    });
    await writeStoredEnvelope(deps.local, updatedEnvelope);
    await refreshActiveSession(deps, session);

    return { data: updatedData, item: newItem };
  });
}

/**
 * Updates an existing vault item by id, re-encrypts with a fresh IV, and resets auto-lock.
 */
export async function updateVaultItem(
  id: string,
  patch: UpdateVaultItemInput,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<{ data: VaultDataV1; item: VaultItemV1 }> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const { envelope, session, key, data } = await requireUnlockedContext(deps);
    const itemIndex = data.items.findIndex((existing) => existing.id === id);
    const existing = itemIndex >= 0 ? data.items[itemIndex] : undefined;
    if (existing === undefined) {
      throw new VaultItemNotFoundError(`Vault item "${id}" was not found.`);
    }

    const nowIso = new Date(deps.now()).toISOString();
    const updatedItem: VaultItemV1 = {
      id: existing.id,
      title: patch.title ?? existing.title,
      secret: patch.secret ?? existing.secret,
      createdAt: existing.createdAt,
      updatedAt: nowIso,
    };

    if (patch.notes === undefined) {
      if (existing.notes !== undefined) {
        updatedItem.notes = existing.notes;
      }
    } else if (patch.notes !== null) {
      updatedItem.notes = patch.notes;
    }

    if (patch.sourceUrl === undefined) {
      if (existing.sourceUrl !== undefined) {
        updatedItem.sourceUrl = existing.sourceUrl;
      }
    } else if (patch.sourceUrl !== null) {
      updatedItem.sourceUrl = patch.sourceUrl;
    }

    const updatedItems = data.items.map((entry, idx) => (idx === itemIndex ? updatedItem : entry));
    const updatedData = validateVaultData({
      ...data,
      updatedAt: nowIso,
      items: updatedItems,
    });

    const updatedEnvelope = await encryptVaultWithKey(updatedData, key, envelope.kdf, {
      previousIv: envelope.cipher.iv,
    });
    await writeStoredEnvelope(deps.local, updatedEnvelope);
    await refreshActiveSession(deps, session);

    return { data: updatedData, item: updatedItem };
  });
}

/**
 * Deletes an item by id from the unlocked vault, re-encrypts with a fresh IV, and resets auto-lock.
 */
export async function deleteVaultItem(
  id: string,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<VaultDataV1> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const { envelope, session, key, data } = await requireUnlockedContext(deps);
    const remainingItems = data.items.filter((existing) => existing.id !== id);
    if (remainingItems.length === data.items.length) {
      throw new VaultItemNotFoundError(`Vault item "${id}" was not found.`);
    }

    const nowIso = new Date(deps.now()).toISOString();
    const updatedData = validateVaultData({
      ...data,
      updatedAt: nowIso,
      items: remainingItems,
    });

    const updatedEnvelope = await encryptVaultWithKey(updatedData, key, envelope.kdf, {
      previousIv: envelope.cipher.iv,
    });
    await writeStoredEnvelope(deps.local, updatedEnvelope);
    await refreshActiveSession(deps, session);

    return updatedData;
  });
}

/**
 * Rotates the master password while unlocked: verifies currentPassword, generates a new salt
 * and new IV, re-encrypts the vault, persists to local storage first, and updates the active session key.
 */
export async function changeMasterPassword(
  currentPassword: string,
  newPassword: string,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<void> {
  if (typeof currentPassword !== "string" || currentPassword.length === 0) {
    throw new VaultPasswordPolicyError("Current master password is required.");
  }
  assertValidNewPassword(newPassword);
  if (newPassword === currentPassword) {
    throw new VaultPasswordPolicyError(
      "New master password must be different from the current master password.",
    );
  }

  const deps = resolveRuntimeDeps(runtimeDeps);
  await deps.withLock(async () => {
    const envelope = await requireStoredEnvelope(deps);
    const session = await readSessionRecord(deps.session, deps.now());
    if (session === null) {
      await clearAutoLockAlarm(deps.alarms);
      throw new VaultLockedError("Unlock the vault before changing the master password.");
    }

    const { data } = await decryptVault(envelope, currentPassword);
    const nowMs = deps.now();
    const updatedData = validateVaultData({
      ...data,
      updatedAt: new Date(nowMs).toISOString(),
    });

    const { envelope: rotatedEnvelope, key: newKey } = await encryptVault(
      updatedData,
      newPassword,
      envelope.kdf.iterations,
    );
    const exportedNewKey = await exportSessionKey(newKey);

    await writeStoredEnvelope(deps.local, rotatedEnvelope);

    const settings = await readVaultSettings(deps.local);
    const expiresAt = nowMs + settings.autoLockMinutes * MS_PER_MINUTE;
    await writeSessionRecord(deps.session, {
      key: exportedNewKey,
      unlockedAt: session.unlockedAt,
      expiresAt,
    });
    await scheduleAutoLockAlarm(deps.alarms, settings.autoLockMinutes);
  });
}

/**
 * Returns the configured auto-lock timeout in minutes (defaults to 5).
 */
export async function getAutoLockMinutes(runtimeDeps?: VaultRuntimeDeps): Promise<number> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  const settings = await readVaultSettings(deps.local);
  return settings.autoLockMinutes;
}

/**
 * Updates the configurable auto-lock timeout (1–60 minutes).
 * If currently unlocked, reschedules the active session expiry and alarm immediately.
 */
export async function setAutoLockMinutes(
  minutes: number,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<number> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const saved = await writeVaultSettings(deps.local, { autoLockMinutes: minutes });
    const session = await readSessionRecord(deps.session, deps.now());
    if (session !== null) {
      const expiresAt = deps.now() + saved.autoLockMinutes * MS_PER_MINUTE;
      await writeSessionRecord(deps.session, {
        key: session.key,
        unlockedAt: session.unlockedAt,
        expiresAt,
      });
      await scheduleAutoLockAlarm(deps.alarms, saved.autoLockMinutes);
    }
    return saved.autoLockMinutes;
  });
}

/**
 * Exports the encrypted VaultEnvelopeV1 JSON string directly (never plaintext).
 */
export async function exportEncryptedVault(runtimeDeps?: VaultRuntimeDeps): Promise<string> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const envelope = await requireStoredEnvelope(deps);
    return JSON.stringify(envelope, null, 2);
  });
}

/**
 * Validates and imports an encrypted VaultEnvelopeV1 JSON backup, locking any active session.
 */
export async function importEncryptedVault(
  envelopeJson: string,
  options?: ImportVaultOptions,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<VaultEnvelopeV1> {
  const importedEnvelope = parseVaultEnvelope(envelopeJson);
  const deps = resolveRuntimeDeps(runtimeDeps);

  return deps.withLock(async () => {
    const existing = await readStoredEnvelope(deps.local);
    if (existing.status !== "missing" && options?.overwrite !== true) {
      throw new VaultAlreadyExistsError(
        "A vault already exists; explicit overwrite confirmation is required.",
      );
    }

    await writeStoredEnvelope(deps.local, importedEnvelope);
    await clearSessionStorage(deps.session);
    await clearAutoLockAlarm(deps.alarms);
    await clearPendingClipAlarm(deps.alarms);

    return importedEnvelope;
  });
}

/**
 * Stores a right-click text capture transiently in RAM-only chrome.storage.session with a 5-minute TTL.
 */
export async function savePendingClip(
  input: PendingClipInput,
  runtimeDeps?: VaultRuntimeDeps,
): Promise<PendingClip> {
  if (typeof input.text !== "string" || input.text.length === 0) {
    throw new VaultStorageError("Pending clip text must be a non-empty string.");
  }

  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const nowMs = deps.now();
    const clip: PendingClip = {
      text: input.text,
      capturedAt: new Date(nowMs).toISOString(),
      expiresAt: nowMs + PENDING_CLIP_TTL_MINUTES * MS_PER_MINUTE,
    };
    if (input.title !== undefined) {
      clip.title = input.title;
    }
    if (input.sourceUrl !== undefined) {
      clip.sourceUrl = input.sourceUrl;
    }

    await writePendingClip(deps.session, clip);
    await schedulePendingClipAlarm(deps.alarms, PENDING_CLIP_TTL_MINUTES);
    return clip;
  });
}

/**
 * Reads the transient pending right-click clip if present and unexpired.
 */
export async function getPendingClip(runtimeDeps?: VaultRuntimeDeps): Promise<PendingClip | null> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  return deps.withLock(async () => {
    const clip = await readPendingClip(deps.session, deps.now());
    if (clip === null) {
      await clearPendingClipAlarm(deps.alarms);
    }
    return clip;
  });
}

/**
 * Clears any transient pending right-click clip and cancels its expiration alarm.
 */
export async function clearPendingClip(runtimeDeps?: VaultRuntimeDeps): Promise<void> {
  const deps = resolveRuntimeDeps(runtimeDeps);
  await deps.withLock(async () => {
    await removePendingClip(deps.session);
    await clearPendingClipAlarm(deps.alarms);
  });
}
