// AI-assisted: see AI-ATTRIBUTION.md

export {
  AES_GCM_TAG_BYTE_LENGTH,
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
  type VaultAadV1,
  VaultCryptoError,
  type VaultDataV1,
  VaultDecryptionError,
  type VaultEnvelopeV1,
  type VaultItemV1,
  VaultValidationError,
} from "./types.js";

export {
  base64ToBytes,
  buildVaultAad,
  bytesToBase64,
  bytesToUtf8,
  encodeVaultAad,
  utf8ToBytes,
} from "./encoding.js";

export {
  parseVaultEnvelope,
  validateCipherParams,
  validateKdfParams,
  validateVaultData,
  validateVaultEnvelope,
  validateVaultItem,
} from "./validation.js";

export {
  createEmptyVaultData,
  createKdfParams,
  decryptVault,
  decryptVaultWithKey,
  deriveVaultKey,
  encryptVault,
  encryptVaultWithKey,
  exportSessionKey,
  generateIv,
  generateSalt,
  importSessionKey,
} from "./vaultCrypto.js";
