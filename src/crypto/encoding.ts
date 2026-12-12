// AI-assisted: see AI-ATTRIBUTION.md

import {
  type CipherParamsV1,
  type KdfParamsV1,
  type VaultAadV1,
  VAULT_VERSION,
  VaultValidationError,
} from "./types.js";

const BASE64_CHUNK_SIZE = 0x8000;
const CANONICAL_BASE64_REGEX = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Encodes a UTF-8 string into a freshly backed Uint8Array<ArrayBuffer>.
 */
export function utf8ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const encoded = textEncoder.encode(value);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  return copy;
}

/**
 * Decodes UTF-8 bytes strictly, throwing VaultValidationError on malformed UTF-8.
 */
export function bytesToUtf8(bytes: Uint8Array): string {
  try {
    return textDecoder.decode(bytes);
  } catch (error) {
    throw new VaultValidationError("Invalid UTF-8 byte sequence.", { cause: error });
  }
}

/**
 * Encodes bytes as standard Base64 without risking call-stack overflow on large buffers.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) {
    return "";
  }

  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += BASE64_CHUNK_SIZE) {
    const slice = bytes.subarray(offset, offset + BASE64_CHUNK_SIZE);
    chunks.push(String.fromCharCode(...slice));
  }
  return btoa(chunks.join(""));
}

/**
 * Decodes a strict canonical Base64 string into a Uint8Array<ArrayBuffer>.
 */
export function base64ToBytes(encoded: string, fieldName = "base64 value"): Uint8Array<ArrayBuffer> {
  if (typeof encoded !== "string" || !CANONICAL_BASE64_REGEX.test(encoded)) {
    throw new VaultValidationError(`Invalid Base64 encoding for ${fieldName}.`);
  }

  let binary: string;
  try {
    binary = atob(encoded);
  } catch (error) {
    throw new VaultValidationError(`Failed to decode Base64 for ${fieldName}.`, { cause: error });
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  // Reject non-canonical trailing padding bits (Base64 malleability).
  if (bytesToBase64(bytes) !== encoded) {
    throw new VaultValidationError(`Non-canonical Base64 padding for ${fieldName}.`);
  }

  return bytes;
}

/**
 * Constructs the canonical AAD object with deterministic property ordering.
 */
export function buildVaultAad(
  version: typeof VAULT_VERSION,
  kdf: KdfParamsV1,
  cipher: CipherParamsV1,
): VaultAadV1 {
  return {
    version,
    kdf: {
      name: kdf.name,
      iterations: kdf.iterations,
      salt: kdf.salt,
    },
    cipher: {
      name: cipher.name,
      iv: cipher.iv,
    },
  };
}

/**
 * Serializes { version, kdf, cipher } to canonical UTF-8 JSON bytes for AES-GCM AAD.
 */
export function encodeVaultAad(aad: VaultAadV1): Uint8Array<ArrayBuffer> {
  const canonical = buildVaultAad(aad.version, aad.kdf, aad.cipher);
  return utf8ToBytes(JSON.stringify(canonical));
}
