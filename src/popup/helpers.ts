// AI-assisted: see AI-ATTRIBUTION.md
import { VaultDecryptionError, VaultValidationError, type VaultItemV1 } from "../crypto/index";
import {
  MAX_AUTO_LOCK_MINUTES,
  MAX_MASTER_PASSWORD_LENGTH,
  MIN_AUTO_LOCK_MINUTES,
  MIN_MASTER_PASSWORD_LENGTH,
} from "../shared/constants";
import {
  type NewVaultItemInput,
  type UpdateVaultItemInput,
  VaultAlreadyExistsError,
  VaultCorruptedError,
  VaultItemNotFoundError,
  VaultLockedError,
  VaultNotFoundError,
  VaultPasswordPolicyError,
  VaultStorageError,
} from "../vault/index";

export const MASKED_SECRET_DISPLAY = "••••••••••••••••";

export interface ValidationSuccess<T> {
  ok: true;
  value: T;
}

export interface ValidationFailure {
  ok: false;
  error: string;
}

export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;

export interface ItemFormValues {
  title: string;
  secret: string;
  notes: string;
  sourceUrl: string;
}

/**
 * Validates a new master password and confirmation against policy rules.
 */
export function validateNewMasterPasswordInput(
  password: string,
  confirmPassword: string,
): ValidationResult<string> {
  if (password.trim().length === 0) {
    return { ok: false, error: "Master password cannot be blank or whitespace only." };
  }
  if (password.length < MIN_MASTER_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `Master password must be at least ${String(MIN_MASTER_PASSWORD_LENGTH)} characters.`,
    };
  }
  if (password.length > MAX_MASTER_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `Master password must be at most ${String(MAX_MASTER_PASSWORD_LENGTH)} characters.`,
    };
  }
  if (password !== confirmPassword) {
    return { ok: false, error: "Master passwords do not match." };
  }
  return { ok: true, value: password };
}

/**
 * Validates Add Item form inputs without trimming the secret itself.
 */
export function validateNewItemForm(values: ItemFormValues): ValidationResult<NewVaultItemInput> {
  const title = values.title.trim();
  if (title.length === 0) {
    return { ok: false, error: "Title is required." };
  }
  if (values.secret.length === 0) {
    return { ok: false, error: "Secret value is required." };
  }

  const input: NewVaultItemInput = {
    title,
    secret: values.secret,
  };
  const notes = values.notes.trim();
  if (notes.length > 0) {
    input.notes = notes;
  }
  const sourceUrl = values.sourceUrl.trim();
  if (sourceUrl.length > 0) {
    input.sourceUrl = sourceUrl;
  }

  return { ok: true, value: input };
}

/**
 * Validates Edit Item form inputs, using null to clear optional fields when left blank.
 */
export function validateEditItemForm(values: ItemFormValues): ValidationResult<UpdateVaultItemInput> {
  const title = values.title.trim();
  if (title.length === 0) {
    return { ok: false, error: "Title is required." };
  }
  if (values.secret.length === 0) {
    return { ok: false, error: "Secret value is required." };
  }

  const notes = values.notes.trim();
  const sourceUrl = values.sourceUrl.trim();

  return {
    ok: true,
    value: {
      title,
      secret: values.secret,
      notes: notes.length > 0 ? notes : null,
      sourceUrl: sourceUrl.length > 0 ? sourceUrl : null,
    },
  };
}

/**
 * Parses and bounds-checks the auto-lock timeout input (1–60 minutes).
 */
export function parseAutoLockMinutesInput(rawValue: string): ValidationResult<number> {
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      error: `Auto-lock timeout must be a whole number between ${String(MIN_AUTO_LOCK_MINUTES)} and ${String(MAX_AUTO_LOCK_MINUTES)} minutes.`,
    };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_AUTO_LOCK_MINUTES ||
    parsed > MAX_AUTO_LOCK_MINUTES
  ) {
    return {
      ok: false,
      error: `Auto-lock timeout must be between ${String(MIN_AUTO_LOCK_MINUTES)} and ${String(MAX_AUTO_LOCK_MINUTES)} minutes.`,
    };
  }
  return { ok: true, value: parsed };
}

/**
 * Filters vault items by metadata (title, notes, sourceUrl) without ever inspecting secret values,
 * sorted most-recently-updated first.
 */
export function filterVaultItems(
  items: readonly VaultItemV1[],
  query: string,
): VaultItemV1[] {
  const normalized = query.trim().toLowerCase();
  const filtered =
    normalized.length === 0
      ? [...items]
      : items.filter((item) => {
          const titleMatch = item.title.toLowerCase().includes(normalized);
          const notesMatch = (item.notes ?? "").toLowerCase().includes(normalized);
          const urlMatch = (item.sourceUrl ?? "").toLowerCase().includes(normalized);
          return titleMatch || notesMatch || urlMatch;
        });

  return filtered.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

/**
 * Formats vault and crypto errors into safe, actionable UI messages.
 */
export function formatErrorMessage(error: unknown): string {
  if (error instanceof VaultDecryptionError) {
    return "Incorrect master password or tampered vault data.";
  }
  if (error instanceof VaultLockedError) {
    return "Vault is locked. Unlock to continue.";
  }
  if (error instanceof VaultCorruptedError) {
    return error.message;
  }
  if (
    error instanceof VaultValidationError ||
    error instanceof VaultPasswordPolicyError ||
    error instanceof VaultAlreadyExistsError ||
    error instanceof VaultNotFoundError ||
    error instanceof VaultItemNotFoundError ||
    error instanceof VaultStorageError
  ) {
    return error.message;
  }
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return "An unexpected error occurred.";
}
