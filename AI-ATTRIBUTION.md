# AI Attribution Log

This file records AI-assisted tasks for CS 465 Final Project transparency and evidence, following the project's `AGENTS.md` workflow.

## 2026-12-11: AGENTS.md (new file), .gitignore (new file), SPEC.md (new file), THREAT-MODEL.md (new file)
- Tool: Antigravity
- Task: Created project instruction file (summarizing CS 465 final project spec and Wilkerson's Task Delegation guide), initialized repository hygiene, and drafted initial architecture specification and threat model for the MV3 Encrypted Secrets Vault extension.
- Review: Yes, all is good in terms of trees and structure.

## 2026-12-11: package.json (new file), package-lock.json (new file), tsconfig.json (new file), vite.config.ts (new file), eslint.config.js (new file), public/manifest.json (new file), popup.html (new file), src/shared/constants.ts (new file), src/popup/popup.css (new file), src/popup/main.ts (new file), src/background/index.ts (new file), tests/smoke.test.ts (new file)
- Tool: Antigravity
- Task: Set up Milestone 2 TypeScript, Vite, Vitest, and ESLint Chrome Extension (MV3) scaffold with least-privilege manifest permissions, minimal popup and service worker stubs, and a manifest smoke test.
- Review: Yup, all worked and all worked good.

## 2026-12-11: MILESTONES.md (new file)
- Tool: Antigravity
- Task: Created a quick-reference milestones document summarizing all 9 project milestones, their current status, and done criteria from the project plan and Google Sheets tracker.
- Review: This was something I wanted and this looked good!

## 2026-12-11: src/crypto/types.ts (new file), src/crypto/encoding.ts (new file), src/crypto/validation.ts (new file), src/crypto/vaultCrypto.ts (new file), src/crypto/index.ts (new file), tests/crypto.test.ts (new file)
- Tool: Antigravity
- Task: Implemented the Milestone 3 native Web Crypto module (PBKDF2-HMAC-SHA256 >= 600,000 iterations, AES-256-GCM, 16-byte salt, unique 12-byte IV, canonical { version, kdf, cipher } AAD binding, schema validation, and session key export/import helpers) along with Vitest unit tests.
- Review: This was something that was hard to go through. But I did like the flow and seemed like it made sense. The process makes sense, it seems secure, and it does handle very carefully what is happening on the chrome storage.

## 2026-12-11: tests/crypto.test.ts
- Tool: Antigravity
- Task: Added explanatory comments to each helper and unit test in tests/crypto.test.ts to document what each test verifies and why.
- Review: These tests I personally haven't gone through, but I did like it.

## 2026-12-11: DAILY-LOG.md (new file)
- Tool: Antigravity
- Task: Created an editable daily work log and handoff file with a top-level "Things to pick up!" checklist and Day 1 summary.
- Review: Added the table so I could edit things better.


## 2026-12-14: src/shared/constants.ts, src/vault/types.ts (new file), src/vault/chromeAdapters.ts (new file), src/vault/storage.ts (new file), src/vault/autoLock.ts (new file), src/vault/vaultService.ts (new file), src/vault/index.ts (new file), src/background/index.ts, tests/vault.test.ts (new file)
- Tool: Antigravity
- Task: Implemented Milestone 4 vault storage, RAM-only session key and pending clip handling (TRUSTED_CONTEXTS), configurable chrome.alarms auto-lock, item CRUD, encrypted backup export/import, and master password rotation, along with mocked Chrome storage/alarms unit tests.
- Review: Good!

## 2026-12-15: src/shared/constants.ts, src/popup/helpers.ts (new file), src/popup/controller.ts (new file), src/popup/render.ts (new file), src/popup/main.ts, src/popup/popup.css, tests/popupController.test.ts (new file)
- Tool: Antigravity
- Task: Planned and implemented Milestone 5 Popup UI (Create/Corrupted Recovery/Unlock/Secrets List/Add-Edit Form/Settings, pending-clip banner, 15s clipboard auto-clear with OS warning, throttled touchAutoLock, chrome.storage.onChanged session wipe, and encrypted backup export/import) under strict MV3 CSP with unit tests.
- Review: Good!


## 2026-12-15: src/popup/controller.ts, tests/popupController.test.ts, VERIFICATION.md (new file), MILESTONES.md, DAILY-LOG.md
- Tool: Antigravity
- Task: Prepared Milestone 7 verification (kept dormant contextMenus stub, routed VaultDecryptionError in PopupController.initialize() to corrupted recovery, scoped "Incorrect master password." / "Incorrect current master password." messages strictly to password-entry decryption failures with unit tests, rebuilt dist/, created VERIFICATION.md Chrome DevTools audit checklist, and updated MILESTONES.md and DAILY-LOG.md).
- Review: TODO

## 2026-12-16: VERIFICATION.md, MILESTONES.md, DAILY-LOG.md
- Tool: Antigravity
- Task: Recorded Chrome DevTools verification results from user audit screenshots in VERIFICATION.md, marked Milestone 7 Done in MILESTONES.md, and added Day 4 entry to DAILY-LOG.md.
- Review: 

## 2026-12-16: FINAL-REPORT.md (new file), VERIFICATION.md, DAILY-LOG.md
- Tool: Antigravity
- Task: Verified Milestone 7 checks/build and committed Milestone 7 (`e134b8c`), synced Google Sheets tracker tabs (`Time Log!F12,H12`, `Progress & Deliverables`, `Daily Log`), and drafted `FINAL-REPORT.md` covering architecture, threat model/limitations, automated + Chrome DevTools verification, lessons learned, and AI attribution with Milestone 9 placeholders.
- Review: Good!

## 2026-12-16: README.md (new file), AI_TRANSCRIPTS.md (new file), .gitignore
- Tool: Antigravity
- Task: Added concise `README.md` overview and usage guide, exported sanitized Milestone 1–8 AI conversation transcripts to `AI_TRANSCRIPTS.md`, and ignored local `presentation/` study media in `.gitignore`.
- Review: TODO
