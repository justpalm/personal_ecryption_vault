// AI-assisted: see AI-ATTRIBUTION.md
import {
  type VaultDataV1,
  VaultDecryptionError,
  type VaultEnvelopeV1,
  type VaultItemV1,
} from "../crypto/index";
import {
  CLIPBOARD_AUTO_CLEAR_SECONDS,
  DEFAULT_AUTO_LOCK_MINUTES,
  SESSION_PENDING_CLIP_KEY,
  SESSION_VAULT_KEY,
  TOUCH_AUTO_LOCK_THROTTLE_MS,
  VAULT_STORAGE_KEY,
} from "../shared/constants";
import {
  addVaultItem,
  changeMasterPassword,
  clearPendingClip,
  type CreateVaultOptions,
  createVault,
  deleteVaultItem,
  exportEncryptedVault,
  getAutoLockMinutes,
  getPendingClip,
  getVaultStatus,
  type ImportVaultOptions,
  importEncryptedVault,
  initializeVaultRuntime,
  loadVaultData,
  lockVault,
  type NewVaultItemInput,
  type PendingClip,
  setAutoLockMinutes,
  touchAutoLock,
  type UpdateVaultItemInput,
  unlockVault,
  updateVaultItem,
  VaultAlreadyExistsError,
  VaultCorruptedError,
  VaultLockedError,
  type VaultStatus,
} from "../vault/index";
import {
  formatErrorMessage,
  type ItemFormValues,
  parseAutoLockMinutesInput,
  validateEditItemForm,
  validateNewItemForm,
  validateNewMasterPasswordInput,
} from "./helpers";

export type PopupScreen =
  | "loading"
  | "create"
  | "corrupted"
  | "locked"
  | "vault"
  | "item-form"
  | "settings";

export interface ItemFormState {
  mode: "add" | "edit";
  editItemId: string | null;
  fromPendingClip: boolean;
  title: string;
  secret: string;
  notes: string;
  sourceUrl: string;
}

export interface ClipboardBannerState {
  remainingSeconds: number;
  statusMessage: string;
}

export interface PopupSettingsState {
  autoLockMinutes: number;
  exportedJson: string | null;
  confirmImportOverwrite: boolean;
}

export interface PopupState {
  screen: PopupScreen;
  busy: boolean;
  error: string | null;
  notice: string | null;
  corruptedDetail: string | null;
  corruptedConfirmReset: boolean;
  corruptedImportOpen: boolean;
  items: readonly VaultItemV1[];
  searchQuery: string;
  revealedItemId: string | null;
  confirmDeleteId: string | null;
  pendingClip: PendingClip | null;
  itemForm: ItemFormState | null;
  clipboardBanner: ClipboardBannerState | null;
  settings: PopupSettingsState;
}

export interface VaultApiLike {
  initializeVaultRuntime: () => Promise<void>;
  getVaultStatus: () => Promise<VaultStatus>;
  createVault: (masterPassword: string, options?: CreateVaultOptions) => Promise<VaultDataV1>;
  unlockVault: (masterPassword: string) => Promise<VaultDataV1>;
  lockVault: () => Promise<void>;
  touchAutoLock: () => Promise<boolean>;
  loadVaultData: () => Promise<VaultDataV1>;
  addVaultItem: (input: NewVaultItemInput) => Promise<{ data: VaultDataV1; item: VaultItemV1 }>;
  updateVaultItem: (
    id: string,
    patch: UpdateVaultItemInput,
  ) => Promise<{ data: VaultDataV1; item: VaultItemV1 }>;
  deleteVaultItem: (id: string) => Promise<VaultDataV1>;
  changeMasterPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  getAutoLockMinutes: () => Promise<number>;
  setAutoLockMinutes: (minutes: number) => Promise<number>;
  exportEncryptedVault: () => Promise<string>;
  importEncryptedVault: (
    envelopeJson: string,
    options?: ImportVaultOptions,
  ) => Promise<VaultEnvelopeV1>;
  getPendingClip: () => Promise<PendingClip | null>;
  clearPendingClip: () => Promise<void>;
}

export interface ClipboardLike {
  writeText: (text: string) => Promise<void>;
}

export interface TimerApiLike {
  setInterval: (cb: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

export interface StorageChangeLike {
  oldValue?: unknown;
  newValue?: unknown;
}

export interface PopupControllerDeps {
  vault: VaultApiLike;
  clipboard: ClipboardLike;
  timers: TimerApiLike;
  now: () => number;
}

export type PopupStateListener = (state: PopupState) => void;

function createDefaultVaultApi(): VaultApiLike {
  return {
    initializeVaultRuntime: () => initializeVaultRuntime(),
    getVaultStatus: () => getVaultStatus(),
    createVault: (masterPassword, options) => createVault(masterPassword, options),
    unlockVault: (masterPassword) => unlockVault(masterPassword),
    lockVault: () => lockVault(),
    touchAutoLock: () => touchAutoLock(),
    loadVaultData: () => loadVaultData(),
    addVaultItem: (input) => addVaultItem(input),
    updateVaultItem: (id, patch) => updateVaultItem(id, patch),
    deleteVaultItem: (id) => deleteVaultItem(id),
    changeMasterPassword: (currentPassword, newPassword) =>
      changeMasterPassword(currentPassword, newPassword),
    getAutoLockMinutes: () => getAutoLockMinutes(),
    setAutoLockMinutes: (minutes) => setAutoLockMinutes(minutes),
    exportEncryptedVault: () => exportEncryptedVault(),
    importEncryptedVault: (envelopeJson, options) => importEncryptedVault(envelopeJson, options),
    getPendingClip: () => getPendingClip(),
    clearPendingClip: () => clearPendingClip(),
  };
}

export function createDefaultPopupDeps(): PopupControllerDeps {
  return {
    vault: createDefaultVaultApi(),
    clipboard: {
      writeText: (text: string) => {
        if (typeof navigator === "undefined" || typeof navigator.clipboard.writeText !== "function") {
          return Promise.reject(new Error("Clipboard API is unavailable."));
        }
        return navigator.clipboard.writeText(text);
      },
    },
    timers: {
      setInterval: (cb, ms) => globalThis.setInterval(cb, ms),
      clearInterval: (id) => {
        globalThis.clearInterval(id as ReturnType<typeof globalThis.setInterval>);
      },
    },
    now: () => Date.now(),
  };
}

function isUnlockedScreen(screen: PopupScreen): boolean {
  return screen === "vault" || screen === "item-form" || screen === "settings";
}

function isPendingClipLike(value: unknown, nowMs: number): value is PendingClip {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record["text"] === "string" &&
    record["text"].length > 0 &&
    typeof record["capturedAt"] === "string" &&
    typeof record["expiresAt"] === "number" &&
    record["expiresAt"] > nowMs
  );
}

/**
 * Pure state/action controller for the Encrypted Secrets Vault popup UI.
 */
export class PopupController {
  private readonly deps: PopupControllerDeps;
  private readonly listeners = new Set<PopupStateListener>();
  private clipboardIntervalId: unknown = null;
  private lastTouchAt = 0;

  private state: PopupState = {
    screen: "loading",
    busy: false,
    error: null,
    notice: null,
    corruptedDetail: null,
    corruptedConfirmReset: false,
    corruptedImportOpen: false,
    items: [],
    searchQuery: "",
    revealedItemId: null,
    confirmDeleteId: null,
    pendingClip: null,
    itemForm: null,
    clipboardBanner: null,
    settings: {
      autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
      exportedJson: null,
      confirmImportOverwrite: false,
    },
  };

  constructor(deps?: Partial<PopupControllerDeps>) {
    const defaults = createDefaultPopupDeps();
    this.deps = {
      vault: deps?.vault ?? defaults.vault,
      clipboard: deps?.clipboard ?? defaults.clipboard,
      timers: deps?.timers ?? defaults.timers,
      now: deps?.now ?? defaults.now,
    };
  }

  getState(): PopupState {
    return this.state;
  }

  subscribe(listener: PopupStateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.stopClipboardTimer();
  }

  private emit(patch: Partial<PopupState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private stopClipboardTimer(): void {
    if (this.clipboardIntervalId !== null) {
      this.deps.timers.clearInterval(this.clipboardIntervalId);
      this.clipboardIntervalId = null;
    }
  }

  private wipeInMemorySecrets(): void {
    this.stopClipboardTimer();
    this.lastTouchAt = 0;
    this.state = {
      ...this.state,
      items: [],
      searchQuery: "",
      revealedItemId: null,
      confirmDeleteId: null,
      pendingClip: null,
      itemForm: null,
      clipboardBanner: null,
      settings: {
        ...this.state.settings,
        exportedJson: null,
        confirmImportOverwrite: false,
      },
    };
  }

  private enterCorruptedScreen(detail: string): void {
    this.wipeInMemorySecrets();
    this.emit({
      screen: "corrupted",
      busy: false,
      corruptedDetail: detail,
      corruptedConfirmReset: false,
      corruptedImportOpen: false,
      error: null,
      notice: null,
    });
  }

  private handleAsyncError(error: unknown): void {
    if (error instanceof VaultLockedError) {
      this.wipeInMemorySecrets();
      this.emit({
        screen: "locked",
        busy: false,
        error: null,
        notice: "Session expired or locked. Enter your master password to unlock.",
      });
      return;
    }
    if (error instanceof VaultCorruptedError) {
      this.enterCorruptedScreen(error.message);
      return;
    }
    this.emit({
      busy: false,
      error: formatErrorMessage(error),
    });
  }

  /**
   * Initializes runtime state, inspects vault status, and loads unlocked secrets if active.
   */
  async initialize(): Promise<void> {
    this.emit({ busy: true, error: null, notice: null });
    try {
      await this.deps.vault.initializeVaultRuntime();
      const [status, autoLockMinutes] = await Promise.all([
        this.deps.vault.getVaultStatus(),
        this.deps.vault.getAutoLockMinutes(),
      ]);
      const nextSettings: PopupSettingsState = {
        ...this.state.settings,
        autoLockMinutes,
      };

      if (status.state === "uninitialized") {
        this.wipeInMemorySecrets();
        this.emit({
          screen: "create",
          busy: false,
          corruptedDetail: null,
          corruptedConfirmReset: false,
          corruptedImportOpen: false,
          settings: nextSettings,
        });
        return;
      }

      if (status.state === "corrupted") {
        this.wipeInMemorySecrets();
        this.emit({
          screen: "corrupted",
          busy: false,
          corruptedDetail: status.error,
          corruptedConfirmReset: false,
          corruptedImportOpen: false,
          settings: nextSettings,
        });
        return;
      }

      if (status.state === "locked") {
        this.wipeInMemorySecrets();
        this.emit({
          screen: "locked",
          busy: false,
          corruptedDetail: null,
          settings: nextSettings,
        });
        return;
      }

      const [data, pendingClip] = await Promise.all([
        this.deps.vault.loadVaultData(),
        this.deps.vault.getPendingClip(),
      ]);
      this.lastTouchAt = this.deps.now();
      this.emit({
        screen: "vault",
        busy: false,
        corruptedDetail: null,
        items: data.items,
        pendingClip,
        settings: nextSettings,
      });
    } catch (error: unknown) {
      if (error instanceof VaultDecryptionError) {
        this.enterCorruptedScreen(error.message);
        return;
      }
      this.handleAsyncError(error);
    }
  }

  /**
   * Synchronizes UI state when chrome.storage changes in the background (e.g., auto-lock alarm).
   */
  handleStorageChanged(changes: Record<string, StorageChangeLike>, areaName: string): void {
    if (areaName === "session") {
      if (SESSION_VAULT_KEY in changes) {
        const vaultChange = changes[SESSION_VAULT_KEY];
        if (vaultChange.newValue === undefined && isUnlockedScreen(this.state.screen)) {
          this.wipeInMemorySecrets();
          this.emit({
            screen: "locked",
            busy: false,
            error: null,
            notice: "Vault locked automatically.",
          });
          return;
        }
      }

      if (SESSION_PENDING_CLIP_KEY in changes && isUnlockedScreen(this.state.screen)) {
        const clipChange = changes[SESSION_PENDING_CLIP_KEY];
        const nextClip = isPendingClipLike(clipChange.newValue, this.deps.now())
          ? clipChange.newValue
          : null;
        this.emit({ pendingClip: nextClip });
      }
      return;
    }

    if (areaName === "local" && VAULT_STORAGE_KEY in changes) {
      const localChange = changes[VAULT_STORAGE_KEY];
      if (localChange.newValue === undefined && isUnlockedScreen(this.state.screen)) {
        this.wipeInMemorySecrets();
        void this.initialize();
      }
    }
  }

  /**
   * Throttles touchAutoLock() calls on user interaction while unlocked.
   */
  onUserActivity(): void {
    if (!isUnlockedScreen(this.state.screen) || this.state.busy) {
      return;
    }
    const nowMs = this.deps.now();
    if (nowMs - this.lastTouchAt < TOUCH_AUTO_LOCK_THROTTLE_MS) {
      return;
    }
    this.lastTouchAt = nowMs;
    void this.deps.vault
      .touchAutoLock()
      .then((stillUnlocked) => {
        if (!stillUnlocked && isUnlockedScreen(this.state.screen)) {
          this.wipeInMemorySecrets();
          this.emit({
            screen: "locked",
            error: null,
            notice: "Session expired. Enter your master password to unlock.",
          });
        }
      })
      .catch((error: unknown) => {
        this.handleAsyncError(error);
      });
  }

  async createNewVault(password: string, confirmPassword: string): Promise<void> {
    const validation = validateNewMasterPasswordInput(password, confirmPassword);
    if (!validation.ok) {
      this.emit({ error: validation.error, notice: null });
      return;
    }

    const overwriteCorrupted = this.state.screen === "corrupted";
    if (overwriteCorrupted && !this.state.corruptedConfirmReset) {
      this.emit({
        error: "Please confirm overwriting the corrupted vault first.",
        notice: null,
      });
      return;
    }

    this.emit({ busy: true, error: null, notice: null });
    try {
      const data = await this.deps.vault.createVault(
        validation.value,
        overwriteCorrupted ? { overwriteCorrupted: true } : undefined,
      );
      const pendingClip = await this.deps.vault.getPendingClip();
      this.lastTouchAt = this.deps.now();
      this.emit({
        screen: "vault",
        busy: false,
        corruptedDetail: null,
        corruptedConfirmReset: false,
        corruptedImportOpen: false,
        items: data.items,
        pendingClip,
        notice: "Vault created and unlocked.",
      });
    } catch (error: unknown) {
      this.handleAsyncError(error);
    }
  }

  requestCorruptedReset(): void {
    this.emit({ corruptedConfirmReset: true, error: null, notice: null });
  }

  cancelCorruptedReset(): void {
    this.emit({ corruptedConfirmReset: false, error: null });
  }

  toggleCorruptedImport(open: boolean): void {
    this.emit({
      corruptedImportOpen: open,
      corruptedConfirmReset: false,
      error: null,
      notice: null,
    });
  }

  async unlock(password: string): Promise<void> {
    if (password.length === 0) {
      this.emit({ error: "Master password is required.", notice: null });
      return;
    }

    this.emit({ busy: true, error: null, notice: null });
    try {
      const data = await this.deps.vault.unlockVault(password);
      const pendingClip = await this.deps.vault.getPendingClip();
      this.lastTouchAt = this.deps.now();
      this.emit({
        screen: "vault",
        busy: false,
        items: data.items,
        pendingClip,
        error: null,
        notice: null,
      });
    } catch (error: unknown) {
      if (error instanceof VaultDecryptionError) {
        this.emit({
          busy: false,
          error: "Incorrect master password.",
          notice: null,
        });
        return;
      }
      this.handleAsyncError(error);
    }
  }

  async lock(): Promise<void> {
    const hadClipboardBanner = this.state.clipboardBanner !== null;
    this.wipeInMemorySecrets();
    this.emit({ busy: true, error: null, notice: null });

    if (hadClipboardBanner) {
      try {
        await this.deps.clipboard.writeText("");
      } catch (error: unknown) {
        // Clipboard clearing may fail if focus is lost; continue locking regardless.
        console.warn("Clipboard clear during lock failed:", formatErrorMessage(error));
      }
    }

    try {
      await this.deps.vault.lockVault();
      this.emit({
        screen: "locked",
        busy: false,
        notice: "Vault locked.",
      });
    } catch (error: unknown) {
      this.handleAsyncError(error);
    }
  }

  setSearchQuery(query: string): void {
    this.emit({ searchQuery: query });
    this.onUserActivity();
  }

  toggleReveal(itemId: string): void {
    const nextRevealed = this.state.revealedItemId === itemId ? null : itemId;
    this.emit({ revealedItemId: nextRevealed, confirmDeleteId: null });
    this.onUserActivity();
  }

  async copySecret(itemId: string): Promise<void> {
    const item = this.state.items.find((entry) => entry.id === itemId);
    if (item === undefined) {
      this.emit({ error: "Secret item not found." });
      return;
    }

    try {
      await this.deps.clipboard.writeText(item.secret);
    } catch (error: unknown) {
      this.emit({ error: `Failed to copy secret: ${formatErrorMessage(error)}` });
      return;
    }

    this.stopClipboardTimer();
    let remaining = CLIPBOARD_AUTO_CLEAR_SECONDS;
    this.emit({
      error: null,
      clipboardBanner: {
        remainingSeconds: remaining,
        statusMessage: `Copied "${item.title}" to OS clipboard (OS clipboard history may retain it).`,
      },
    });

    this.clipboardIntervalId = this.deps.timers.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        void this.clearClipboardNow(true);
        return;
      }
      if (this.state.clipboardBanner !== null) {
        this.emit({
          clipboardBanner: {
            ...this.state.clipboardBanner,
            remainingSeconds: remaining,
          },
        });
      }
    }, 1000);

    this.onUserActivity();
  }

  async clearClipboardNow(fromTimer = false): Promise<void> {
    this.stopClipboardTimer();
    this.emit({ clipboardBanner: null });
    try {
      await this.deps.clipboard.writeText("");
      this.emit({
        notice: fromTimer ? "Clipboard cleared after auto-clear timer." : "Clipboard cleared.",
      });
    } catch (error: unknown) {
      this.emit({
        error: `Could not clear clipboard: ${formatErrorMessage(error)}`,
      });
    }
  }

  openAddForm(): void {
    this.emit({
      screen: "item-form",
      revealedItemId: null,
      confirmDeleteId: null,
      error: null,
      notice: null,
      itemForm: {
        mode: "add",
        editItemId: null,
        fromPendingClip: false,
        title: "",
        secret: "",
        notes: "",
        sourceUrl: "",
      },
    });
    this.onUserActivity();
  }

  openEditForm(itemId: string): void {
    const existing = this.state.items.find((entry) => entry.id === itemId);
    if (existing === undefined) {
      this.emit({ error: "Secret item not found." });
      return;
    }

    this.emit({
      screen: "item-form",
      revealedItemId: null,
      confirmDeleteId: null,
      error: null,
      notice: null,
      itemForm: {
        mode: "edit",
        editItemId: existing.id,
        fromPendingClip: false,
        title: existing.title,
        secret: existing.secret,
        notes: existing.notes ?? "",
        sourceUrl: existing.sourceUrl ?? "",
      },
    });
    this.onUserActivity();
  }

  startSavePendingClip(): void {
    const clip = this.state.pendingClip;
    if (clip === null) {
      return;
    }

    const defaultTitle =
      clip.title !== undefined && clip.title.trim().length > 0
        ? clip.title.trim()
        : "Captured Selection";

    this.emit({
      screen: "item-form",
      revealedItemId: null,
      confirmDeleteId: null,
      error: null,
      notice: null,
      itemForm: {
        mode: "add",
        editItemId: null,
        fromPendingClip: true,
        title: defaultTitle,
        secret: clip.text,
        notes: "",
        sourceUrl: clip.sourceUrl ?? "",
      },
    });
    this.onUserActivity();
  }

  async discardPendingClip(): Promise<void> {
    this.emit({ busy: true, error: null, notice: null });
    try {
      await this.deps.vault.clearPendingClip();
      this.emit({
        busy: false,
        pendingClip: null,
        notice: "Pending clip discarded.",
      });
      this.onUserActivity();
    } catch (error: unknown) {
      this.handleAsyncError(error);
    }
  }

  cancelItemForm(): void {
    this.emit({
      screen: "vault",
      itemForm: null,
      error: null,
      notice: null,
    });
    this.onUserActivity();
  }

  async submitItemForm(values: ItemFormValues): Promise<void> {
    const formState = this.state.itemForm;
    if (formState === null) {
      return;
    }

    if (formState.mode === "add") {
      const validation = validateNewItemForm(values);
      if (!validation.ok) {
        this.emit({ error: validation.error, notice: null });
        return;
      }

      this.emit({ busy: true, error: null, notice: null });
      try {
        const { data } = await this.deps.vault.addVaultItem(validation.value);
        let nextPendingClip = this.state.pendingClip;
        if (formState.fromPendingClip) {
          await this.deps.vault.clearPendingClip();
          nextPendingClip = null;
        }
        this.lastTouchAt = this.deps.now();
        this.emit({
          screen: "vault",
          busy: false,
          items: data.items,
          pendingClip: nextPendingClip,
          itemForm: null,
          notice: "Secret saved.",
        });
      } catch (error: unknown) {
        this.handleAsyncError(error);
      }
      return;
    }

    if (formState.editItemId === null) {
      this.emit({ error: "Missing item identifier for edit." });
      return;
    }

    const validation = validateEditItemForm(values);
    if (!validation.ok) {
      this.emit({ error: validation.error, notice: null });
      return;
    }

    this.emit({ busy: true, error: null, notice: null });
    try {
      const { data } = await this.deps.vault.updateVaultItem(
        formState.editItemId,
        validation.value,
      );
      this.lastTouchAt = this.deps.now();
      this.emit({
        screen: "vault",
        busy: false,
        items: data.items,
        itemForm: null,
        notice: "Secret updated.",
      });
    } catch (error: unknown) {
      this.handleAsyncError(error);
    }
  }

  requestDeleteItem(itemId: string): void {
    this.emit({ confirmDeleteId: itemId, error: null, notice: null });
    this.onUserActivity();
  }

  cancelDeleteItem(): void {
    this.emit({ confirmDeleteId: null });
    this.onUserActivity();
  }

  async confirmDeleteItem(itemId: string): Promise<void> {
    this.emit({ busy: true, error: null, notice: null });
    try {
      const data = await this.deps.vault.deleteVaultItem(itemId);
      this.lastTouchAt = this.deps.now();
      this.emit({
        busy: false,
        items: data.items,
        confirmDeleteId: null,
        revealedItemId: this.state.revealedItemId === itemId ? null : this.state.revealedItemId,
        notice: "Secret deleted.",
      });
    } catch (error: unknown) {
      this.handleAsyncError(error);
    }
  }

  async openSettings(): Promise<void> {
    this.emit({
      screen: "settings",
      revealedItemId: null,
      confirmDeleteId: null,
      error: null,
      notice: null,
      settings: {
        ...this.state.settings,
        exportedJson: null,
        confirmImportOverwrite: false,
      },
    });

    try {
      const autoLockMinutes = await this.deps.vault.getAutoLockMinutes();
      this.emit({
        settings: {
          ...this.state.settings,
          autoLockMinutes,
        },
      });
      this.onUserActivity();
    } catch (error: unknown) {
      this.handleAsyncError(error);
    }
  }

  closeSettings(): void {
    this.emit({
      screen: "vault",
      error: null,
      notice: null,
      settings: {
        ...this.state.settings,
        exportedJson: null,
        confirmImportOverwrite: false,
      },
    });
    this.onUserActivity();
  }

  async saveAutoLockMinutes(rawMinutes: string): Promise<void> {
    const parsed = parseAutoLockMinutesInput(rawMinutes);
    if (!parsed.ok) {
      this.emit({ error: parsed.error, notice: null });
      return;
    }

    this.emit({ busy: true, error: null, notice: null });
    try {
      const saved = await this.deps.vault.setAutoLockMinutes(parsed.value);
      this.lastTouchAt = this.deps.now();
      this.emit({
        busy: false,
        settings: {
          ...this.state.settings,
          autoLockMinutes: saved,
        },
        notice: `Auto-lock timeout set to ${String(saved)} minute${saved === 1 ? "" : "s"}.`,
      });
    } catch (error: unknown) {
      this.handleAsyncError(error);
    }
  }

  async updateMasterPassword(
    currentPassword: string,
    newPassword: string,
    confirmNewPassword: string,
  ): Promise<boolean> {
    if (currentPassword.length === 0) {
      this.emit({ error: "Current master password is required.", notice: null });
      return false;
    }
    const validation = validateNewMasterPasswordInput(newPassword, confirmNewPassword);
    if (!validation.ok) {
      this.emit({ error: validation.error, notice: null });
      return false;
    }
    if (validation.value === currentPassword) {
      this.emit({
        error: "New master password must be different from the current master password.",
        notice: null,
      });
      return false;
    }

    this.emit({ busy: true, error: null, notice: null });
    try {
      await this.deps.vault.changeMasterPassword(currentPassword, validation.value);
      this.lastTouchAt = this.deps.now();
      this.emit({
        busy: false,
        notice: "Master password updated. Your session remains unlocked.",
      });
      return true;
    } catch (error: unknown) {
      if (error instanceof VaultDecryptionError) {
        this.emit({
          busy: false,
          error: "Incorrect current master password.",
          notice: null,
        });
        return false;
      }
      this.handleAsyncError(error);
      return false;
    }
  }

  async exportBackup(): Promise<string | null> {
    this.emit({ busy: true, error: null, notice: null });
    try {
      const json = await this.deps.vault.exportEncryptedVault();
      this.emit({
        busy: false,
        settings: {
          ...this.state.settings,
          exportedJson: json,
        },
        notice: "Encrypted backup ready.",
      });
      this.onUserActivity();
      return json;
    } catch (error: unknown) {
      this.handleAsyncError(error);
      return null;
    }
  }

  async copyExportedBackup(): Promise<void> {
    const json = this.state.settings.exportedJson;
    if (json === null) {
      return;
    }
    try {
      await this.deps.clipboard.writeText(json);
      this.emit({ error: null, notice: "Encrypted backup JSON copied to clipboard." });
      this.onUserActivity();
    } catch (error: unknown) {
      this.emit({ error: `Failed to copy backup: ${formatErrorMessage(error)}` });
    }
  }

  cancelImportOverwrite(): void {
    this.emit({
      settings: {
        ...this.state.settings,
        confirmImportOverwrite: false,
      },
      error: null,
    });
  }

  async importBackup(envelopeJson: string, overwrite = false): Promise<boolean> {
    if (envelopeJson.trim().length === 0) {
      this.emit({ error: "Paste an encrypted VaultEnvelopeV1 JSON backup first.", notice: null });
      return false;
    }

    this.emit({ busy: true, error: null, notice: null });
    try {
      await this.deps.vault.importEncryptedVault(envelopeJson, { overwrite });
      this.wipeInMemorySecrets();
      this.emit({
        screen: "locked",
        busy: false,
        corruptedDetail: null,
        corruptedConfirmReset: false,
        corruptedImportOpen: false,
        notice: "Encrypted backup imported. Enter the backup's master password to unlock.",
      });
      return true;
    } catch (error: unknown) {
      if (error instanceof VaultAlreadyExistsError && !overwrite) {
        this.emit({
          busy: false,
          error: null,
          settings: {
            ...this.state.settings,
            confirmImportOverwrite: true,
          },
        });
        return false;
      }
      this.handleAsyncError(error);
      return false;
    }
  }
}
