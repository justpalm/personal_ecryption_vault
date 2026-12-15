# Daily Log — CS 465 Final Project

A lightweight, editable daily work log and handoff tracker for the **Encrypted Secrets Vault (Chrome Extension, MV3)** project.

---

## Things to pick up!

- [ ] Finish reviewing the code additions from Milestones 3–5 (`src/crypto/`, `src/vault/`, `src/popup/`, and `tests/`)
- [ ] Fill in `Review:` notes in `AI-ATTRIBUTION.md` once reviewed
- [x] Push local Git commits to your remote repository (`git push`) — pushed through `46a87dc`
- [ ] Start Milestone 6: Right-Click Context Menu Capture (`chrome.contextMenus.onClicked`)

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
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (`34/34` passing), and `npm run build` all passed.
- **Time Logged (Google Sheet):** `2.0` hrs (`11:30`–`13:30`; `6.75` hrs cumulative, `3.25` hrs remaining to 10-hour target).
- **Notes:** Ready to begin Milestone 6 in a fresh chat.

---

<!--
### YYYY-MM-DD (Day N)
- **Focus:**
- **Completed:**
- **Verification:**
- **Time Logged:**
- **Notes / Next:**
-->
