// AI-assisted: see AI-ATTRIBUTION.md

import { base64ToBytes } from "./encoding.js";
import {
  AES_GCM_TAG_BYTE_LENGTH,
  CIPHER_NAME,
  type CipherParamsV1,
  IV_BYTE_LENGTH,
  KDF_NAME,
  type KdfParamsV1,
  MAX_PBKDF2_ITERATIONS,
  MIN_PBKDF2_ITERATIONS,
  SALT_BYTE_LENGTH,
  VAULT_VERSION,
  type VaultDataV1,
  type VaultEnvelopeV1,
  type VaultItemV1,
  VaultValidationError,
} from "./types.js";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertExactKeys(
  record: Record<string, unknown>,
  allowedKeys: readonly string[],
  label: string,
): void {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new VaultValidationError(`Unexpected property "${key}" in ${label}.`);
    }
  }
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new VaultValidationError(`${fieldName} must be a non-empty string.`);
  }
  return value;
}

function assertString(value: unknown, fieldName: string): string {
  if (typeof value !== "string") {
    throw new VaultValidationError(`${fieldName} must be a string.`);
  }
  return value;
}

function assertValidTimestamp(value: unknown, fieldName: string): string {
  const str = assertNonEmptyString(value, fieldName);
  if (Number.isNaN(Date.parse(str))) {
    throw new VaultValidationError(`${fieldName} must be a valid ISO timestamp.`);
  }
  return str;
}

/**
 * Validates KdfParamsV1, enforcing PBKDF2-SHA256, >= 600,000 iterations, and a 16-byte salt.
 */
export function validateKdfParams(value: unknown): KdfParamsV1 {
  if (!isPlainObject(value)) {
    throw new VaultValidationError("kdf must be a plain object.");
  }
  assertExactKeys(value, ["name", "iterations", "salt"], "kdf");

  if (value["name"] !== KDF_NAME) {
    throw new VaultValidationError(`Unsupported KDF: expected ${KDF_NAME}.`);
  }

  const iterations = value["iterations"];
  if (
    typeof iterations !== "number" ||
    !Number.isSafeInteger(iterations) ||
    iterations < MIN_PBKDF2_ITERATIONS ||
    iterations > MAX_PBKDF2_ITERATIONS
  ) {
    throw new VaultValidationError(
      `kdf.iterations must be an integer between ${String(MIN_PBKDF2_ITERATIONS)} and ${String(MAX_PBKDF2_ITERATIONS)}.`,
    );
  }

  const salt = assertNonEmptyString(value["salt"], "kdf.salt");
  const saltBytes = base64ToBytes(salt, "kdf.salt");
  if (saltBytes.byteLength !== SALT_BYTE_LENGTH) {
    throw new VaultValidationError(
      `kdf.salt must decode to exactly ${String(SALT_BYTE_LENGTH)} bytes.`,
    );
  }

  return {
    name: KDF_NAME,
    iterations,
    salt,
  };
}

/**
 * Validates CipherParamsV1, enforcing AES-256-GCM and a 12-byte IV.
 */
export function validateCipherParams(value: unknown): CipherParamsV1 {
  if (!isPlainObject(value)) {
    throw new VaultValidationError("cipher must be a plain object.");
  }
  assertExactKeys(value, ["name", "iv"], "cipher");

  if (value["name"] !== CIPHER_NAME) {
    throw new VaultValidationError(`Unsupported cipher: expected ${CIPHER_NAME}.`);
  }

  const iv = assertNonEmptyString(value["iv"], "cipher.iv");
  const ivBytes = base64ToBytes(iv, "cipher.iv");
  if (ivBytes.byteLength !== IV_BYTE_LENGTH) {
    throw new VaultValidationError(
      `cipher.iv must decode to exactly ${String(IV_BYTE_LENGTH)} bytes.`,
    );
  }

  return {
    name: CIPHER_NAME,
    iv,
  };
}

/**
 * Validates an untrusted object against the VaultEnvelopeV1 schema.
 */
export function validateVaultEnvelope(value: unknown): VaultEnvelopeV1 {
  if (!isPlainObject(value)) {
    throw new VaultValidationError("Vault envelope must be a plain object.");
  }
  assertExactKeys(value, ["version", "kdf", "cipher", "ciphertext"], "VaultEnvelopeV1");

  if (value["version"] !== VAULT_VERSION) {
    throw new VaultValidationError(`Unsupported vault version: expected ${String(VAULT_VERSION)}.`);
  }

  const kdf = validateKdfParams(value["kdf"]);
  const cipher = validateCipherParams(value["cipher"]);
  const ciphertext = assertNonEmptyString(value["ciphertext"], "ciphertext");
  const ciphertextBytes = base64ToBytes(ciphertext, "ciphertext");

  if (ciphertextBytes.byteLength < AES_GCM_TAG_BYTE_LENGTH) {
    throw new VaultValidationError(
      `ciphertext must decode to at least ${String(AES_GCM_TAG_BYTE_LENGTH)} bytes.`,
    );
  }

  return {
    version: VAULT_VERSION,
    kdf,
    cipher,
    ciphertext,
  };
}

/**
 * Parses a JSON string and validates it as VaultEnvelopeV1.
 */
export function parseVaultEnvelope(json: string): VaultEnvelopeV1 {
  if (typeof json !== "string" || json.trim().length === 0) {
    throw new VaultValidationError("Vault envelope JSON must be a non-empty string.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch (error) {
    throw new VaultValidationError("Invalid JSON in vault envelope.", { cause: error });
  }

  return validateVaultEnvelope(parsed);
}

/**
 * Validates a single VaultItemV1 record.
 */
export function validateVaultItem(value: unknown): VaultItemV1 {
  if (!isPlainObject(value)) {
    throw new VaultValidationError("Vault item must be a plain object.");
  }
  assertExactKeys(
    value,
    ["id", "title", "secret", "notes", "sourceUrl", "createdAt", "updatedAt"],
    "VaultItemV1",
  );

  const item: VaultItemV1 = {
    id: assertNonEmptyString(value["id"], "item.id"),
    title: assertString(value["title"], "item.title"),
    secret: assertString(value["secret"], "item.secret"),
    createdAt: assertValidTimestamp(value["createdAt"], "item.createdAt"),
    updatedAt: assertValidTimestamp(value["updatedAt"], "item.updatedAt"),
  };

  if (value["notes"] !== undefined) {
    item.notes = assertString(value["notes"], "item.notes");
  }
  if (value["sourceUrl"] !== undefined) {
    item.sourceUrl = assertString(value["sourceUrl"], "item.sourceUrl");
  }

  return item;
}

/**
 * Validates decrypted plaintext JSON against the VaultDataV1 schema.
 */
export function validateVaultData(value: unknown): VaultDataV1 {
  if (!isPlainObject(value)) {
    throw new VaultValidationError("Vault data must be a plain object.");
  }
  assertExactKeys(value, ["version", "updatedAt", "items"], "VaultDataV1");

  if (value["version"] !== VAULT_VERSION) {
    throw new VaultValidationError(
      `Unsupported vault data version: expected ${String(VAULT_VERSION)}.`,
    );
  }

  const updatedAt = assertValidTimestamp(value["updatedAt"], "vaultData.updatedAt");
  const rawItems = value["items"];
  if (!Array.isArray(rawItems)) {
    throw new VaultValidationError("vaultData.items must be an array.");
  }

  const items = rawItems.map((item) => validateVaultItem(item));

  return {
    version: VAULT_VERSION,
    updatedAt,
    items,
  };
}
