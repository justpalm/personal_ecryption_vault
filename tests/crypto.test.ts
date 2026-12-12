// AI-assisted: see AI-ATTRIBUTION.md
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AES_KEY_BYTE_LENGTH,
  CIPHER_NAME,
  DEFAULT_PBKDF2_ITERATIONS,
  IV_BYTE_LENGTH,
  KDF_NAME,
  MIN_PBKDF2_ITERATIONS,
  SALT_BYTE_LENGTH,
  VAULT_VERSION,
  VaultCryptoError,
  type VaultDataV1,
  VaultDecryptionError,
  type VaultEnvelopeV1,
  VaultValidationError,
  base64ToBytes,
  buildVaultAad,
  bytesToBase64,
  createEmptyVaultData,
  decryptVault,
  decryptVaultWithKey,
  deriveVaultKey,
  encodeVaultAad,
  encryptVault,
  encryptVaultWithKey,
  exportSessionKey,
  generateIv,
  generateSalt,
  importSessionKey,
  parseVaultEnvelope,
  validateVaultData,
  validateVaultEnvelope,
} from "../src/crypto/index";

/**
 * Builds a realistic in-memory VaultDataV1 fixture with two secrets
 * (including optional notes, sourceUrl, and Unicode/emoji characters)
 * so tests can verify lossless encryption and decryption.
 */
function makeSampleVault(): VaultDataV1 {
  const now = "2026-12-11T18:30:00.000Z";
  return {
    version: VAULT_VERSION,
    updatedAt: now,
    items: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "GitHub Token",
        secret: "ghp_super_secret_token_value_12345",
        notes: "Personal CLI token",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        title: "Local Dev API — 🔐",
        secret: "sk-test-üñîçødé-🔑",
        sourceUrl: "https://localhost:3000/settings",
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

/**
 * Simulates an attacker modifying stored data on disk by decoding a Base64
 * field (ciphertext, salt, or IV), XOR-flipping one bit, and re-encoding it.
 */
function flipBitInBase64(encoded: string, byteIndex = 0, bitMask = 0x01): string {
  const bytes = base64ToBytes(encoded);
  const targetIndex = Math.min(byteIndex, bytes.byteLength - 1);
  const existing = bytes[targetIndex];
  if (existing === undefined) {
    throw new Error("Empty byte buffer cannot be flipped.");
  }
  bytes[targetIndex] = existing ^ bitMask;
  return bytesToBase64(bytes);
}

// Reset any Vitest spies/mocks (e.g., mocked RNG or console spies) after each test.
afterEach(() => {
  vi.restoreAllMocks();
});

describe("Core Web Crypto module (src/crypto)", () => {
  // 1. Happy path: verify both an empty vault and a populated vault survive
  //    PBKDF2 key derivation + AES-256-GCM encryption + decryption intact,
  //    and that no plaintext secret or password leaks into the stored JSON envelope.
  it("encrypts and decrypts an empty vault and populated vault round-trip", async () => {
    const masterPassword = "correct-horse-battery-staple-!42";
    const emptyVault = createEmptyVaultData(new Date("2026-12-11T18:00:00.000Z"));
    const emptyResult = await encryptVault(emptyVault, masterPassword);

    expect(emptyResult.envelope.version).toBe(VAULT_VERSION);
    expect(emptyResult.envelope.kdf.name).toBe(KDF_NAME);
    expect(emptyResult.envelope.kdf.iterations).toBeGreaterThanOrEqual(MIN_PBKDF2_ITERATIONS);
    expect(base64ToBytes(emptyResult.envelope.kdf.salt).byteLength).toBe(SALT_BYTE_LENGTH);
    expect(emptyResult.envelope.cipher.name).toBe(CIPHER_NAME);
    expect(base64ToBytes(emptyResult.envelope.cipher.iv).byteLength).toBe(IV_BYTE_LENGTH);

    const unlockedEmpty = await decryptVault(emptyResult.envelope, masterPassword);
    expect(unlockedEmpty.data).toEqual(emptyVault);

    const sampleVault = makeSampleVault();
    const populatedResult = await encryptVault(sampleVault, masterPassword);
    const serializedEnvelope = JSON.stringify(populatedResult.envelope);

    // Zero plaintext leakage in envelope JSON
    expect(serializedEnvelope).not.toContain(masterPassword);
    expect(serializedEnvelope).not.toContain("ghp_super_secret_token_value_12345");
    expect(serializedEnvelope).not.toContain("GitHub Token");

    const unlockedPopulated = await decryptVault(populatedResult.envelope, masterPassword);
    expect(unlockedPopulated.data).toEqual(sampleVault);
  });

  // 2. Unlocked session workflow: when the user unlocks the vault, the derived
  //    CryptoKey is exported to a 32-byte Base64 string for RAM-only
  //    chrome.storage.session. Later writes (like saving a secret or right-click
  //    clip) import that key back and re-encrypt with a fresh IV while keeping
  //    the existing KDF salt and iteration count.
  it("supports session key export/import and re-encryption with a fresh IV", async () => {
    const masterPassword = "session-key-test-password-99";
    const initialData = makeSampleVault();
    const { envelope, key } = await encryptVault(initialData, masterPassword);

    const exported = await exportSessionKey(key);
    expect(base64ToBytes(exported).byteLength).toBe(AES_KEY_BYTE_LENGTH);

    const importedKey = await importSessionKey(exported);
    const decryptedWithSession = await decryptVaultWithKey(envelope, importedKey);
    expect(decryptedWithSession).toEqual(initialData);

    const updatedData: VaultDataV1 = {
      ...decryptedWithSession,
      updatedAt: "2026-12-11T19:00:00.000Z",
      items: [
        ...decryptedWithSession.items,
        {
          id: "33333333-3333-4333-8333-333333333333",
          title: "Right-click clip",
          secret: "captured-secret-token",
          sourceUrl: "https://example.internal/docs",
          createdAt: "2026-12-11T19:00:00.000Z",
          updatedAt: "2026-12-11T19:00:00.000Z",
        },
      ],
    };

    const updatedEnvelope = await encryptVaultWithKey(updatedData, importedKey, envelope.kdf, {
      previousIv: envelope.cipher.iv,
    });
    expect(updatedEnvelope.kdf).toEqual(envelope.kdf);
    expect(updatedEnvelope.cipher.iv).not.toBe(envelope.cipher.iv);

    const reUnlocked = await decryptVault(updatedEnvelope, masterPassword);
    expect(reUnlocked.data).toEqual(updatedData);
  });

  // 3. Key export/import guards: a key marked non-extractable must refuse export,
  //    and importSessionKey must reject malformed Base64 or wrong key byte lengths
  //    (AES-256 requires exactly 32 bytes).
  it("rejects non-extractable session key export and malformed session keys", async () => {
    const salt = generateSalt();
    const nonExtractableKey = await deriveVaultKey("password-123", salt, MIN_PBKDF2_ITERATIONS, false);
    await expect(exportSessionKey(nonExtractableKey)).rejects.toThrow(VaultCryptoError);

    const shortKey = bytesToBase64(new Uint8Array(16));
    await expect(importSessionKey(shortKey)).rejects.toThrow(VaultValidationError);
    await expect(importSessionKey("not-valid-base64!")).rejects.toThrow(VaultValidationError);
  });

  // 4. Authentication failure on wrong credentials: guessing a wrong password
  //    (or an empty password) or using a key derived from a different salt must
  //    fail AES-GCM authentication cleanly with VaultDecryptionError.
  it("rejects wrong master password and wrong key cleanly", async () => {
    const vault = makeSampleVault();
    const { envelope } = await encryptVault(vault, "right-master-password");

    await expect(decryptVault(envelope, "wrong-master-password")).rejects.toThrow(
      VaultDecryptionError,
    );
    await expect(decryptVault(envelope, "")).rejects.toThrow(VaultDecryptionError);

    const otherSalt = generateSalt();
    const wrongKey = await deriveVaultKey("right-master-password", otherSalt);
    await expect(decryptVaultWithKey(envelope, wrongKey)).rejects.toThrow(VaultDecryptionError);
  });

  // 5. Integrity of encrypted payload: AES-GCM appends a 16-byte authentication
  //    tag at the end of ciphertext. Flipping a single bit in either the encrypted
  //    body or that trailing auth tag must fail decryption.
  it("rejects tampered ciphertext and tampered GCM authentication tag", async () => {
    const masterPassword = "tamper-test-password";
    const { envelope, key } = await encryptVault(makeSampleVault(), masterPassword);

    // Flip bit in encrypted payload (byte 0)
    const tamperedPayloadEnvelope: VaultEnvelopeV1 = {
      ...envelope,
      ciphertext: flipBitInBase64(envelope.ciphertext, 0, 0x80),
    };
    await expect(decryptVault(tamperedPayloadEnvelope, masterPassword)).rejects.toThrow(
      VaultDecryptionError,
    );
    await expect(decryptVaultWithKey(tamperedPayloadEnvelope, key)).rejects.toThrow(
      VaultDecryptionError,
    );

    // Flip bit in final byte (AES-GCM 16-byte auth tag)
    const ciphertextLength = base64ToBytes(envelope.ciphertext).byteLength;
    const tamperedTagEnvelope: VaultEnvelopeV1 = {
      ...envelope,
      ciphertext: flipBitInBase64(envelope.ciphertext, ciphertextLength - 1, 0x01),
    };
    await expect(decryptVaultWithKey(tamperedTagEnvelope, key)).rejects.toThrow(
      VaultDecryptionError,
    );
  });

  // 6. AAD (Additional Authenticated Data) protection: KDF and cipher metadata
  //    are stored in plaintext so we know how to unlock the vault, so we bind
  //    { version, kdf, cipher } into AES-GCM AAD. Any tampering with iterations,
  //    salt, or IV must be caught—either by schema bounds (< 600k) or by GCM
  //    authentication (even if the attacker never touches the key).
  it("rejects tampered AAD fields (KDF iterations, salt, and IV)", async () => {
    const masterPassword = "aad-binding-password";
    const { envelope, key } = await encryptVault(makeSampleVault(), masterPassword);

    // Downgrade iterations below 600,000 -> rejected by schema validation before KDF
    const downgradedIterationsEnvelope: VaultEnvelopeV1 = {
      ...envelope,
      kdf: { ...envelope.kdf, iterations: 1_000 },
    };
    await expect(decryptVault(downgradedIterationsEnvelope, masterPassword)).rejects.toThrow(
      VaultValidationError,
    );
    await expect(decryptVaultWithKey(downgradedIterationsEnvelope, key)).rejects.toThrow(
      VaultValidationError,
    );

    // Tamper iterations while staying >= 600,000 -> rejected by AAD/KDF authentication
    const alteredIterationsEnvelope: VaultEnvelopeV1 = {
      ...envelope,
      kdf: { ...envelope.kdf, iterations: DEFAULT_PBKDF2_ITERATIONS + 1 },
    };
    await expect(decryptVault(alteredIterationsEnvelope, masterPassword)).rejects.toThrow(
      VaultDecryptionError,
    );
    await expect(decryptVaultWithKey(alteredIterationsEnvelope, key)).rejects.toThrow(
      VaultDecryptionError,
    );

    // Tamper salt -> rejected by AAD authentication even when using cached session key
    const tamperedSaltEnvelope: VaultEnvelopeV1 = {
      ...envelope,
      kdf: { ...envelope.kdf, salt: flipBitInBase64(envelope.kdf.salt, 0, 0x01) },
    };
    await expect(decryptVaultWithKey(tamperedSaltEnvelope, key)).rejects.toThrow(
      VaultDecryptionError,
    );

    // Tamper IV -> rejected by AES-GCM + AAD authentication
    const tamperedIvEnvelope: VaultEnvelopeV1 = {
      ...envelope,
      cipher: { ...envelope.cipher, iv: flipBitInBase64(envelope.cipher.iv, 0, 0x01) },
    };
    await expect(decryptVaultWithKey(tamperedIvEnvelope, key)).rejects.toThrow(
      VaultDecryptionError,
    );
  });

  // 7. Deterministic AAD serialization: if an exported JSON backup is pretty-printed
  //    or has its object keys reordered, buildVaultAad reconstructs { version,
  //    kdf, cipher } in fixed key order so AAD bytes still match and decrypt.
  it("produces canonical AAD bytes regardless of input object key order", async () => {
    const masterPassword = "canonical-aad-password";
    const sampleVault = makeSampleVault();
    const { envelope, key } = await encryptVault(sampleVault, masterPassword);

    const reorderedJson = JSON.stringify({
      ciphertext: envelope.ciphertext,
      cipher: { iv: envelope.cipher.iv, name: envelope.cipher.name },
      kdf: { salt: envelope.kdf.salt, iterations: envelope.kdf.iterations, name: envelope.kdf.name },
      version: envelope.version,
    });

    const parsed = parseVaultEnvelope(reorderedJson);
    const decrypted = await decryptVaultWithKey(parsed, key);
    expect(decrypted).toEqual(sampleVault);

    const aadA = encodeVaultAad(buildVaultAad(envelope.version, envelope.kdf, envelope.cipher));
    const aadB = encodeVaultAad(buildVaultAad(parsed.version, parsed.kdf, parsed.cipher));
    expect(aadA).toEqual(aadB);
  });

  // 8. Nonce / salt uniqueness: AES-GCM security collapses if an IV is ever
  //    reused under the same key. Verify 20 consecutive writes with the same key
  //    all get distinct 12-byte IVs and ciphertexts, and new vaults get fresh salts.
  it("generates unique 12-byte IVs and 16-byte salts across repeated encryptions", async () => {
    const masterPassword = "unique-nonce-password";
    const vault = makeSampleVault();
    const first = await encryptVault(vault, masterPassword);

    const seenIvs = new Set<string>([first.envelope.cipher.iv]);
    const seenCiphertexts = new Set<string>([first.envelope.ciphertext]);
    let previousIv = first.envelope.cipher.iv;

    for (let i = 0; i < 20; i++) {
      const next = await encryptVaultWithKey(vault, first.key, first.envelope.kdf, { previousIv });
      expect(seenIvs.has(next.cipher.iv)).toBe(false);
      expect(seenCiphertexts.has(next.ciphertext)).toBe(false);
      seenIvs.add(next.cipher.iv);
      seenCiphertexts.add(next.ciphertext);
      previousIv = next.cipher.iv;
    }

    const second = await encryptVault(vault, masterPassword);
    expect(second.envelope.kdf.salt).not.toBe(first.envelope.kdf.salt);
    expect(second.envelope.cipher.iv).not.toBe(first.envelope.cipher.iv);
    expect(second.envelope.ciphertext).not.toBe(first.envelope.ciphertext);
  });

  // 9. Defensive RNG check: stub crypto.getRandomValues to return the exact same
  //    bytes every time and confirm generateIv(previousIv) refuses to reuse an IV.
  it("guards against duplicate IVs if CSPRNG repeats the previous IV", () => {
    const fixedByte = 0x42;
    const expectedSameIv = bytesToBase64(new Uint8Array(IV_BYTE_LENGTH).fill(fixedByte));

    vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation(<T extends ArrayBufferView>(array: T): T => {
      const view = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      view.fill(fixedByte);
      return array;
    });

    expect(() => generateIv(expectedSameIv)).toThrow(VaultCryptoError);
  });

  // 10. Strict schema & encoding validation: untrusted JSON (imported backups
  //     or disk storage) must reject bad JSON, wrong versions, extra unknown keys,
  //     wrong salt/IV/ciphertext byte lengths, non-canonical Base64 padding, and
  //     malformed VaultDataV1 records before any crypto operation runs.
  it("rejects invalid envelope and vault data schemas", () => {
    expect(() => parseVaultEnvelope("")).toThrow(VaultValidationError);
    expect(() => parseVaultEnvelope("{not-json")).toThrow(VaultValidationError);
    expect(() => validateVaultEnvelope(null)).toThrow(VaultValidationError);
    expect(() => validateVaultEnvelope([])).toThrow(VaultValidationError);

    const validSalt = bytesToBase64(new Uint8Array(SALT_BYTE_LENGTH));
    const validIv = bytesToBase64(new Uint8Array(IV_BYTE_LENGTH));
    const validCiphertext = bytesToBase64(new Uint8Array(16));

    // Wrong version
    expect(() =>
      validateVaultEnvelope({
        version: 2,
        kdf: { name: KDF_NAME, iterations: DEFAULT_PBKDF2_ITERATIONS, salt: validSalt },
        cipher: { name: CIPHER_NAME, iv: validIv },
        ciphertext: validCiphertext,
      }),
    ).toThrow(VaultValidationError);

    // Extra unexpected field
    expect(() =>
      validateVaultEnvelope({
        version: 1,
        kdf: { name: KDF_NAME, iterations: DEFAULT_PBKDF2_ITERATIONS, salt: validSalt },
        cipher: { name: CIPHER_NAME, iv: validIv },
        ciphertext: validCiphertext,
        extra: true,
      }),
    ).toThrow(VaultValidationError);

    // Wrong salt byte length
    expect(() =>
      validateVaultEnvelope({
        version: 1,
        kdf: {
          name: KDF_NAME,
          iterations: DEFAULT_PBKDF2_ITERATIONS,
          salt: bytesToBase64(new Uint8Array(15)),
        },
        cipher: { name: CIPHER_NAME, iv: validIv },
        ciphertext: validCiphertext,
      }),
    ).toThrow(VaultValidationError);

    // Wrong IV byte length
    expect(() =>
      validateVaultEnvelope({
        version: 1,
        kdf: { name: KDF_NAME, iterations: DEFAULT_PBKDF2_ITERATIONS, salt: validSalt },
        cipher: { name: CIPHER_NAME, iv: bytesToBase64(new Uint8Array(11)) },
        ciphertext: validCiphertext,
      }),
    ).toThrow(VaultValidationError);

    // Ciphertext shorter than 16-byte GCM tag
    expect(() =>
      validateVaultEnvelope({
        version: 1,
        kdf: { name: KDF_NAME, iterations: DEFAULT_PBKDF2_ITERATIONS, salt: validSalt },
        cipher: { name: CIPHER_NAME, iv: validIv },
        ciphertext: bytesToBase64(new Uint8Array(15)),
      }),
    ).toThrow(VaultValidationError);

    // Non-canonical Base64 padding bits ("AB==" encodes 0x00 with non-zero unused low bits)
    expect(() => base64ToBytes("AB==")).toThrow(VaultValidationError);

    // Invalid VaultDataV1
    expect(() =>
      validateVaultData({
        version: 1,
        updatedAt: "not-a-date",
        items: [],
      }),
    ).toThrow(VaultValidationError);

    expect(() =>
      validateVaultData({
        version: 1,
        updatedAt: "2026-12-11T18:30:00.000Z",
        items: [{ id: "", title: "x", secret: "y", createdAt: "2026-12-11T18:30:00.000Z", updatedAt: "2026-12-11T18:30:00.000Z" }],
      }),
    ).toThrow(VaultValidationError);

    expect(() =>
      validateVaultData({
        version: 1,
        updatedAt: "2026-12-11T18:30:00.000Z",
        items: [
          {
            id: "1",
            title: "x",
            secret: "y",
            notes: 123,
            createdAt: "2026-12-11T18:30:00.000Z",
            updatedAt: "2026-12-11T18:30:00.000Z",
          },
        ],
      }),
    ).toThrow(VaultValidationError);
  });

  // 11. KDF policy enforcement: callers cannot accidentally weaken PBKDF2 below
  //     600,000 iterations or pass a salt that isn't exactly 16 bytes.
  it("enforces minimum PBKDF2 iterations and exact salt length on key derivation", async () => {
    const salt = generateSalt();
    await expect(deriveVaultKey("pw", salt, 599_999)).rejects.toThrow(VaultValidationError);
    await expect(deriveVaultKey("pw", new Uint8Array(8), MIN_PBKDF2_ITERATIONS)).rejects.toThrow(
      VaultValidationError,
    );
    await expect(encryptVault(makeSampleVault(), "pw", 100_000)).rejects.toThrow(
      VaultValidationError,
    );
  });

  // 12. Zero-logging guarantee: neither normal crypto operations nor decryption
  //     failures should ever write passwords, keys, or secrets to console.
  it("never logs master passwords or plaintext secrets to console", async () => {
    const logSpy = vi.spyOn(console, "log");
    const infoSpy = vi.spyOn(console, "info");
    const warnSpy = vi.spyOn(console, "warn");
    const errorSpy = vi.spyOn(console, "error");

    const { envelope, key } = await encryptVault(makeSampleVault(), "quiet-master-password");
    await decryptVault(envelope, "quiet-master-password");
    await expect(decryptVault(envelope, "wrong-password")).rejects.toThrow(VaultDecryptionError);
    await decryptVaultWithKey(envelope, key);

    expect(logSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
