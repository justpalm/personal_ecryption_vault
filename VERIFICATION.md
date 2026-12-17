<!-- AI-assisted: see AI-ATTRIBUTION.md -->
# Milestone 7 — Security Verification & Chrome DevTools Audit

**Scope:** Verifies Milestones 1–5 (`dist/` unpacked Chrome Extension, Manifest V3). Milestone 6 (`chrome.contextMenus.onClicked` right-click capture) was intentionally deferred; the `contextMenus` permission in `public/manifest.json` and `registerContextMenu()` in `src/background/index.ts` remain as a dormant stub for potential future work.

> **Important:** Use **dummy test secrets and dummy master passwords only** (for example, `AuditMasterPass!2026` and `dummy-token-xyz-999`) for all manual checks and Final Report screenshots.

---

## 1. Automated Deterministic Checks (`2026-12-15`)

- [x] **TypeScript (`npx tsc --noEmit`):** Passed (exit code `0`)
- [x] **ESLint (`npm run lint`):** Passed (`eslint .`, exit code `0`)
- [x] **Unit & Integration Tests (`npm test`):** **35/35 tests passed** across 4 files (`vitest run`):
  - `tests/smoke.test.ts` (2 tests) — MV3 manifest least-privilege & build artifact smoke checks
  - `tests/crypto.test.ts` (12 tests) — PBKDF2-HMAC-SHA256 (`>= 600,000` iterations), AES-256-GCM, 16-byte salt, unique 12-byte IVs, canonical AAD binding, tamper/wrong-password rejection, zero console leakage
  - `tests/vault.test.ts` (8 tests) — `chrome.storage.local` ciphertext-only persistence, RAM-only `chrome.storage.session` (`TRUSTED_CONTEXTS`), `chrome.alarms` auto-lock, password rotation, encrypted export/import
  - `tests/popupController.test.ts` (13 tests) — Popup state machine, CSP compliance (no `innerHTML` / inline scripts / inline styles), `VaultDecryptionError` recovery on `initialize()`, clipboard auto-clear
- [x] **Production Bundle (`npm run build`):** Passed (`vite build` → `dist/`)

---

## 2. Manual Chrome DevTools Audit Checklist (Unpacked `dist/`)

> **DevTools Tip:** Open `chrome://extensions` → **Inspect views: service worker** and keep that DevTools window open across all steps. Unlike popup DevTools, the service worker DevTools stays open when the popup closes and can inspect `chrome.storage.local`, `chrome.storage.session`, and `chrome.alarms` directly.

### A. Unpacked Load, Least-Privilege MV3 & Strict CSP
- [x] Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `c:\CS 465\final_project\dist`.
- [x] Open extension **Details** → verified Chrome shows `"This extension requires no special permissions"` (`storage`, `alarms`, `contextMenus` are all non-warning APIs) and `"This extension has no additional site access"` (no `<all_urls>`, no host permissions, no `tabs`, no `cookies`, no content scripts).
- [x] Open **Service Worker DevTools → Console** and **Popup DevTools → Console** (right-click inside popup → **Inspect**) → confirm **0 CSP errors** and **0 uncaught runtime errors**.
- [x] **Evidence Screenshot 1:** Extension Details showing least-privilege permissions & zero site access.

### B. Ciphertext-Only `chrome.storage.local`
- [x] Open the popup and create a vault with a dummy master password (`>= 12` chars).
- [x] Add 1–2 dummy secrets (e.g., Title: `Dummy API Key`, Secret: `dummy-token-xyz-999`, Notes: `audit test`).
- [x] In **Service Worker DevTools Console**, ran `await chrome.storage.local.get(null)` and verified only `vaultEnvelope` (`cipher` + `ciphertext`) is stored—**zero** plaintext secrets, titles, notes, or master passwords. (`vaultSettings` is written once auto-lock timeout is saved in Settings.)
- [x] **Evidence Screenshot 2:** Service Worker Console output of `chrome.storage.local.get(null)`.

### C. Wrong-Password & Tamper Rejection (AES-GCM + AAD + Validation)
First, open **Settings → Show / Copy JSON** and save a copy of your valid `VaultEnvelopeV1` backup JSON so you can restore cleanly afterward.

- [x] **Wrong password:** Verified old password fails after rotation (`"Incorrect master password."` / clean rejection with zero data leaked).
- [x] **Test 1 — KDF-downgrade / schema tampering (`kdf.iterations: 1000`):** Modified `vaultEnvelope.kdf.iterations` in `chrome.storage.local` via Service Worker Console; reopening the popup immediately rendered **Vault Recovery** (`"Stored Vault Data Is Corrupted"` — `"kdf.iterations must be an integer between 600000 and 10000000."`) with **Import Encrypted Backup** and **Reset & Create New Vault**.
- [x] **Test 2 — Backup validation rejection:** Pasting invalid/tampered ciphertext JSON into Settings backup import rejected cleanly (`"Invalid Base64 encoding for ciphertext."`) without overwriting the stored vault.
- [ ] *(Optional in Chrome; already verified in Vitest `tests/crypto.test.ts` & `tests/popupController.test.ts`)* Schema-valid `ciphertext` bit-flip & `kdf.iterations: 600001` AAD tampering in `chrome.storage.local`.
- [x] **Evidence Screenshot 3:** Popup showing **Vault Recovery** (`"Stored Vault Data Is Corrupted"`, `"kdf.iterations must be an integer between 600000 and 10000000."`) + Settings backup validation alert (`"Invalid Base64 encoding for ciphertext."`).

### D. Manual Lock & `chrome.alarms` Auto-Lock Wiping `chrome.storage.session`
- [x] While **unlocked**, confirmed `"vault-auto-lock"` alarm (`persistAcrossSessions: true`) is scheduled via `await chrome.alarms.getAll()`.
- [x] Set **Auto-Lock Timeout** to `1` minute, closed popup, waited for `"vault-auto-lock"` to fire, and confirmed `await chrome.alarms.getAll()` returned `[]` (`length: 0`).
- [x] Confirmed `await chrome.storage.session.get(null)` returned `{}` after lock/auto-lock.
- [x] **Evidence Screenshot 4:** Service Worker Console showing `"vault-auto-lock"` (`length: 1`) → cleared (`[]`, `length: 0`), and `chrome.storage.session.get(null)` → `{}`.

### E. Master Password Rotation & Encrypted Backup Export/Import
- [x] Captured pre-rotation `kdf.salt` (`k75ZZJhS5KSDsY9zOaIw+w==`) and `cipher.iv` (`jZdU8DfiqyAQjQh5`) in Service Worker Console.
- [x] Rotated master password in **Settings → Change Master Password** and verified post-rotation `kdf.salt` (`1x6wxhiL+Wo860GG5KUspg==`) and `cipher.iv` (`JLMVbIvAfVw6iK1/`) both changed.
- [x] Verified old master password fails after rotation while new master password unlocks.
- [x] Inspected exported `VaultEnvelopeV1` JSON in Settings UI (`{ "version": 1, "kdf": ... }`, ciphertext-only) and confirmed overwrite/import recovery works end-to-end.
- [x] **Evidence Screenshot 5:** Service Worker Console showing fresh salt and IV after master password rotation + Settings UI showing exported `VaultEnvelopeV1` JSON.
