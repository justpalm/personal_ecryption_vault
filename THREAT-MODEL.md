# Threat Model — Encrypted Secrets Vault (Chrome Extension, MV3)

## 1. Assets to Protect
1. **Stored Secrets (`VaultDataV1.items`):** Passwords, API tokens, private notes, and right-click captured selections.
2. **Master Password & Derived Encryption Key:** Credentials that unlock confidentiality and integrity of the vault.
3. **Pending Right-Click Captures:** Sensitive text highlighted while the vault is locked.
4. **Vault Integrity:** Ensuring an attacker cannot silently corrupt, downgrade, or swap encrypted payloads without detection.

## 2. Trust Boundaries
- **Trusted (while uncompromised):** User's local browser process running the extension's own origin (`chrome-extension://<id>/`), Web Crypto implementation (`crypto.subtle`), and `chrome.storage.session` (with `TRUSTED_CONTEXTS` access level).
- **Untrusted:**
  - Disk storage / Chrome profile files (`chrome.storage.local` backing LevelDB files, OS backups, synced/copied profile folders).
  - Arbitrary websites visited by the user.
  - Other tabs or unprivileged contexts.
  - Out-of-scope compromised host OS / root malware (analyzed explicitly under Limitations).

---

## 3. Threats, Defenses, and Residual Risks

| Threat | Attack Vector | Defense Implemented | Residual Risk / Limitation |
| :--- | :--- | :--- | :--- |
| **Plaintext Disk / Profile Theft** | Attacker reads Chrome's `Local Extension Settings` on disk or in a backup, where standard `chrome.storage.local` data is normally unencrypted. | All vault data is encrypted client-side with `AES-256-GCM` before writing to `chrome.storage.local`. | File existence, vault size (approximate secret count/length), and modification timestamps remain visible on disk. |
| **Offline Brute-Force of Master Password** | Attacker copies the encrypted envelope from disk and tries millions of password guesses. | `PBKDF2-HMAC-SHA256` with `600,000` iterations + unique 128-bit random salt per vault slows guessing and prevents precomputed tables. | Weak user-chosen master passwords can still be cracked offline; PBKDF2 is less GPU/ASIC-resistant than Argon2id (documented design tradeoff for zero-dependency Web Crypto). |
| **Ciphertext Tampering / KDF Downgrade** | Attacker flips bits in ciphertext or lowers `iterations` in the stored JSON envelope. | `AES-256-GCM` provides a 128-bit authentication tag; envelope metadata (`version`, `kdf`, `iterations`, `salt`, `iv`) is bound as `additionalData` (AAD), so any modification fails decryption. | Attacker with disk write access can still delete or replace the entire vault with an older snapshot (rollback/denial-of-service). |
| **IV / Nonce Reuse** | Reusing a 96-bit AES-GCM IV under the same key compromises confidentiality and authentication integrity. | Every encryption generates a fresh 96-bit IV via `crypto.getRandomValues` and checks/enforces fresh IV per write. | Relies on browser CSPRNG health (`crypto.getRandomValues`). |
| **Malicious Webpage / XSS Exfiltration** | A visited website tries to read vault secrets or intercept keystrokes via injected scripts. | Extension requests **zero** host permissions and injects **no** content scripts; `contextMenus` only passes user-clicked selection text to the extension background worker. MV3 CSP forbids inline scripts and `eval()`. | If the user manually pastes a secret onto a malicious webpage, the page can read it. |
| **Idle / Unattended Browser Access** | Another person uses the user's unlocked browser session after the user steps away. | Auto-lock timer (`chrome.alarms`) + manual Lock button wipe `chrome.storage.session`; `TRUSTED_CONTEXTS` isolates session storage. | Anyone accessing the computer *before* the auto-lock timeout expires can view unlocked secrets. |
| **Locked-State Right-Click Leakage** | User highlights a secret and clicks "Save selection to Vault" while the vault is locked. | Plaintext is **never** written to disk (`chrome.storage.local`); it is held only in RAM-only `chrome.storage.session` with short expiration and cleared immediately on save/discard. | Plaintext exists briefly in RAM (`chrome.storage.session`) until saved, discarded, expired, or browser closes. |
| **Clipboard Snooping** | Copying a secret places it on the OS-wide clipboard where other apps or clipboard history can read it. | Secrets are masked by default in UI; copying shows a clear warning and optionally clears the clipboard after a short delay while the popup remains open. | OS-level clipboard managers (e.g., Windows Clipboard History) or background apps may capture the secret immediately upon copy; popup auto-close limits extension-driven clearing. |

---

## 4. Explicit Out-of-Scope Threats (Honest Limitations)
1. **Compromised Host OS / Keyloggers / Memory Scrapers:** If malware is running with user or admin privileges on the machine, it can log the master password as typed or inspect Chrome's process memory.
2. **JavaScript Memory Zeroization Limits:** Unlike C/Rust, JavaScript strings are immutable and garbage-collected; plaintext secrets and exported session keys cannot be deterministically scrubbed from V8 heap memory immediately.
3. **Malicious Browser Extensions with Broad Permissions / DevTools Access:** A rogue extension or someone with direct Chrome DevTools access to the extension origin while unlocked can inspect active runtime state.
4. **Master Password Recovery:** Because there is no server or recovery backdoor, forgetting the master password permanently locks the vault data.
