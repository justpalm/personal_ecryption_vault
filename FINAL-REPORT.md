<!-- AI-assisted: see AI-ATTRIBUTION.md -->
# Final Report — Encrypted Secrets Vault (Chrome Extension, Manifest V3)

- **Course:** CS 465 — Introduction to Security and Privacy (Fall 2026)
- **Option:** Option B — Personal Project
- **Author:** Justin Palmer
- **Date:** December 16, 2026
- **Repository:** https://github.com/justpalm/personal_ecryption_vault
- **Tech Stack:** TypeScript, Vite, Vitest, ESLint, Chrome Extension Manifest V3, Native Web Crypto API (`crypto.subtle`, `crypto.getRandomValues`)

---

## 1. Executive Summary & What Was Built

**Encrypted Secrets Vault**
I built a simple Chrome extensions meant to act as a secrets vault. Users create a master password which will then give them temporary access to the secrets we have encrypted in the vault. There is an auto lock feature that will activate after a certain amount of time that is configured within in the application. The extension does run locally, and the keys are derived through the code and saved in the RAM during those sessoins.






 is a local-first Google Chrome Extension (Manifest V3) designed to store sensitive user secrets (passwords, API tokens, and private notes) encrypted at rest inside `chrome.storage.local` with zero external backend, zero third-party cryptographic dependencies, and zero website host permissions. Rather than trusting Chrome's unencrypted local extension storage on disk, every vault write encrypts the entire vault payload client-side using authenticated encryption (**AES-256-GCM**) under a key derived from the user's master password via **PBKDF2-HMAC-SHA256** (`600,000` iterations).

### Implemented Architecture & Capabilities (Milestones 1–5 & 7)
1. **Least-Privilege Manifest V3 Configuration (`public/manifest.json`):**
   - Requests only `storage`, `alarms`, and `contextMenus` permissions.
   - Requests **no** `<all_urls>`, **no** `host_permissions`, **no** `tabs` or `cookies` permissions, and injects **no** `content_scripts`.
2. **Native Web Crypto Module (`src/crypto/`):**
   - **Key Derivation:** `PBKDF2-HMAC-SHA256` with `600,000` default iterations (strictly validated range `600,000–10,000,000`) and a fresh `16-byte` (128-bit) random salt per vault creation and master password rotation.
   - **Authenticated Encryption:** `AES-256-GCM` with a `128-bit` authentication tag and a fresh `12-byte` (96-bit) random IV generated per encryption (`generateIv(previousIv)` includes collision-retry protection against duplicate IVs).
   - **AAD Binding & Strict Validation:** Serializes canonical `{ version, kdf, cipher }` UTF-8 JSON bytes as AES-GCM `additionalData` (AAD), binding the envelope version, KDF name, iteration count, salt, and cipher IV to the authentication tag. Strict schema checks and canonical Base64 padding verification (`base64ToBytes`) reject malformed or non-canonical payloads before decryption.
3. **Vault Storage, Session Lifecycle & Concurrency (`src/vault/`, `src/background/index.ts`):**
   - **Ciphertext-Only Disk Persistence:** Stores only `VaultEnvelopeV1` (`version`, `kdf`, `cipher`, `ciphertext`) and non-secret `vaultSettings` (`autoLockMinutes`) in `chrome.storage.local`.
   - **RAM-Only Session State:** Stores the active exported AES-256-GCM key and expiration timestamp in `chrome.storage.session`, calling `chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })` (`ensureTrustedSessionAccess`) so untrusted contexts cannot read session storage.
   - **Cross-Context Locking:** Serializes vault mutations across the popup and MV3 service worker using the Web Locks API (`navigator.locks` via `runWithVaultLock`), falling back to an in-process queue in Node.js tests.
   - **Auto-Lock & Manual Lock:** Uses `chrome.alarms` (`"vault-auto-lock"`, configurable `1–60` minutes, default `5`) so idle locking still fires when the popup closes and the MV3 service worker suspends. `readSessionRecord()` also fails closed if `Date.now() >= expiresAt` before an alarm fires.
   - **Master Password Rotation & Encrypted Backup:** `changeMasterPassword()` verifies the current password, derives a fresh key with a new `16-byte` salt and new `12-byte` IV, persists the re-encrypted envelope to `chrome.storage.local` first, and updates the active session without leaking old plaintext or requiring re-entry. Export/import operates strictly on `VaultEnvelopeV1` JSON (no plaintext export).
4. **Strict MV3 CSP Popup UI (`popup.html`, `src/popup/`):**
   - Built with direct DOM creation (`document.createElement`, `textContent`)—zero inline `<script>` or `<style>` tags and zero `innerHTML` injection.
   - Provides flows for **Create Vault** (minimum 12-character master password + confirmation), **Unlock Vault**, **Secrets List** (metadata-only search over `title`, `notes`, and `sourceUrl` without matching `secret`, one-at-a-time masked reveal, copy with a 15-second clipboard auto-clear countdown and OS clipboard warning), **Add / Edit / Delete** items, **Settings** (auto-lock timeout, password rotation, encrypted backup export/import with overwrite confirmation), and **Vault Recovery** (routes `VaultCorruptedError` and `VaultDecryptionError` during initialization to an explicit recovery screen offering encrypted backup import or explicit reset, never silently overwriting corrupted data).

### Intentional Scope Deferral (Milestone 6)
Milestone 6 (**Right-Click Context Menu Capture** via `chrome.contextMenus.onClicked`) was intentionally deferred prior to Milestone 7 so verification could focus deeply on the core vault, cryptography, auto-lock, and recovery paths. The `contextMenus` permission in `public/manifest.json`, the dormant `registerContextMenu()` stub in `src/background/index.ts`, and `PendingClip` storage/UI support remain cleanly isolated in the codebase for future completion; because no `onClicked` listener is registered, no webpage selection data is currently captured or processed.

---

## 2. Security & Privacy Design

### Trust Boundaries
- **Trusted Contexts (while host OS/browser is uncompromised):** The extension's isolated origin (`chrome-extension://<id>/`, covering the popup and MV3 service worker), the browser's native Web Crypto implementation (`crypto.subtle`, `crypto.getRandomValues`), and `chrome.storage.session` configured with `TRUSTED_CONTEXTS`.
- **Untrusted Contexts & Storage:**
  - Chrome's on-disk profile directory (`Local Extension Settings` LevelDB files, OS backups, or copied profile folders).
  - Arbitrary websites visited by the user, other browser tabs, and untrusted contexts.
  - Out-of-scope host-level threats (root malware, keyloggers, OS memory scrapers).

### Threats, Defenses, and Residual Risks

| Threat | Attack Vector | Defense Implemented | Residual Risk / Honest Limitation |
| :--- | :--- | :--- | :--- |
| **Plaintext Disk / Profile Theft** | Attacker reads Chrome's `Local Extension Settings` on disk or in backups, where standard `chrome.storage.local` data is plaintext. | All secrets and metadata (`VaultDataV1`) are encrypted client-side with `AES-256-GCM` before writing `VaultEnvelopeV1` to `chrome.storage.local`. | File existence, approximate ciphertext size, and modification timestamps remain observable on disk. |
| **Offline Brute-Force of Master Password** | Attacker copies the stored `VaultEnvelopeV1` and runs high-speed offline password guessing. | `PBKDF2-HMAC-SHA256` (`>= 600,000` iterations) with a unique 128-bit random salt per vault slows guessing and defeats precomputed tables. | Weak user-chosen master passwords remain vulnerable; PBKDF2 is less GPU/ASIC memory-hard than Argon2id (traded off to avoid external WASM/JS crypto dependencies). |
| **Ciphertext Tampering & KDF Downgrade** | Attacker flips ciphertext/tag bits or lowers `kdf.iterations` (e.g., to `1000`) in `chrome.storage.local`. | `AES-256-GCM` provides a 128-bit authentication tag; canonical `{ version, kdf, cipher }` JSON bytes are bound as AAD; strict validation enforces `600,000–10,000,000` iterations. | An attacker with disk write access can still delete the vault or roll back the entire `VaultEnvelopeV1` file to an earlier valid snapshot (rollback/DoS). |
| **IV / Nonce Reuse** | Reusing a 96-bit AES-GCM IV under the same key compromises confidentiality and integrity. | Every write generates a fresh 96-bit IV via `crypto.getRandomValues` and rejects duplicates against `previousIv`. | Relies on the browser CSPRNG (`crypto.getRandomValues`). |
| **Malicious Webpage / XSS Exfiltration** | A visited page attempts to read vault secrets, inject scripts, or abuse extension APIs. | Extension requests zero host permissions and injects no content scripts; strict MV3 CSP forbids inline scripts and `eval()`; UI uses `textContent` instead of `innerHTML`. | If the user manually pastes a secret into a malicious webpage, that page can read what was pasted. |
| **Idle / Unattended Browser Access** | Another user accesses the browser after the owner steps away while unlocked. | `chrome.alarms` auto-lock (default 5 min, configurable 1–60 min) + manual **Lock** wipe `chrome.storage.session`; `TRUSTED_CONTEXTS` isolates session storage; `chrome.storage.onChanged` clears open popup state immediately. | Anyone with physical/UI access *before* the idle timeout expires can view unlocked secrets. |
| **Clipboard Snooping** | Copying a secret exposes it via the OS clipboard to background apps or clipboard history. | Secrets are masked by default in the UI; copying shows a clear warning and triggers a 15-second auto-clear timer while the popup remains open. | OS clipboard managers (e.g., Windows Clipboard History) can capture copied text immediately; closing the popup cancels popup-side timers. |

### Additional Honest Limitations
1. **JavaScript / V8 Memory Zeroization:** Unlike systems languages (C or Rust), JavaScript strings are immutable and garbage-collected. Plaintext secrets held transiently in popup state and the Base64-exported session key in `chrome.storage.session` cannot be deterministically zeroed in V8 heap memory immediately upon lock.
2. **Compromised Host OS & DevTools Access:** A host keylogger, OS memory scraper, or user with open Chrome DevTools attached to the extension's own origin while unlocked can inspect runtime state or capture the master password as typed.
3. **No Password Recovery Backdoor:** By design, there is no server-side escrow or recovery key; forgetting the master password permanently locks the vault.

---

## 3. Testing & Chrome DevTools Verification

### Automated Deterministic Checks (`npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`)
All automated checks pass cleanly against the current codebase with zero skipped tests and strict TypeScript/ESLint rules (no `any`, no `@ts-ignore`, no empty `catch {}` blocks):

- **Type Checking (`npx tsc --noEmit`):** Passed (exit code `0`).
- **Linting (`npm run lint` / `eslint .`):** Passed (exit code `0`).
- **Production Build (`npm run build` / `vite build` → `dist/`):** Passed, producing bundled MV3 assets (`dist/popup.html`, `dist/background.js`, `dist/assets/*`).
- **Unit & Integration Tests (`npm test` / `vitest run`):** **35/35 tests passed across 4 suites:**
  - `tests/smoke.test.ts` (**2 tests**): Verifies MV3 manifest least-privilege permissions and entrypoints.
  - `tests/crypto.test.ts` (**12 tests**): Verifies empty/populated round-trip encryption, session key export/import and re-encryption with fresh IVs, wrong-password rejection, ciphertext/tag bit-flip rejection, AAD tampering rejection (`kdf.iterations`, `kdf.salt`, `cipher.iv`), canonical AAD key ordering, IV/salt uniqueness and `previousIv` collision guard, strict schema/Base64 rejection, minimum iteration enforcement (`>= 600,000`), and zero `console.log` leakage of secrets or master passwords.
  - `tests/vault.test.ts` (**8 tests**): Verifies `TRUSTED_CONTEXTS` enforcement, ciphertext-only `chrome.storage.local` writes during CRUD, clean lock/unlock, `chrome.alarms` auto-lock plus fail-closed clock expiry, configurable timeout updates, master password rotation (new salt + new IV + safe failure handling if local write fails), RAM-only `PendingClip` lifecycle, and corrupted vault detection + encrypted export/import.
  - `tests/popupController.test.ts` (**13 tests**): Verifies master password/item/settings validation, metadata-only filtering, create/unlock/corrupted-recovery state transitions, one-at-a-time reveal and inline delete confirmation, 15s clipboard auto-clear, `chrome.storage.onChanged` immediate memory wipe, throttled `touchAutoLock`, `VaultDecryptionError` recovery during `initialize()`, and strict MV3 CSP compliance across `popup.html` and `src/popup/render.ts`.

### Manual Chrome DevTools Verification (`dist/` Unpacked Extension)
Following the automated suite, the production bundle (`dist/`) was loaded as an unpacked MV3 extension in Google Chrome using dummy test credentials (`VERIFICATION.md`). Five core security properties were verified directly in Chrome DevTools:

1. **Least-Privilege Permissions & Strict CSP:**
   - Chrome's Extension Details page confirmed `"This extension requires no special permissions"` and `"This extension has no additional site access"` (confirming zero host permissions or injected content scripts), with 0 CSP or runtime errors.
   - **[PLACEHOLDER — Screenshot 1: Chrome Extension Details showing least-privilege permissions & zero site access]**
2. **Ciphertext-Only At-Rest Storage (`chrome.storage.local`):**
   - After creating a vault and saving dummy secrets, inspecting `await chrome.storage.local.get(null)` in the Service Worker DevTools Console showed only `vaultEnvelope` (`version`, `kdf`, `cipher`, `ciphertext`)—zero plaintext titles, secrets, notes, or master passwords.
   - **[PLACEHOLDER — Screenshot 2: Service Worker Console output of `chrome.storage.local.get(null)`]**
3. **Tamper Detection, KDF-Downgrade Rejection & Recovery:**
   - Lowering `vaultEnvelope.kdf.iterations` to `1000` in `chrome.storage.local` and reopening the popup triggered the **Vault Recovery** screen (`"Stored Vault Data Is Corrupted"` — `"kdf.iterations must be an integer between 600000 and 10000000."`) instead of silently decrypting or overwriting data.
   - Pasting malformed backup JSON (`"Invalid Base64 encoding for ciphertext."`) was rejected cleanly without overwriting the vault, while importing a valid `VaultEnvelopeV1` backup restored access.
   - **[PLACEHOLDER — Screenshot 3: Popup Vault Recovery screen + Settings backup validation alert]**
4. **Idle Auto-Lock via `chrome.alarms` Wiping `chrome.storage.session`:**
   - While unlocked with a 1-minute timeout, `await chrome.alarms.getAll()` showed `"vault-auto-lock"` scheduled (`length: 1`). After closing the popup and letting the alarm fire, `chrome.alarms.getAll()` returned `[]` and `await chrome.storage.session.get(null)` returned `{}`.
   - **[PLACEHOLDER — Screenshot 4: Service Worker Console showing `"vault-auto-lock"` before/after firing and empty `{}` session storage]**
5. **Master Password Rotation & Encrypted Backup Export:**
   - Rotating the master password in Settings changed both `kdf.salt` (`k75ZZJhS5KSDsY9zOaIw+w==` → `1x6wxhiL+Wo860GG5KUspg==`) and `cipher.iv` (`jZdU8DfiqyAQjQh5` → `JLMVbIvAfVw6iK1/`). Subsequent unlock attempts confirmed the old password was rejected while the new password unlocked cleanly, and exported backup JSON contained only `VaultEnvelopeV1` ciphertext.
   - **[PLACEHOLDER — Screenshot 5: Service Worker Console showing rotated salt & IV + Settings UI showing exported `VaultEnvelopeV1` JSON]**

---

## 4. Lessons Learned

1. **Authenticated Metadata (AAD) Is Critical Against Downgrade Attacks:** Authenticating ciphertext alone with AES-GCM is not enough if KDF parameters (`iterations`, `salt`) or cipher parameters (`iv`) sit unauthenticated in a JSON envelope. Binding canonical `{ version, kdf, cipher }` bytes as AES-GCM `additionalData` ensures any parameter downgrade or salt swap fails authentication cleanly.
2. **Failing Closed Prevents Silent Data Loss:** During Milestone 7 preparation, reviewing `PopupController.initialize()` revealed that if `loadVaultData()` threw `VaultDecryptionError` while an unlocked session existed (for example, if `chrome.storage.local` was tampered with externally), `handleAsyncError` stayed on the previous/loading screen rather than entering recovery. Routing `VaultDecryptionError` in `initialize()` to `"corrupted"` recovery—and scoping `"Incorrect master password."` strictly to password-entry calls—ensured tampered envelopes never trigger silent overwrites or misleading password prompts.
3. **MV3 Ephemerality Shapes Security Architecture:** Because MV3 service workers suspend after ~30 seconds of inactivity, in-memory `setTimeout` auto-locks and global JS variables are unreliable. Pairing `chrome.alarms` with RAM-only `chrome.storage.session` (`TRUSTED_CONTEXTS`) and `navigator.locks` across extension contexts provides reliable, race-free idle locking across service worker restarts.
4. **Scope Discipline & Verification Value:** Deferring Milestone 6 (`contextMenus.onClicked`) rather than rushing an untested integration kept the security boundary narrow and allowed thorough Chrome DevTools verification of the core cryptographic and lifecycle guarantees.

---

## 5. AI Usage Disclosure, Attribution & Assessment (BYU Level 4)

This project was developed under **BYU CS AI-Use Level 4 (Full Use)** using **Antigravity** as the AI coding assistant, structured around bounded milestones, clean-git verification loops, and explicit attribution in [AI-ATTRIBUTION.md](AI-ATTRIBUTION.md).

### Division of Responsibility
- **AI-Assisted (Antigravity):** Drafted specification/threat-model docs (`SPEC.md`, `THREAT-MODEL.md`), scaffolded TypeScript/Vite/Vitest/ESLint configurations, implemented `src/crypto/`, `src/vault/`, and `src/popup/` modules, authored the 35 Vitest unit/integration tests, and generated the `VERIFICATION.md` audit checklist and initial report draft.
- **Human-Owned Specification, Review & Verification:** Defined security requirements and least-privilege boundaries, selected architectural tradeoffs (zero external crypto dependencies, strict MV3 CSP, encrypted-only backups), reviewed diffs and code behavior across milestones, caught/scoped Milestone 6 deferral prior to verification, executed the real-Chrome DevTools audit and recovery flows, and maintained the independent time log and attribution review (`AI-ATTRIBUTION.md` review notes completed separately by author).

### Critical Reflection on AI Collaboration
Using bounded single-milestone tasks prevented sprawling, unreviewable diffs and kept strict TypeScript/security invariants intact (zero `any`, zero `console.log` leakage, explicit AAD binding). At the same time, treating AI output as probabilistic rather than self-verifying proved essential: automated Vitest suites passed under mocked Chrome APIs, yet preparing and executing real-browser verification in Milestone 7 still uncovered real integration details (such as `PopupController.initialize()` handling `VaultDecryptionError` on tampered envelopes and confirming Chrome's permission banner wording in `dist/`).

- **[PLACEHOLDER — AI Transcript Excerpt 1: Bounded task delegation / security design review (e.g., Milestone 3 AAD binding or Milestone 5 CSP architecture)]**
- **[PLACEHOLDER — AI Transcript Excerpt 2: Verification & bug fix (e.g., Milestone 7 `PopupController.initialize()` tamper recovery + Chrome DevTools audit)]**

---

## 6. Milestone 9 Submission Checklist & Evidence Index
- [ ] Replace `[Your Name / NetID — TODO]` above and complete personal edits/review.
- [ ] Complete all `Review:` entries in `AI-ATTRIBUTION.md`.
- [ ] Log remaining Milestone 7–9 hours in Google Sheets ([Time & Progress Tracker](https://docs.google.com/spreadsheets/d/13XtSRwgcLlV7km6VJe7kMNS0V1Ji8ogwLFLWxLuavPE/edit)) to reach 10–15 hours across multiple days, and export the Time Log table.
- [ ] Insert Chrome DevTools **Screenshots 1–5**, **AI Transcript Excerpts**, and selected **Code Snippets** (`src/crypto/vaultCrypto.ts`, `src/vault/storage.ts`, `public/manifest.json`) into the combined PDF.
- [ ] Verify GitHub repository visibility for instructor/TAs (`https://github.com/justpalm/personal_ecryption_vault`) and submit single PDF on Canvas.
