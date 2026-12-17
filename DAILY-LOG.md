# Daily Log — CS 465 Final Project

A lightweight, editable daily work log and handoff tracker for the **Encrypted Secrets Vault (Chrome Extension, MV3)** project.

---

## Things to pick up!

- [ ] Finish reviewing the code additions from Milestones 3–5 (`src/crypto/`, `src/vault/`, `src/popup/`, and `tests/`)
- [ ] Fill in `Review:` notes in `AI-ATTRIBUTION.md` once reviewed
- [x] Push local Git commits to your remote repository (`git push`) — pushed through `f734b8c`
- [x] Run manual Chrome DevTools audit & capture screenshots using [VERIFICATION.md](VERIFICATION.md) (Milestone 7)
- [x] Verified overwrite/import recovery from **Vault Recovery** in Chrome
- [ ] Start Milestone 8: Final Report (2+ pages) & export Google Sheets Time Log (10–15 hrs)
- [ ] (Deferred) Milestone 6: Right-Click Context Menu Capture (`chrome.contextMenus.onClicked`) — left as dormant stub for now

---

## Daily Entries

### 2026-12-11 (Day 1)
- **Milestones Completed:**
  - **Milestone 1:** Created `SPEC.md`, `THREAT-MODEL.md`, `AGENTS.md`, `.gitignore`, and `AI-ATTRIBUTION.md`.
  - **Milestone 2:** Set up TypeScript, Vite, Vitest, ESLint, least-privilege MV3 `public/manifest.json`, popup/background stubs, and `MILESTONES.md`.
  - **Milestone 3:** Implemented native Web Crypto module (`src/crypto/`) with PBKDF2-HMAC-SHA256 (`>= 600,000` iterations, 16-byte salt), AES-256-GCM (unique 12-byte IV, canonical `{ version, kdf, cipher }` AAD), strict schema validation, session key export/import helpers, and 12 unit tests (`tests/crypto.test.ts`) with explanatory comments.
- **Verification:** `npm test` (14/14 passing), `npx tsc --noEmit`, `npm run lint`, and `npm run build` all passed.
- **Time Logged (Google Sheet):** `2.0` hrs (`8.0` hrs remaining to 10-hour target).
- **Notes:** Local repo committed on `master` (`d8a2b9d`, before `tests/crypto.test.ts` comments and `DAILY-LOG.md`); ready to push once a remote repo is created.

---

### 2026-12-14 (Day 2)
- **Milestones Completed:**
  - **Milestone 4:** Implemented vault storage, RAM-only session key and pending clip handling (`TRUSTED_CONTEXTS`), `chrome.alarms` auto-lock, item CRUD, encrypted backup export/import, and master password rotation (`src/vault/`, `src/background/index.ts`, `src/shared/constants.ts`), plus 8 unit tests in `tests/vault.test.ts`.
  - **Milestone 5 (Started):** Read specs/vault code and began Popup UI architecture & UX design decisions.
- **Verification:** `npm test` (22/22 passing across `tests/smoke.test.ts`, `tests/crypto.test.ts`, `tests/vault.test.ts`).
- **Time Logged (Google Sheet):** `2.0` hrs (`10:30`–`12:30`; `4.75` hrs cumulative, `5.25` hrs remaining to 10-hour target).
- **Notes:** Milestone 4 changes are in the working tree awaiting review and commit.

---

### 2026-12-15 (Day 3)
- **Milestones Completed:**
  - **Milestone 5:** Finalized Popup UI design decisions and implemented CSP-safe popup (`src/popup/helpers.ts`, `src/popup/controller.ts`, `src/popup/render.ts`, `src/popup/main.ts`, `src/popup/popup.css`) + 12 unit tests (`tests/popupController.test.ts`).
  - **Housekeeping & Handoff:** Marked Milestone 5 `Done`, committed & pushed Milestones 4–5 (`46a87dc` on `origin/main`), and drafted the Milestone 6 handoff prompt.
  - **Milestone 7 (In Progress):** Intentionally deferred Milestone 6 (keeping `contextMenus` stub), fixed `PopupController.initialize()` to route `VaultDecryptionError` to the `"corrupted"` recovery screen (with unit test), created `VERIFICATION.md` Chrome DevTools checklist, and verified `dist/` build.
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (`35/35` passing), and `npm run build` all passed.
- **Time Logged (Google Sheet):** `2.0` hrs (`11:30`–`13:30`; `6.75` hrs cumulative, `3.25` hrs remaining to 10-hour target).
- **Notes:** Ready for manual Chrome DevTools testing & screenshots via `VERIFICATION.md`.

---

### 2026-12-16 (Day 4)
- **Milestones Completed:**
  - **Milestone 7:** Completed manual Chrome DevTools audit on unpacked `dist/` and captured evidence screenshots: least-privilege permissions (`"no special permissions"` / `"no additional site access"`), ciphertext-only `chrome.storage.local`, `chrome.alarms` auto-lock wiping `chrome.storage.session` (`{}`), master password rotation with new salt/IV + old password rejection, backup validation rejection, and KDF-downgrade tamper triggering **Vault Recovery**.
- **Verification:** `VERIFICATION.md` updated and Milestone 7 marked `Done` in `MILESTONES.md`.
- **Notes / Next:** Remember to restore your clean backup (or reset) if Chrome is still on the **Vault Recovery** screen, then move on to **Milestone 8** (Final Report & Time Log).

---

<!--
### YYYY-MM-DD (Day N)
- **Focus:**
- **Completed:**
- **Verification:**
- **Time Logged:**
- **Notes / Next:**
-->
