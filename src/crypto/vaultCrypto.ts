// AI-assisted: see AI-ATTRIBUTION.md

import {
  base64ToBytes,
  buildVaultAad,
  bytesToBase64,
  bytesToUtf8,
  encodeVaultAad,
  utf8ToBytes,
} from "./encoding.js";
import {
  AES_GCM_TAG_LENGTH_BITS,
  AES_KEY_BYTE_LENGTH,
  AES_KEY_LENGTH_BITS,
  CIPHER_NAME,
  type CipherParamsV1,
  DEFAULT_PBKDF2_ITERATIONS,
  type EncryptOptions,
  type EncryptVaultResult,
  IV_BYTE_LENGTH,
  KDF_NAME,
  type KdfParamsV1,
  MAX_PBKDF2_ITERATIONS,
  MIN_PBKDF2_ITERATIONS,
  SALT_BYTE_LENGTH,
  type UnlockVaultResult,
  VAULT_VERSION,
  VaultCryptoError,
  type VaultDataV1,
  VaultDecryptionError,
  type VaultEnvelopeV1,
  VaultValidationError,
} from "./types.js";
import {
  validateKdfParams,
  validateVaultData,
  validateVaultEnvelope,
} from "./validation.js";

const MAX_IV_COLLISION_RETRIES = 4;

function getWebCrypto(): Crypto {
  const webCrypto = globalThis.crypto;
  if (
    typeof webCrypto.getRandomValues !== "function" ||
    typeof webCrypto.subtle.encrypt !== "function"
  ) {
    throw new VaultCryptoError("Web Crypto API (crypto.subtle) is unavailable.");
  }
  return webCrypto;
}

function assertValidIterationCount(iterations: number): void {
  if (
    !Number.isSafeInteger(iterations) ||
    iterations < MIN_PBKDF2_ITERATIONS ||
    iterations > MAX_PBKDF2_ITERATIONS
  ) {
    throw new VaultValidationError(
      `PBKDF2 iterations must be an integer between ${String(MIN_PBKDF2_ITERATIONS)} and ${String(MAX_PBKDF2_ITERATIONS)}.`,
    );
  }
}

/**
 * Generates a fresh 16-byte cryptographic random salt for PBKDF2.
 */
export function generateSalt(): Uint8Array<ArrayBuffer> {
  const salt = new Uint8Array(SALT_BYTE_LENGTH);
  getWebCrypto().getRandomValues(salt);
  return salt;
}

/**
 * Generates a fresh 12-byte cryptographic random IV for AES-256-GCM.
 * If previousIvBase64 is supplied, guarantees the generated IV differs from it.
 */
export function generateIv(previousIvBase64?: string): Uint8Array<ArrayBuffer> {
  const webCrypto = getWebCrypto();
  for (let attempt = 0; attempt < MAX_IV_COLLISION_RETRIES; attempt++) {
    const iv = new Uint8Array(IV_BYTE_LENGTH);
    webCrypto.getRandomValues(iv);
    if (previousIvBase64 === undefined || bytesToBase64(iv) !== previousIvBase64) {
      return iv;
    }
  }
  throw new VaultCryptoError("Failed to generate a unique 96-bit AES-GCM IV.");
}

/**
 * Creates validated KDF parameters with a fresh 16-byte random salt.
 */
export function createKdfParams(iterations = DEFAULT_PBKDF2_ITERATIONS): KdfParamsV1 {
  assertValidIterationCount(iterations);
  return {
    name: KDF_NAME,
    iterations,
    salt: bytesToBase64(generateSalt()),
  };
}

/**
 * Creates a fresh empty VaultDataV1 payload.
 */
export function createEmptyVaultData(now: Date = new Date()): VaultDataV1 {
  return {
    version: VAULT_VERSION,
    updatedAt: now.toISOString(),
    items: [],
  };
}

/**
 * Derives an AES-256-GCM key from a master password and 16-byte salt using PBKDF2-HMAC-SHA256.
 * Extractable defaults to true so the key can be exported to RAM-only chrome.storage.session.
 */
export async function deriveVaultKey(
  masterPassword: string,
  salt: Uint8Array,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
  extractable = true,
): Promise<CryptoKey> {
  if (typeof masterPassword !== "string") {
    throw new VaultValidationError("Master password must be a string.");
  }
  if (salt.byteLength !== SALT_BYTE_LENGTH) {
    throw new VaultValidationError(
      `Salt must be exactly ${String(SALT_BYTE_LENGTH)} bytes.`,
    );
  }
  assertValidIterationCount(iterations);

  const subtle = getWebCrypto().subtle;
  const passwordBytes = utf8ToBytes(masterPassword);
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);

  const baseKey = await subtle.importKey(
    "raw",
    passwordBytes,
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );

  return subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltCopy,
      iterations,
    },
    baseKey,
    {
      name: "AES-GCM",
      length: AES_KEY_LENGTH_BITS,
    },
    extractable,
    ["encrypt", "decrypt"],
  );
}

/**
 * Exports an AES-256-GCM CryptoKey as a Base64-encoded 32-byte key for RAM-only session storage.
 */
export async function exportSessionKey(key: CryptoKey): Promise<string> {
  if (key.algorithm.name !== "AES-GCM") {
    throw new VaultValidationError("Session key must use the AES-GCM algorithm.");
  }
  if (!key.extractable) {
    throw new VaultCryptoError("Cannot export a non-extractable vault key.");
  }

  const rawBuffer = await getWebCrypto().subtle.exportKey("raw", key);
  const rawBytes = new Uint8Array(rawBuffer);
  if (rawBytes.byteLength !== AES_KEY_BYTE_LENGTH) {
    throw new VaultCryptoError(
      `Exported key has unexpected length: ${String(rawBytes.byteLength)} bytes.`,
    );
  }
  return bytesToBase64(rawBytes);
}

/**
 * Imports a Base64-encoded 32-byte raw AES-256-GCM key from RAM-only session storage.
 */
export async function importSessionKey(
  exportedKey: string,
  extractable = false,
): Promise<CryptoKey> {
  const keyBytes = base64ToBytes(exportedKey, "session key");
  if (keyBytes.byteLength !== AES_KEY_BYTE_LENGTH) {
    throw new VaultValidationError(
      `Session key must decode to exactly ${String(AES_KEY_BYTE_LENGTH)} bytes.`,
    );
  }

  return getWebCrypto().subtle.importKey(
    "raw",
    keyBytes,
    {
      name: "AES-GCM",
      length: AES_KEY_LENGTH_BITS,
    },
    extractable,
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypts validated VaultDataV1 using an already-derived AES-256-GCM CryptoKey
 * and existing KDF metadata, generating a fresh 12-byte random IV and binding
 * canonical { version, kdf, cipher } JSON bytes as AES-GCM AAD.
 */
export async function encryptVaultWithKey(
  data: VaultDataV1,
  key: CryptoKey,
  kdf: KdfParamsV1,
  options?: EncryptOptions,
): Promise<VaultEnvelopeV1> {
  const validatedData = validateVaultData(data);
  const validatedKdf = validateKdfParams(kdf);

  const ivBytes = generateIv(options?.previousIv);
  const cipher: CipherParamsV1 = {
    name: CIPHER_NAME,
    iv: bytesToBase64(ivBytes),
  };

  const aadObject = buildVaultAad(VAULT_VERSION, validatedKdf, cipher);
  const aadBytes = encodeVaultAad(aadObject);
  const plaintextBytes = utf8ToBytes(JSON.stringify(validatedData));

  const ciphertextBuffer = await getWebCrypto().subtle.encrypt(
    {
      name: "AES-GCM",
      iv: ivBytes,
      additionalData: aadBytes,
      tagLength: AES_GCM_TAG_LENGTH_BITS,
    },
    key,
    plaintextBytes,
  );

  return {
    version: VAULT_VERSION,
    kdf: validatedKdf,
    cipher,
    ciphertext: bytesToBase64(new Uint8Array(ciphertextBuffer)),
  };
}

/**
 * Creates a fresh salt, derives a new AES-256-GCM key from masterPassword,
 * and encrypts VaultDataV1 into a VaultEnvelopeV1.
 */
export async function encryptVault(
  data: VaultDataV1,
  masterPassword: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<EncryptVaultResult> {
  const kdf = createKdfParams(iterations);
  const saltBytes = base64ToBytes(kdf.salt, "kdf.salt");
  const key = await deriveVaultKey(masterPassword, saltBytes, kdf.iterations, true);
  const envelope = await encryptVaultWithKey(data, key, kdf);
  return { envelope, key };
}

/**
 * Validates an untrusted VaultEnvelopeV1, verifies AAD + AES-GCM authentication tag
 * using the provided key, and returns validated VaultDataV1.
 */
export async function decryptVaultWithKey(
  envelope: unknown,
  key: CryptoKey,
): Promise<VaultDataV1> {
  const validatedEnvelope = validateVaultEnvelope(envelope);
  const ivBytes = base64ToBytes(validatedEnvelope.cipher.iv, "cipher.iv");
  const ciphertextBytes = base64ToBytes(validatedEnvelope.ciphertext, "ciphertext");
  const aadBytes = encodeVaultAad(
    buildVaultAad(validatedEnvelope.version, validatedEnvelope.kdf, validatedEnvelope.cipher),
  );

  let plaintextBuffer: ArrayBuffer;
  try {
    plaintextBuffer = await getWebCrypto().subtle.decrypt(
      {
        name: "AES-GCM",
        iv: ivBytes,
        additionalData: aadBytes,
        tagLength: AES_GCM_TAG_LENGTH_BITS,
      },
      key,
      ciphertextBytes,
    );
  } catch (error) {
    throw new VaultDecryptionError(
      "Failed to decrypt vault: incorrect master password or corrupted envelope.",
      { cause: error },
    );
  }

  const plaintextJson = bytesToUtf8(new Uint8Array(plaintextBuffer));
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintextJson) as unknown;
  } catch (error) {
    throw new VaultValidationError("Decrypted vault payload is not valid JSON.", {
      cause: error,
    });
  }

  return validateVaultData(parsed);
}

/**
 * Validates an untrusted VaultEnvelopeV1, derives the key from masterPassword and
 * envelope.kdf, decrypts the vault, and returns both VaultDataV1 and the CryptoKey.
 */
export async function decryptVault(
  envelope: unknown,
  masterPassword: string,
): Promise<UnlockVaultResult> {
  const validatedEnvelope = validateVaultEnvelope(envelope);
  const saltBytes = base64ToBytes(validatedEnvelope.kdf.salt, "kdf.salt");
  const key = await deriveVaultKey(
    masterPassword,
    saltBytes,
    validatedEnvelope.kdf.iterations,
    true,
  );
  const data = await decryptVaultWithKey(validatedEnvelope, key);
  return { data, key };
}
