// AI-assisted: see AI-ATTRIBUTION.md

export const APP_NAME = "Encrypted Secrets Vault";

export const REQUIRED_PERMISSIONS = [
  "storage",
  "alarms",
  "contextMenus",
] as const;

export const CONTEXT_MENU_ID = "save-selection-to-vault";
export const CONTEXT_MENU_TITLE = "Save selection to Vault";

export const VAULT_STORAGE_KEY = "vaultEnvelope";
export const VAULT_SETTINGS_STORAGE_KEY = "vaultSettings";
export const SESSION_VAULT_KEY = "vaultSession";
export const SESSION_PENDING_CLIP_KEY = "pendingClip";

export const AUTO_LOCK_ALARM_NAME = "vault-auto-lock";
export const PENDING_CLIP_ALARM_NAME = "vault-pending-clip-expiry";

export const DEFAULT_AUTO_LOCK_MINUTES = 5;
export const MIN_AUTO_LOCK_MINUTES = 1;
export const MAX_AUTO_LOCK_MINUTES = 60;
export const PENDING_CLIP_TTL_MINUTES = 5;
export const MS_PER_MINUTE = 60_000;

export const MIN_MASTER_PASSWORD_LENGTH = 12;
export const MAX_MASTER_PASSWORD_LENGTH = 1024;

export const CLIPBOARD_AUTO_CLEAR_SECONDS = 15;
export const TOUCH_AUTO_LOCK_THROTTLE_MS = 15_000;
