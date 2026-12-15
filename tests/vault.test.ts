// AI-assisted: see AI-ATTRIBUTION.md
import { describe, expect, it } from "vitest";
import { VaultDecryptionError, type VaultEnvelopeV1, VaultValidationError } from "../src/crypto/index";
import {
  AUTO_LOCK_ALARM_NAME,
  DEFAULT_AUTO_LOCK_MINUTES,
  MS_PER_MINUTE,
  PENDING_CLIP_ALARM_NAME,
  PENDING_CLIP_TTL_MINUTES,
  SESSION_PENDING_CLIP_KEY,
  SESSION_VAULT_KEY,
  VAULT_STORAGE_KEY,
} from "../src/shared/constants";
import {
  type AlarmCreateInfoLike,
  type AlarmLike,
  type AlarmsLike,
  type SessionStorageAreaLike,
  type StorageAreaLike,
  VaultAlreadyExistsError,
  VaultCorruptedError,
  VaultItemNotFoundError,
  VaultLockedError,
  VaultNotFoundError,
  VaultPasswordPolicyError,
  type VaultRuntimeDeps,
  VaultStorageError,
  addVaultItem,
  changeMasterPassword,
  clearPendingClip,
  createVault,
  deleteVaultItem,
  exportEncryptedVault,
  getAutoLockMinutes,
  getPendingClip,
  getVaultStatus,
  handleVaultAlarm,
  importEncryptedVault,
  initializeVaultRuntime,
  loadVaultData,
  lockVault,
  runWithInProcessLock,
  savePendingClip,
  setAutoLockMinutes,
  touchAutoLock,
  unlockVault,
  updateVaultItem,
} from "../src/vault/index";

const STRONG_PASSWORD_1 = "correct-horse-battery-staple-1";
const STRONG_PASSWORD_2 = "purple-monkey-dishwasher-vault-2";

class MockStorageArea implements StorageAreaLike {
  readonly store = new Map<string, unknown>();
  failNextSetError: Error | null = null;

  async get(keys?: string | string[] | null): Promise<Record<string, unknown>> {
    await Promise.resolve();
    const out: Record<string, unknown> = {};
    if (keys === undefined || keys === null) {
      for (const [k, v] of this.store.entries()) {
        out[k] = structuredClone(v);
      }
      return out;
    }
    const keyList = Array.isArray(keys) ? keys : [keys];
    for (const key of keyList) {
      if (this.store.has(key)) {
        out[key] = structuredClone(this.store.get(key));
      }
    }
    return out;
  }

  async set(items: Record<string, unknown>): Promise<void> {
    await Promise.resolve();
    if (this.failNextSetError !== null) {
      const err = this.failNextSetError;
      this.failNextSetError = null;
      throw err;
    }
    for (const [key, value] of Object.entries(items)) {
      this.store.set(key, structuredClone(value));
    }
  }

  async remove(keys: string | string[]): Promise<void> {
    await Promise.resolve();
    const keyList = Array.isArray(keys) ? keys : [keys];
    for (const key of keyList) {
      this.store.delete(key);
    }
  }

  async clear(): Promise<void> {
    await Promise.resolve();
    this.store.clear();
  }

  dumpJson(): string {
    return JSON.stringify(Object.fromEntries(this.store.entries()));
  }
}

class MockSessionStorageArea extends MockStorageArea implements SessionStorageAreaLike {
  accessLevelCalls: Array<"TRUSTED_CONTEXTS" | "TRUSTED_AND_UNTRUSTED_CONTEXTS"> = [];

  async setAccessLevel(accessOptions: {
    accessLevel: "TRUSTED_CONTEXTS" | "TRUSTED_AND_UNTRUSTED_CONTEXTS";
  }): Promise<void> {
    await Promise.resolve();
    this.accessLevelCalls.push(accessOptions.accessLevel);
  }
}

class MockAlarms implements AlarmsLike {
  readonly alarms = new Map<string, AlarmLike & { delayInMinutes?: number }>();
  private readonly getNow: () => number;

  constructor(getNow: () => number) {
    this.getNow = getNow;
  }

  async create(name: string, alarmInfo: AlarmCreateInfoLike): Promise<void> {
    await Promise.resolve();
    const delay = alarmInfo.delayInMinutes ?? 0;
    const scheduledTime = alarmInfo.when ?? this.getNow() + delay * MS_PER_MINUTE;
    this.alarms.set(name, {
      name,
      scheduledTime,
      delayInMinutes: delay,
    });
  }

  async clear(name: string): Promise<boolean> {
    await Promise.resolve();
    return this.alarms.delete(name);
  }

  async get(name: string): Promise<AlarmLike | undefined> {
    await Promise.resolve();
    const entry = this.alarms.get(name);
    if (entry === undefined) {
      return undefined;
    }
    return { name: entry.name, scheduledTime: entry.scheduledTime };
  }
}

interface TestHarness {
  local: MockStorageArea;
  session: MockSessionStorageArea;
  alarms: MockAlarms;
  deps: VaultRuntimeDeps;
  advanceMs: (deltaMs: number) => void;
  setNowMs: (ms: number) => void;
}

function createHarness(initialNowMs = Date.parse("2026-12-14T12:00:00.000Z")): TestHarness {
  let currentNowMs = initialNowMs;
  let uuidCounter = 0;

  const local = new MockStorageArea();
  const session = new MockSessionStorageArea();
  const alarms = new MockAlarms(() => currentNowMs);

  const deps: VaultRuntimeDeps = {
    local,
    session,
    alarms,
    now: () => currentNowMs,
    randomUuid: () => {
      uuidCounter += 1;
      return `00000000-0000-4000-8000-${String(uuidCounter).padStart(12, "0")}`;
    },
    withLock: runWithInProcessLock,
  };

  return {
    local,
    session,
    alarms,
    deps,
    advanceMs: (deltaMs: number) => {
      currentNowMs += deltaMs;
    },
    setNowMs: (ms: number) => {
      currentNowMs = ms;
    },
  };
}

describe("Vault storage, auto-lock, and password rotation (src/vault)", () => {
  // Fast test timeout note: PBKDF2 at 600,000 iterations takes ~0.15-0.4s per call in Node.
  it("reports uninitialized initially, creates vault with strong password, and enforces TRUSTED_CONTEXTS", async () => {
    const h = createHarness();

    await initializeVaultRuntime(h.deps);
    expect(h.session.accessLevelCalls).toContain("TRUSTED_CONTEXTS");
    expect(await getVaultStatus(h.deps)).toEqual({
      state: "uninitialized",
      hasPendingClip: false,
    });

    await expect(createVault("short-pw", undefined, h.deps)).rejects.toThrow(
      VaultPasswordPolicyError,
    );
    await expect(createVault("            ", undefined, h.deps)).rejects.toThrow(
      VaultPasswordPolicyError,
    );
    await expect(createVault("a".repeat(1025), undefined, h.deps)).rejects.toThrow(
      VaultPasswordPolicyError,
    );

    const created = await createVault(STRONG_PASSWORD_1, undefined, h.deps);
    expect(created.items).toEqual([]);
    expect(h.local.store.has(VAULT_STORAGE_KEY)).toBe(true);
    expect(h.session.store.has(SESSION_VAULT_KEY)).toBe(true);
    expect(h.local.dumpJson()).not.toContain(STRONG_PASSWORD_1);

    const status = await getVaultStatus(h.deps);
    expect(status.state).toBe("unlocked");
    if (status.state === "unlocked") {
      expect(status.expiresAt).toBe(h.deps.now() + DEFAULT_AUTO_LOCK_MINUTES * MS_PER_MINUTE);
    }

    const alarm = await h.alarms.get(AUTO_LOCK_ALARM_NAME);
    expect(alarm).toBeDefined();
    expect(alarm?.scheduledTime).toBe(h.deps.now() + DEFAULT_AUTO_LOCK_MINUTES * MS_PER_MINUTE);

    await expect(createVault(STRONG_PASSWORD_2, undefined, h.deps)).rejects.toThrow(
      VaultAlreadyExistsError,
    );
  });

  it("performs item CRUD with fresh IVs and zero plaintext persisted to chrome.storage.local", async () => {
    const h = createHarness();
    await createVault(STRONG_PASSWORD_1, undefined, h.deps);

    const initialEnvelope = h.local.store.get(VAULT_STORAGE_KEY) as VaultEnvelopeV1;
    h.advanceMs(1000);

    const added = await addVaultItem(
      {
        title: "Stripe Secret Key",
        secret: "sk_live_999999999_super_secret",
        notes: "Production billing key",
        sourceUrl: "https://dashboard.stripe.com/apikeys",
      },
      h.deps,
    );
    expect(added.data.items).toHaveLength(1);
    expect(added.item.title).toBe("Stripe Secret Key");

    const envelopeAfterAdd = h.local.store.get(VAULT_STORAGE_KEY) as VaultEnvelopeV1;
    expect(envelopeAfterAdd.cipher.iv).not.toBe(initialEnvelope.cipher.iv);
    expect(envelopeAfterAdd.kdf.salt).toBe(initialEnvelope.kdf.salt);

    const localDump = h.local.dumpJson();
    expect(localDump).not.toContain(STRONG_PASSWORD_1);
    expect(localDump).not.toContain("Stripe Secret Key");
    expect(localDump).not.toContain("sk_live_999999999_super_secret");
    expect(localDump).not.toContain("Production billing key");
    expect(localDump).not.toContain("https://dashboard.stripe.com/apikeys");

    h.advanceMs(1000);
    const updated = await updateVaultItem(
      added.item.id,
      {
        title: "Stripe Live Key",
        notes: null,
      },
      h.deps,
    );
    expect(updated.item.title).toBe("Stripe Live Key");
    expect(updated.item.secret).toBe("sk_live_999999999_super_secret");
    expect(updated.item.notes).toBeUndefined();
    expect(updated.item.sourceUrl).toBe("https://dashboard.stripe.com/apikeys");

    const loaded = await loadVaultData(h.deps);
    expect(loaded.items).toHaveLength(1);
    expect(loaded.items[0]?.title).toBe("Stripe Live Key");

    await expect(updateVaultItem("missing-id", { title: "x" }, h.deps)).rejects.toThrow(
      VaultItemNotFoundError,
    );

    const afterDelete = await deleteVaultItem(added.item.id, h.deps);
    expect(afterDelete.items).toHaveLength(0);

    await expect(deleteVaultItem(added.item.id, h.deps)).rejects.toThrow(
      VaultItemNotFoundError,
    );
  });

  it("locks cleanly, rejects wrong passwords, and unlocks with valid password", async () => {
    const h = createHarness();
    await createVault(STRONG_PASSWORD_1, undefined, h.deps);
    await addVaultItem({ title: "NPM Token", secret: "npm_secret_value_abc" }, h.deps);
    await savePendingClip({ text: "leftover-clip" }, h.deps);

    await lockVault(h.deps);
    expect(h.session.store.size).toBe(0);
    expect(await h.alarms.get(AUTO_LOCK_ALARM_NAME)).toBeUndefined();
    expect(await h.alarms.get(PENDING_CLIP_ALARM_NAME)).toBeUndefined();
    expect(await getVaultStatus(h.deps)).toEqual({
      state: "locked",
      hasPendingClip: false,
    });

    await expect(loadVaultData(h.deps)).rejects.toThrow(VaultLockedError);
    await expect(addVaultItem({ title: "x", secret: "y" }, h.deps)).rejects.toThrow(
      VaultLockedError,
    );
    expect(await touchAutoLock(h.deps)).toBe(false);

    await expect(unlockVault("wrong-master-password", h.deps)).rejects.toThrow(
      VaultDecryptionError,
    );
    expect(h.session.store.has(SESSION_VAULT_KEY)).toBe(false);

    const unlocked = await unlockVault(STRONG_PASSWORD_1, h.deps);
    expect(unlocked.items).toHaveLength(1);
    expect(unlocked.items[0]?.secret).toBe("npm_secret_value_abc");
    expect((await getVaultStatus(h.deps)).state).toBe("unlocked");
  });

  it("auto-locks on alarm and fails closed if system clock passes expiresAt before alarm fires", async () => {
    const h = createHarness();
    await createVault(STRONG_PASSWORD_1, undefined, h.deps);

    // Touch refreshes expiry and alarm
    h.advanceMs(2 * MS_PER_MINUTE);
    expect(await touchAutoLock(h.deps)).toBe(true);
    const refreshedStatus = await getVaultStatus(h.deps);
    expect(refreshedStatus.state).toBe("unlocked");
    if (refreshedStatus.state === "unlocked") {
      expect(refreshedStatus.expiresAt).toBe(h.deps.now() + 5 * MS_PER_MINUTE);
    }

    // Alarm fires -> wipes session
    await handleVaultAlarm(AUTO_LOCK_ALARM_NAME, h.deps);
    expect(h.session.store.size).toBe(0);
    expect((await getVaultStatus(h.deps)).state).toBe("locked");

    // Re-unlock, then simulate OS sleep past expiresAt WITHOUT alarm callback running
    await unlockVault(STRONG_PASSWORD_1, h.deps);
    h.advanceMs(5 * MS_PER_MINUTE + 1);

    expect((await getVaultStatus(h.deps)).state).toBe("locked");
    expect(h.session.store.has(SESSION_VAULT_KEY)).toBe(false);
    await expect(loadVaultData(h.deps)).rejects.toThrow(VaultLockedError);
    expect(await touchAutoLock(h.deps)).toBe(false);
  });

  it("supports configurable auto-lock timeout and immediately updates active sessions", async () => {
    const h = createHarness();
    expect(await getAutoLockMinutes(h.deps)).toBe(DEFAULT_AUTO_LOCK_MINUTES);

    await expect(setAutoLockMinutes(0, h.deps)).rejects.toThrow(VaultStorageError);
    await expect(setAutoLockMinutes(61, h.deps)).rejects.toThrow(VaultStorageError);
    await expect(setAutoLockMinutes(2.5, h.deps)).rejects.toThrow(VaultStorageError);

    await createVault(STRONG_PASSWORD_1, undefined, h.deps);
    const updatedMinutes = await setAutoLockMinutes(15, h.deps);
    expect(updatedMinutes).toBe(15);
    expect(await getAutoLockMinutes(h.deps)).toBe(15);

    const status = await getVaultStatus(h.deps);
    expect(status.state).toBe("unlocked");
    if (status.state === "unlocked") {
      expect(status.expiresAt).toBe(h.deps.now() + 15 * MS_PER_MINUTE);
    }

    const alarm = await h.alarms.get(AUTO_LOCK_ALARM_NAME);
    expect(alarm?.scheduledTime).toBe(h.deps.now() + 15 * MS_PER_MINUTE);
  });

  it("rotates master password with new salt & IV, stays unlocked, invalidates old password, and handles disk write failure safely", async () => {
    const h = createHarness();
    await createVault(STRONG_PASSWORD_1, undefined, h.deps);
    await addVaultItem(
      { title: "AWS Root Token", secret: "AKIAIOSFODNN7EXAMPLE" },
      h.deps,
    );

    const beforeRotation = h.local.store.get(VAULT_STORAGE_KEY) as VaultEnvelopeV1;
    const beforeSession = h.session.store.get(SESSION_VAULT_KEY);

    // Policy & auth checks
    await expect(
      changeMasterPassword(STRONG_PASSWORD_1, STRONG_PASSWORD_1, h.deps),
    ).rejects.toThrow(VaultPasswordPolicyError);
    await expect(changeMasterPassword(STRONG_PASSWORD_1, "short", h.deps)).rejects.toThrow(
      VaultPasswordPolicyError,
    );
    await expect(
      changeMasterPassword("wrong-current-password", STRONG_PASSWORD_2, h.deps),
    ).rejects.toThrow(VaultDecryptionError);

    // If local write fails, session key must remain untouched (old key still matches old disk envelope)
    h.local.failNextSetError = new Error("Simulated disk write failure");
    await expect(
      changeMasterPassword(STRONG_PASSWORD_1, STRONG_PASSWORD_2, h.deps),
    ).rejects.toThrow("Simulated disk write failure");
    expect(h.session.store.get(SESSION_VAULT_KEY)).toEqual(beforeSession);
    expect((await loadVaultData(h.deps)).items[0]?.secret).toBe("AKIAIOSFODNN7EXAMPLE");

    // Successful rotation
    h.advanceMs(2000);
    await changeMasterPassword(STRONG_PASSWORD_1, STRONG_PASSWORD_2, h.deps);

    const afterRotation = h.local.store.get(VAULT_STORAGE_KEY) as VaultEnvelopeV1;
    expect(afterRotation.kdf.salt).not.toBe(beforeRotation.kdf.salt);
    expect(afterRotation.cipher.iv).not.toBe(beforeRotation.cipher.iv);
    expect(h.local.dumpJson()).not.toContain(STRONG_PASSWORD_2);
    expect(h.local.dumpJson()).not.toContain("AKIAIOSFODNN7EXAMPLE");

    // Vault remains unlocked and usable with the updated session key
    expect((await getVaultStatus(h.deps)).state).toBe("unlocked");
    const itemsWhileStillUnlocked = await loadVaultData(h.deps);
    expect(itemsWhileStillUnlocked.items[0]?.secret).toBe("AKIAIOSFODNN7EXAMPLE");

    // Lock -> old password fails, new password succeeds
    await lockVault(h.deps);
    await expect(unlockVault(STRONG_PASSWORD_1, h.deps)).rejects.toThrow(VaultDecryptionError);
    const unlockedWithNew = await unlockVault(STRONG_PASSWORD_2, h.deps);
    expect(unlockedWithNew.items).toHaveLength(1);
    expect(unlockedWithNew.items[0]?.secret).toBe("AKIAIOSFODNN7EXAMPLE");

    // Rotation while locked is rejected
    await lockVault(h.deps);
    await expect(
      changeMasterPassword(STRONG_PASSWORD_2, STRONG_PASSWORD_1, h.deps),
    ).rejects.toThrow(VaultLockedError);
  });

  it("handles transient pending clips in RAM-only session storage across lock/unlock and expiry", async () => {
    const h = createHarness();
    await createVault(STRONG_PASSWORD_1, undefined, h.deps);
    await lockVault(h.deps);

    const clip = await savePendingClip(
      {
        text: "ghp_captured_from_context_menu",
        title: "GitHub Settings",
        sourceUrl: "https://github.com/settings/tokens",
      },
      h.deps,
    );
    expect(clip.expiresAt).toBe(h.deps.now() + PENDING_CLIP_TTL_MINUTES * MS_PER_MINUTE);
    expect(h.local.dumpJson()).not.toContain("ghp_captured_from_context_menu");
    expect(h.session.store.has(SESSION_PENDING_CLIP_KEY)).toBe(true);
    expect((await getVaultStatus(h.deps)).hasPendingClip).toBe(true);

    // Unlocking preserves pending clip so popup can prompt/save it immediately
    await unlockVault(STRONG_PASSWORD_1, h.deps);
    expect((await getPendingClip(h.deps))?.text).toBe("ghp_captured_from_context_menu");

    // Pending-clip alarm clears only pendingClip without locking active session
    await handleVaultAlarm(PENDING_CLIP_ALARM_NAME, h.deps);
    expect(await getPendingClip(h.deps)).toBeNull();
    expect((await getVaultStatus(h.deps)).state).toBe("unlocked");

    // Expired clip fails closed on read after 5 minutes
    await savePendingClip({ text: "ephemeral-secret" }, h.deps);
    h.advanceMs(PENDING_CLIP_TTL_MINUTES * MS_PER_MINUTE + 1);
    expect(await getPendingClip(h.deps)).toBeNull();
    expect(h.session.store.has(SESSION_PENDING_CLIP_KEY)).toBe(false);

    // Explicit clearPendingClip works
    await savePendingClip({ text: "clear-me" }, h.deps);
    await clearPendingClip(h.deps);
    expect(await getPendingClip(h.deps)).toBeNull();
  });

  it("detects corrupted stored vaults and supports encrypted export/import without leaking plaintext", async () => {
    const h = createHarness();
    await expect(exportEncryptedVault(h.deps)).rejects.toThrow(VaultNotFoundError);

    // Corrupted storage detection
    await h.local.set({ [VAULT_STORAGE_KEY]: { version: 1, bad: true } });
    const corruptedStatus = await getVaultStatus(h.deps);
    expect(corruptedStatus.state).toBe("corrupted");
    await expect(unlockVault(STRONG_PASSWORD_1, h.deps)).rejects.toThrow(VaultCorruptedError);
    await expect(createVault(STRONG_PASSWORD_1, undefined, h.deps)).rejects.toThrow(
      VaultAlreadyExistsError,
    );

    // Explicit overwriteCorrupted resets cleanly
    await createVault(STRONG_PASSWORD_1, { overwriteCorrupted: true }, h.deps);
    await addVaultItem({ title: "Backup Secret", secret: "backup-value-123" }, h.deps);
    const exportedJson = await exportEncryptedVault(h.deps);
    expect(exportedJson).not.toContain("Backup Secret");
    expect(exportedJson).not.toContain("backup-value-123");

    // Import into a second fresh harness
    const h2 = createHarness();
    await createVault(STRONG_PASSWORD_2, undefined, h2.deps);
    await expect(importEncryptedVault(exportedJson, undefined, h2.deps)).rejects.toThrow(
      VaultAlreadyExistsError,
    );
    await expect(importEncryptedVault("{not-valid", { overwrite: true }, h2.deps)).rejects.toThrow(
      VaultValidationError,
    );

    await importEncryptedVault(exportedJson, { overwrite: true }, h2.deps);
    // Import immediately locks active session
    expect((await getVaultStatus(h2.deps)).state).toBe("locked");
    await expect(unlockVault(STRONG_PASSWORD_2, h2.deps)).rejects.toThrow(VaultDecryptionError);
    const unlockedImported = await unlockVault(STRONG_PASSWORD_1, h2.deps);
    expect(unlockedImported.items[0]?.secret).toBe("backup-value-123");
  });
});
