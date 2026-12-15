# Milestones — Encrypted Secrets Vault (CS 465 Final Project)

Quick reference for the 9 bounded milestones tracked in the [Google Sheets Time & Progress Tracker](https://docs.google.com/spreadsheets/d/13XtSRwgcLlV7km6VJe7kMNS0V1Ji8ogwLFLWxLuavPE/edit).

## Overview

| # | Milestone | Category | Status | Scope / Key Evidence |
| :- | :--- | :--- | :--- | :--- |
| **1** | **Project Spec & Threat Model** | Setup | Done (`2026-12-11`) | [SPEC.md](SPEC.md), [THREAT-MODEL.md](THREAT-MODEL.md), [AGENTS.md](AGENTS.md) — MV3 popup + `contextMenus` + PBKDF2/AES-GCM design |
| **2** | **Project Scaffold** | Setup | Done (`2026-12-11`) | TS + Vite + Vitest + ESLint + MV3 `manifest.json`; `npm run build`, `npm test`, `npx tsc --noEmit`, `npm run lint` |
| **3** | **Core Crypto Module + Unit Tests** | Execution | Done (`2026-12-11`) | PBKDF2-HMAC-SHA256 (≥ 600k iterations), AES-256-GCM, 16-byte salt, unique 12-byte IV, AAD binding, tamper & wrong-password tests |
| **4** | **Vault Storage, Auto-Lock & Password Rotation** | Execution | Done (`2026-12-14`) | `chrome.storage.local` (`VaultEnvelopeV1`) + RAM-only `chrome.storage.session` + `chrome.alarms` idle lock + master password change |
| **5** | **Popup UI** | Execution | Done (`2026-12-15`) | Create / Unlock / Search / Add / View / Copy / Edit / Delete / Lock / Change Password / Encrypted Export & Import + clipboard auto-clear |
| **6** | **Right-Click Context Menu Capture** | Execution | Not Started | `"Save selection to Vault"` via `contextMenus` (no `<all_urls>`); unlocked direct save vs. locked RAM-only pending clip + badge |
| **7** | **Security Verification & Chrome DevTools Audit** | Verification | Not Started | Load unpacked `dist/` in Chrome; prove ciphertext-only `chrome.storage.local`, tamper rejection, and auto-lock with screenshots |
| **8** | **Final Report (2+ pages) & Time Log (10–15 hrs)** | Deliverable | In Progress | Design, threat model & limitations, testing evidence, AI assessment/attribution, and Google Sheets time log export |
| **9** | **Combine & Submit Single PDF on Canvas** | Deliverable | Not Started | Report + Time Log + Evidence + accessible repository link |

---

## Milestone Details & Done Criteria

### 1. Project Spec & Threat Model — *Done*
- Defined least-privilege MV3 architecture (`storage`, `alarms`, `contextMenus`; no `<all_urls>` or content scripts) in [SPEC.md](SPEC.md).
- Documented 8 threats, defenses, residual risks, and out-of-scope limitations in [THREAT-MODEL.md](THREAT-MODEL.md).

### 2. Project Scaffold — *Done*
- Configured strict TypeScript, Vite (`dist/`), Vitest, ESLint, and least-privilege [public/manifest.json](public/manifest.json).
- Added minimal stubs ([src/popup/main.ts](src/popup/main.ts), [src/background/index.ts](src/background/index.ts)) and [tests/smoke.test.ts](tests/smoke.test.ts).

### 3. Core Crypto Module + Unit Tests
- Implement `src/crypto/` using native `crypto.subtle` and `crypto.getRandomValues` only (no external crypto dependencies).
- Enforce `PBKDF2-HMAC-SHA256` (600,000 iterations, 16-byte random salt) and `AES-256-GCM` (fresh 12-byte random IV per write, canonical `{ version, kdf, cipher }` JSON bytes as `additionalData` AAD).
- **Done when:** Unit tests verify round-trip encrypt/decrypt, wrong password rejection, tampered ciphertext rejection, tampered AAD/KDF-iteration rejection, and unique IV generation across writes.

### 4. Vault Storage, Auto-Lock & Password Rotation
- Implement `VaultEnvelopeV1` persistence in `chrome.storage.local` and session key + pending clip handling in `chrome.storage.session` (`TRUSTED_CONTEXTS`).
- Implement `chrome.alarms` idle auto-lock (default 5 minutes), manual lock, and master password rotation (new salt + new IV + re-encrypt).
- **Done when:** Unit tests (with mocked `chrome.storage` / `chrome.alarms`) verify zero plaintext written to `chrome.storage.local`, clean lock/wipe behavior, and password rotation.

### 5. Popup UI
- Build popup flows for **Create Vault**, **Unlock Vault**, **Secrets List** (search/filter, masked reveal toggle, copy with clipboard warning/auto-clear, add/edit/delete), **Lock**, **Change Master Password**, and **Encrypted Backup Export/Import**.
- **Done when:** UI flows work cleanly under strict MV3 CSP (no inline scripts/styles), build passes, and core UI/state logic has tests.

### 6. Right-Click Context Menu Capture
- Wire `chrome.contextMenus.onClicked` for `"Save selection to Vault"` in the background service worker.
- **Unlocked:** decrypt from `chrome.storage.local` using session key, append item (`sourceUrl`, page title), re-encrypt with a **new random IV**, reset auto-lock alarm, show `"OK"` badge.
- **Locked / No Vault:** hold pending selection transiently in RAM-only `chrome.storage.session` with short expiration and `"!"` badge; let user **Save to Vault** or **Discard** after unlocking.
- **Done when:** Both unlocked and locked flows are implemented and tested without requesting host permissions or injecting content scripts.

### 7. Security Verification & Chrome DevTools Audit
- Load `dist/` as an unpacked extension in Chrome and run end-to-end manual verification.
- Capture evidence screenshots: `chrome.storage.local` showing ciphertext only, tampered envelope failing decryption cleanly, auto-lock clearing session state, and right-click capture working on a local test page.

### 8. Final Report & Time Log
- Export Google Sheets time log (10–15 hours spread across multiple days) and finalize [AI-ATTRIBUTION.md](AI-ATTRIBUTION.md) reviews.
- Write the 2+ page report covering what was built, security/privacy design (threats, defenses, limitations), testing/verification, what was learned, and how AI was used.

### 9. Combine & Submit Single PDF on Canvas
- Combine Report + Time Log + Evidence (screenshots, transcript excerpts, code snippets, and accessible repo link) into one PDF and verify all rubric items before submitting.
