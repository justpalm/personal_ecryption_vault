# Specification — Encrypted Secrets Vault (Chrome Extension, MV3)

## 1. Overview
A local-first Chrome Extension (Manifest V3) that stores user secrets (API keys, passwords, sensitive notes, and right-click captured text) encrypted at rest in `chrome.storage.local` using the browser's built-in Web Crypto API (`crypto.subtle`).

## 2. Permissions & Least-Privilege Architecture
`manifest.json` requests only the minimum required permissions:
- `storage`: Persist the encrypted vault in `chrome.storage.local` and transient unlocked session state in `chrome.storage.session` (RAM-only).
- `alarms`: Trigger automatic vault locking after an idle timeout even when the popup is closed and the MV3 service worker suspends.
- `contextMenus`: Register **"Save selection to Vault"** on right-click text selection.

**Explicitly excluded:** No `<all_urls>`, no host permissions, no `tabs` permission, no `cookies`, and no injected content scripts. `chrome.contextMenus.onClicked` supplies `info.selectionText` and basic `tab.title` / `tab.url` only upon explicit user click.

## 3. Cryptographic Specification
All cryptographic operations use native Web Crypto (`crypto.subtle` and `crypto.getRandomValues`):
- **Key Derivation Function (KDF):** `PBKDF2` with `HMAC-SHA-256`, `600,000` iterations, and a fresh `16-byte` (128-bit) random salt per vault creation and master-password change.
- **Cipher (AEAD):** `AES-256-GCM` with a fresh `12-byte` (96-bit) random IV generated for **every** encryption/write operation.
- **Associated Data (AAD):** Canonical UTF-8 JSON bytes of `{ version, kdf, cipher }` (including `salt` and `iv`) are passed as `additionalData` to `AES-GCM` so tampering with version, KDF iteration count, salt, or IV fails authentication.
- **Zero-Plaintext-at-Rest Rule:** Unencrypted vault items and raw master passwords are never written to `chrome.storage.local`, `localStorage`, or `console.log`.

## 4. Data Schemas

### Encrypted Envelope (`VaultEnvelopeV1` in `chrome.storage.local`)
```json
{
  "version": 1,
  "kdf": {
    "name": "PBKDF2-SHA256",
    "iterations": 600000,
    "salt": "<base64 16 bytes>"
  },
  "cipher": {
    "name": "AES-256-GCM",
    "iv": "<base64 12 bytes>"
  },
  "ciphertext": "<base64 AES-GCM ciphertext + 16-byte auth tag>"
}
```

### Decrypted Vault Payload (`VaultDataV1`, in memory only)
```json
{
  "version": 1,
  "updatedAt": "2026-12-11T17:40:00.000Z",
  "items": [
    {
      "id": "<uuid-v4>",
      "title": "Service or Label",
      "secret": "sensitive value",
      "notes": "optional context",
      "sourceUrl": "optional URL if captured via context menu",
      "createdAt": "2026-12-11T17:40:00.000Z",
      "updatedAt": "2026-12-11T17:40:00.000Z"
    }
  ]
}
```

## 5. User Flows

### A. Vault Lifecycle & Popup UI
1. **Create Vault:** User sets a master password (enforced minimum length + confirmation). Extension generates a random salt, derives the AES-256-GCM key, encrypts an empty `VaultDataV1`, and stores `VaultEnvelopeV1` in `chrome.storage.local`.
2. **Unlock Vault:** User enters master password -> derives key -> attempts AES-GCM decrypt. Wrong password or tampered envelope fails cleanly without revealing partial data.
3. **Manage Secrets:** Search/filter items by title, add/edit/delete items, temporarily reveal secret (masked by default), and copy to clipboard (with optional auto-clear timer while popup is open or warning).
4. **Lock & Auto-Lock:** Manual **Lock** button clears `chrome.storage.session` and alarms immediately. Auto-lock alarm (`chrome.alarms`, default 5 minutes of inactivity) clears session state automatically.
5. **Change Master Password:** Requires current password verification, generates a new salt and new IV, derives a new key, and re-encrypts the vault.
6. **Encrypted Backup (Export / Import):** Exports/imports the `VaultEnvelopeV1` JSON directly—no plaintext export by default.

### B. Right-Click Highlight-to-Vault (`contextMenus`)
1. User highlights text on any webpage, right-clicks, and chooses **"Save selection to Vault"**.
2. **If Unlocked:** Background service worker loads the active session key from `chrome.storage.session`, decrypts the vault from `chrome.storage.local`, appends the new item (with `sourceUrl` and page title), re-encrypts with a **new random IV**, saves the updated envelope, resets the auto-lock timer, and briefly shows an `"OK"` icon badge.
3. **If Locked (or No Vault Yet):** Plaintext is **never** written to `chrome.storage.local`. Instead, the selection is held transiently in RAM-only `chrome.storage.session` as a pending clip (with a short expiration, e.g., 5 minutes), and the extension icon displays a `"!"` badge. When the user opens the popup and unlocks, a banner lets them **Save to Vault** or **Discard** the pending clip, immediately clearing it from `chrome.storage.session`.
