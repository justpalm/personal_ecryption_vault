# Encrypted Secrets Vault (Chrome Extension, MV3)

A local-first Chrome Manifest V3 extension that stores secrets encrypted at rest in `chrome.storage.local` using native Web Crypto (**PBKDF2-HMAC-SHA256** ≥ 600,000 iterations + **AES-256-GCM** with canonical AAD binding). Unlocked session keys stay in RAM-only `chrome.storage.session` (`TRUSTED_CONTEXTS`) and auto-lock via `chrome.alarms`, with zero host permissions or external crypto dependencies. *(Note: right-click context-menu capture is a deferred stub.)*

## How to Build & Use

1. **Install & build:**
   ```bash
   npm install
   npm run build
   ```
2. **Load in Chrome:** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/`.
3. **Use the vault:** Click the extension icon to create a vault (12+ char master password), unlock, add/search/reveal/copy secrets (15s clipboard clear), adjust auto-lock (1–60 min), rotate your master password, or export/import encrypted `VaultEnvelopeV1` JSON backups.

## Checks & Docs

- **Checks:** `npm test` · `npx tsc --noEmit` · `npm run lint`
- **Docs:** [SPEC.md](SPEC.md) · [THREAT-MODEL.md](THREAT-MODEL.md) · [VERIFICATION.md](VERIFICATION.md) · [FINAL-REPORT.md](FINAL-REPORT.md) · [AI-ATTRIBUTION.md](AI-ATTRIBUTION.md)


## Demo Video

Here's a link to a demo video showing off the extension!
https://1drv.ms/v/c/aef8543b2aa425b5/IQBI8K3UCm_eTZoa3A89WKTBAcfhcb4gUy32TqektywbdDA?e=mv2nQh



