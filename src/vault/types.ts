// AI-assisted: see AI-ATTRIBUTION.md

export interface VaultSettings {
  autoLockMinutes: number;
}

export interface SessionRecord {
  key: string;
  unlockedAt: string;
  expiresAt: number;
}

export interface PendingClip {
  text: string;
  title?: string;
  sourceUrl?: string;
  capturedAt: string;
  expiresAt: number;
}

export interface PendingClipInput {
  text: string;
  title?: string;
  sourceUrl?: string;
}

export interface NewVaultItemInput {
  title: string;
  secret: string;
  notes?: string;
  sourceUrl?: string;
}

export interface UpdateVaultItemInput {
  title?: string;
  secret?: string;
  notes?: string | null;
  sourceUrl?: string | null;
}

export type VaultStatus =
  | { state: "uninitialized"; hasPendingClip: boolean }
  | { state: "corrupted"; error: string; hasPendingClip: boolean }
  | { state: "locked"; hasPendingClip: boolean }
  | { state: "unlocked"; expiresAt: number; hasPendingClip: boolean };

export interface CreateVaultOptions {
  overwriteCorrupted?: boolean;
}

export interface ImportVaultOptions {
  overwrite?: boolean;
}

export interface StorageAreaLike {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  clear(): Promise<void>;
}

export interface SessionStorageAreaLike extends StorageAreaLike {
  setAccessLevel?(accessOptions: { accessLevel: "TRUSTED_CONTEXTS" | "TRUSTED_AND_UNTRUSTED_CONTEXTS" }): Promise<void>;
}

export interface AlarmCreateInfoLike {
  delayInMinutes?: number;
  periodInMinutes?: number;
  when?: number;
}

export interface AlarmLike {
  name: string;
  scheduledTime: number;
}

export interface AlarmsLike {
  create(name: string, alarmInfo: AlarmCreateInfoLike): Promise<void>;
  clear(name: string): Promise<boolean>;
  get(name: string): Promise<AlarmLike | undefined>;
}

export type VaultLockRunner = <T>(fn: () => Promise<T>) => Promise<T>;

export interface VaultRuntimeDeps {
  local: StorageAreaLike;
  session: SessionStorageAreaLike;
  alarms: AlarmsLike;
  now: () => number;
  randomUuid: () => string;
  withLock: VaultLockRunner;
}

export class VaultStorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultStorageError";
  }
}

export class VaultNotFoundError extends VaultStorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultNotFoundError";
  }
}

export class VaultAlreadyExistsError extends VaultStorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultAlreadyExistsError";
  }
}

export class VaultCorruptedError extends VaultStorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultCorruptedError";
  }
}

export class VaultLockedError extends VaultStorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultLockedError";
  }
}

export class VaultPasswordPolicyError extends VaultStorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultPasswordPolicyError";
  }
}

export class VaultItemNotFoundError extends VaultStorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultItemNotFoundError";
  }
}
