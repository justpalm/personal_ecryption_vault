# AGENTS.md — CS 465 Final Project (Fall 2026)

## 1. Project Overview
- **Course:** CS 465 — Introduction to Security and Privacy (BYU, Fall 2026)
- **Project Spec:** https://cs465.zappala.org/fall2026/projects/final-project/
- **Chosen Option:** **Option B — Personal Project** (10–15 hours spread across multiple days)
- **Project:** **Encrypted Secrets Vault (Chrome Extension, Manifest V3)**
  - Popup vault + right-click context-menu capture (`"Save selection to Vault"`) using **TypeScript**, **Vite**, and native **Web Crypto (`crypto.subtle`)** (**PBKDF2-HMAC-SHA256** + **AES-256-GCM**).
  - Encrypted at rest in `chrome.storage.local`; least-privilege MV3 permissions (`storage`, `alarms`, `contextMenus` — no `<all_urls>` or content scripts).

### Tech Stack, Commands & Conventions
- **Stack:** TypeScript, Vite, Vitest, Chrome Extension Manifest V3, Web Crypto API (`crypto.subtle`)
- **Commands:**
  - Build: `npm run build`
  - Test: `npm test`
  - Type check: `npx tsc --noEmit`
  - Lint: `npm run lint` (once configured)
- **Conventions:**
  - Strict TypeScript: no `any`, no `as any`, no `@ts-ignore`, no empty `catch {}` blocks.
  - Crypto: Use `crypto.getRandomValues` for salts/IVs, `PBKDF2-HMAC-SHA256` (≥ 600,000 iterations), `AES-256-GCM` with unique 96-bit IVs and AAD binding. Never persist plaintext secrets or raw master passwords to `chrome.storage.local` or `console.log`.
  - Off-limits: Never weaken or skip tests; do not add unapproved external crypto dependencies without discussion.

### Deliverables (Single PDF on Canvas)
1. **Report (2+ pages):** What was built, security/privacy design (threats, defenses, limitations), testing/verification, what was learned, and how AI was used.
2. **Time Log:** Table of dates, hours, and tasks totaling 10–15 hours (tracked in Google Sheets).
3. **Evidence:** AI transcript excerpts, screenshots (e.g. Chrome DevTools proving ciphertext-only storage), code snippets, and repository link visible to instructor/TAs.

---

## 2. AI-Use Policy & Safety Rules (Level 4: Full Use)
This project is at **BYU CS AI-Use Level 4 (Full Use)**: AI may see all project files and generate most or all code and tests. Your role is to specify requirements, verify outcomes with evidence, and understand everything you submit.

**Hard Boundaries:**
- **Only attack systems you own or run locally** (e.g., Juice Shop in Docker, local exploit binaries). Never target pwn.college servers, BYU systems, or external internet hosts.
- **Only redo assignments already turned in.** Level 4 applies strictly to this final project—never use it for unsubmitted coursework.
- **Protect your machine and credentials:** Work in a VM, container, or this dedicated project folder. Never expose pwn.college logins, SSH keys, API keys, or passwords to the agent. Read every terminal command before approving it.

---

## 3. AI Collaboration Workflow (Task Delegation Best Practices)
*Summarized from Jerod W. Wilkerson, "Best Practices for Programming with AI Agents: Getting Started with Task Delegation" (Oct 2026).*

### Core Principles
- **Fluent output ≠ correct output:** LLMs are probabilistic, not deterministic. Confidence and clean explanations do not prove code works or is secure.
- **Context is finite:** Agents only know what is in the current session's context window. Long sessions degrade instruction adherence—use fresh sessions for new tasks.
- **Watch for common AI failure modes:**
  - Hallucinated APIs, flags, or route/file names
  - Plausible-but-wrong logic (off-by-one errors, reversed comparisons)
  - Outdated or deprecated library usage
  - Partial completion reported as done (`TODO` stubs) or silently skipped requirements
  - Sycophancy (agreeing with wrong user assumptions)
  - Self-confirming tests (tests that encode the agent's own bug)
- **No "Vibe Coding":** Never keep code you cannot explain, debug, or justify. You own every bug and security flaw committed.

### Defining Bounded Tasks
Scope each task so it is **small enough to review in one sitting** and **large enough to commit on its own**. Include:
1. **Objective:** Specific desired behavior, inputs, outputs, and error cases.
2. **Read first:** Exact files, types, or specs the agent should inspect.
3. **Constraints & off-limits:** Interfaces/formats to preserve, files not to touch, no unapproved dependencies.
4. **Done criteria:** Concrete test cases and deterministic checks (compiler, type checker, linter, tests).
5. **Ask instead of guessing:** Ambiguities or design choices the agent should confirm first.

*Tip:* For unfamiliar or complex tasks, ask the agent for a **written plan** before it modifies any files.

### The Git-Centered Working Loop
1. **Start clean:** Commit or `git stash -u` before starting so `git status` is clean.
2. **Fresh session per task:** Keep instructions near the top of a clean context. When pausing mid-task, commit working progress and write a short **handoff note** (done, decisions made, remaining).
3. **Safe permissions & isolation:** Keep command approval enabled for unfamiliar actions. Use `git worktree` if working alongside the agent in parallel.
4. **Inspect the diff, not the summary:** Check `git status`, `git diff`, and new files directly.
5. **Run deterministic checks yourself:** Run builds, tests, type checks, and linters independently.
6. **Review systematically:**
   - Verify each requirement line by line.
   - Check for unrequested edits (especially weakened/skipped tests, `any` casts, `@ts-ignore`, or silent `catch {}` blocks).
   - Verify unfamiliar library calls against official docs.
   - Check edge cases, error handling, and **security basics** (input validation, password hashing, parameterized queries, no hardcoded secrets).
   - Verify tests actually fail when the code is broken.
7. **Keep, fix, or discard:** If 2–3 targeted fix attempts fail, discard (`git restore .` and `git clean -nd` / `-fd`), tighten the task definition, and restart in a fresh session.
8. **Commit with attribution:** Tag commits with `[agent-assisted]` and log the task.

---

## 4. AI Attribution & Evidence Log
After each task that creates or modifies files, append an entry to `AI-ATTRIBUTION.md` in the repository root (creating it if needed) to maintain clear disclosure and evidence for the final report:

```markdown
## YYYY-MM-DD: <each file changed, with (new file) after new ones>
- Tool: <tool/agent name>
- Task: <1–2 sentence summary of the task>
- Review: TODO
```

Leave `Review: TODO` for the human to fill in after reviewing and testing the change. Where appropriate, add a top-of-file comment (`# AI-assisted: see AI-ATTRIBUTION.md` or `// AI-assisted: see AI-ATTRIBUTION.md`) in agent-written files.
