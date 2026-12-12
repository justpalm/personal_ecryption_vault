// AI-assisted: see AI-ATTRIBUTION.md

export const VAULT_VERSION = 1 as const;
export const KDF_NAME = "PBKDF2-SHA256" as const;
export const CIPHER_NAME = "AES-256-GCM" as const;

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const MIN_PBKDF2_ITERATIONS = 600_000;
export const MAX_PBKDF2_ITERATIONS = 10_000_000;

export const SALT_BYTE_LENGTH = 16;
export const IV_BYTE_LENGTH = 12;
export const AES_KEY_LENGTH_BITS = 256;
export const AES_KEY_BYTE_LENGTH = 32;
export const AES_GCM_TAG_LENGTH_BITS = 128;
export const AES_GCM_TAG_BYTE_LENGTH = 16;

export interface KdfParamsV1 {
  name: typeof KDF_NAME;
  iterations: number;
  salt: string;
}

export interface CipherParamsV1 {
  name: typeof CIPHER_NAME;
  iv: string;
}

export interface VaultAadV1 {
  version: typeof VAULT_VERSION;
  kdf: KdfParamsV1;
  cipher: CipherParamsV1;
}

export interface VaultEnvelopeV1 {
  version: typeof VAULT_VERSION;
  kdf: KdfParamsV1;
  cipher: CipherParamsV1;
  ciphertext: string;
}

export interface VaultItemV1 {
  id: string;
  title: string;
  secret: string;
  notes?: string;
  sourceUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VaultDataV1 {
  version: typeof VAULT_VERSION;
  updatedAt: string;
  items: VaultItemV1[];
}

export interface EncryptOptions {
  previousIv?: string;
}

export interface EncryptVaultResult {
  envelope: VaultEnvelopeV1;
  key: CryptoKey;
}

export interface UnlockVaultResult {
  data: VaultDataV1;
  key: CryptoKey;
}

export class VaultCryptoError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultCryptoError";
  }
}

export class VaultValidationError extends VaultCryptoError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultValidationError";
  }
}

export class VaultDecryptionError extends VaultCryptoError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "VaultDecryptionError";
  }
}
