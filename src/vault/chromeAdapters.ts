// AI-assisted: see AI-ATTRIBUTION.md
import {
  type SessionStorageAreaLike,
  VaultStorageError,
  type VaultLockRunner,
  type VaultRuntimeDeps,
} from "./types";

const VAULT_WEB_LOCK_NAME = "encrypted-secrets-vault-storage-lock";

let inProcessQueue: Promise<void> = Promise.resolve();

/**
 * Serializes async operations within a single JS runtime when Web Locks API
 * (navigator.locks) is unavailable (such as Node.js Vitest environments).
 */
export const runWithInProcessLock: VaultLockRunner = async <T>(
  fn: () => Promise<T>,
): Promise<T> => {
  const previous = inProcessQueue;
  let releaseCurrent: (() => void) | undefined;
  inProcessQueue = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });

  await previous;
  try {
    return await fn();
  } finally {
    if (releaseCurrent !== undefined) {
      releaseCurrent();
    }
  }
};

/**
 * Serializes vault storage mutations across extension contexts (popup and service worker)
 * using navigator.locks when available, falling back to an in-process queue in Node tests.
 */
export const runWithVaultLock: VaultLockRunner = async <T>(
  fn: () => Promise<T>,
): Promise<T> => {
  const maybeNavigator = (globalThis as { navigator?: { locks?: LockManager } }).navigator;
  const locks = maybeNavigator?.locks;
  if (typeof locks?.request === "function") {
    return locks.request(VAULT_WEB_LOCK_NAME, () => fn());
  }
  return runWithInProcessLock(fn);
};

/**
 * Enforces RAM-only session storage access for trusted extension contexts only.
 */
export async function ensureTrustedSessionAccess(
  session: SessionStorageAreaLike,
): Promise<void> {
  if (typeof session.setAccessLevel === "function") {
    await session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  }
}

/**
 * Builds the default Chrome MV3 runtime dependency bundle.
 */
export function getDefaultRuntimeDeps(): VaultRuntimeDeps {
  const chromeGlobal = (globalThis as { chrome?: typeof chrome }).chrome;
  const local = chromeGlobal?.storage.local;
  const session = chromeGlobal?.storage.session;
  const alarms = chromeGlobal?.alarms;

  if (local === undefined || session === undefined || alarms === undefined) {
    throw new VaultStorageError(
      "Chrome extension storage/alarms APIs are unavailable in this runtime.",
    );
  }

  return {
    local,
    session,
    alarms,
    now: () => Date.now(),
    randomUuid: () => globalThis.crypto.randomUUID(),
    withLock: runWithVaultLock,
  };
}

/**
 * Resolves optional caller-provided runtime dependencies against defaults.
 */
export function resolveRuntimeDeps(deps?: VaultRuntimeDeps): VaultRuntimeDeps {
  return deps ?? getDefaultRuntimeDeps();
}
