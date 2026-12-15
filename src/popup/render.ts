// AI-assisted: see AI-ATTRIBUTION.md
import {
  MAX_AUTO_LOCK_MINUTES,
  MIN_AUTO_LOCK_MINUTES,
  MIN_MASTER_PASSWORD_LENGTH,
} from "../shared/constants";
import type { PopupController, PopupScreen, PopupState } from "./controller";
import { filterVaultItems, MASKED_SECRET_DISPLAY } from "./helpers";

function createButton(
  label: string,
  className: string,
  onClick: () => void,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function createField(
  labelText: string,
  inputEl: HTMLInputElement | HTMLTextAreaElement,
): HTMLDivElement {
  const wrapper = document.createElement("div");
  wrapper.className = "vault-field";

  const label = document.createElement("label");
  label.className = "vault-label";
  label.textContent = labelText;
  label.append(inputEl);

  wrapper.append(label);
  return wrapper;
}

function triggerJsonDownload(json: string): void {
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "encrypted-vault-backup.json";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function getScreenTitle(state: PopupState): string {
  switch (state.screen) {
    case "loading":
      return "Encrypted Secrets Vault";
    case "create":
      return "Create Vault";
    case "corrupted":
      return "Vault Recovery";
    case "locked":
      return "Unlock Vault";
    case "vault":
      return "Secrets Vault";
    case "item-form":
      return state.itemForm?.mode === "edit" ? "Edit Secret" : "Add Secret";
    case "settings":
      return "Settings";
  }
}

/**
 * Mounts the CSP-safe DOM renderer to #app and binds all interactions to PopupController.
 */
export function mountPopupApp(container: HTMLElement, controller: PopupController): () => void {
  let renderedScreen: PopupScreen | null = null;
  let alertSlot: HTMLDivElement | null = null;
  let headerTitleEl: HTMLHeadingElement | null = null;
  let headerBackBtn: HTMLButtonElement | null = null;
  let headerAddBtn: HTMLButtonElement | null = null;
  let headerSettingsBtn: HTMLButtonElement | null = null;
  let headerLockBtn: HTMLButtonElement | null = null;

  // Vault screen dynamic slots (preserved search input focus)
  let pendingClipSlot: HTMLDivElement | null = null;
  let clipboardSlot: HTMLDivElement | null = null;
  let itemsSlot: HTMLDivElement | null = null;
  let searchInputEl: HTMLInputElement | null = null;

  // Corrupted screen dynamic slots
  let corruptedActionsSlot: HTMLDivElement | null = null;
  let corruptedImportInput: HTMLTextAreaElement | null = null;

  // Settings screen dynamic slots
  let settingsExportSlot: HTMLDivElement | null = null;
  let settingsImportConfirmSlot: HTMLDivElement | null = null;
  let settingsImportInput: HTMLTextAreaElement | null = null;
  let autoLockInputEl: HTMLInputElement | null = null;

  const activityHandler = (): void => {
    controller.onUserActivity();
  };
  container.addEventListener("pointerdown", activityHandler);
  container.addEventListener("keydown", activityHandler);

  function renderAlert(state: PopupState): void {
    if (alertSlot === null) {
      return;
    }
    alertSlot.replaceChildren();
    if (state.error !== null) {
      const box = document.createElement("div");
      box.className = "vault-alert vault-alert--error";
      box.setAttribute("role", "alert");
      box.textContent = state.error;
      alertSlot.append(box);
      return;
    }
    if (state.notice !== null) {
      const box = document.createElement("div");
      box.className = "vault-alert vault-alert--notice";
      box.setAttribute("role", "status");
      box.textContent = state.notice;
      alertSlot.append(box);
    }
  }

  function updateBusyState(busy: boolean): void {
    const buttons = container.querySelectorAll("button[data-busy-lock='true']");
    for (const button of buttons) {
      if (button instanceof HTMLButtonElement) {
        button.disabled = busy;
      }
    }
  }

  function markBusyLock(button: HTMLButtonElement): HTMLButtonElement {
    button.setAttribute("data-busy-lock", "true");
    return button;
  }

  function buildShell(state: PopupState): HTMLDivElement {
    container.replaceChildren();

    const header = document.createElement("header");
    header.className = "vault-header";

    const left = document.createElement("div");
    left.className = "vault-header__left";

    headerBackBtn = createButton("Back", "vault-btn vault-btn--sm", () => {
      if (controller.getState().screen === "settings") {
        controller.closeSettings();
      } else {
        controller.cancelItemForm();
      }
    });
    headerTitleEl = document.createElement("h1");
    headerTitleEl.className = "vault-header__title";
    left.append(headerBackBtn, headerTitleEl);

    const actions = document.createElement("div");
    actions.className = "vault-header__actions";

    headerAddBtn = markBusyLock(
      createButton("+ Add", "vault-btn vault-btn--sm vault-btn--primary", () => {
        controller.openAddForm();
      }),
    );
    headerSettingsBtn = markBusyLock(
      createButton("Settings", "vault-btn vault-btn--sm", () => {
        void controller.openSettings();
      }),
    );
    headerLockBtn = markBusyLock(
      createButton("Lock", "vault-btn vault-btn--sm", () => {
        void controller.lock();
      }),
    );

    actions.append(headerAddBtn, headerSettingsBtn, headerLockBtn);
    header.append(left, actions);

    const body = document.createElement("div");
    body.className = "vault-body";

    alertSlot = document.createElement("div");
    body.append(alertSlot);

    container.append(header, body);
    updateHeaderVisibility(state);
    return body;
  }

  function updateHeaderVisibility(state: PopupState): void {
    if (headerTitleEl !== null) {
      headerTitleEl.textContent = getScreenTitle(state);
    }
    const isSubScreen = state.screen === "item-form" || state.screen === "settings";
    const isVaultScreen = state.screen === "vault";
    const isUnlocked = isVaultScreen || isSubScreen;

    headerBackBtn?.classList.toggle("vault-hidden", !isSubScreen);
    headerAddBtn?.classList.toggle("vault-hidden", !isVaultScreen);
    headerSettingsBtn?.classList.toggle("vault-hidden", !isVaultScreen);
    headerLockBtn?.classList.toggle("vault-hidden", !isUnlocked);
  }

  function buildCreateScreen(body: HTMLDivElement): void {
    const card = document.createElement("form");
    card.className = "vault-card";

    const intro = document.createElement("p");
    intro.className = "vault-muted";
    intro.textContent = `Set a strong master password (at least ${String(MIN_MASTER_PASSWORD_LENGTH)} characters). Everything is encrypted locally with PBKDF2-SHA256 and AES-256-GCM.`;

    const pwInput = document.createElement("input");
    pwInput.type = "password";
    pwInput.className = "vault-input";
    pwInput.autocomplete = "new-password";
    pwInput.placeholder = `Minimum ${String(MIN_MASTER_PASSWORD_LENGTH)} characters`;

    const confirmInput = document.createElement("input");
    confirmInput.type = "password";
    confirmInput.className = "vault-input";
    confirmInput.autocomplete = "new-password";
    confirmInput.placeholder = "Re-enter master password";

    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.className = "vault-btn vault-btn--primary vault-btn--full";
    submitBtn.textContent = "Create Vault";
    markBusyLock(submitBtn);

    card.addEventListener("submit", (event) => {
      event.preventDefault();
      const pw = pwInput.value;
      const confirmPw = confirmInput.value;
      void controller.createNewVault(pw, confirmPw).then(() => {
        if (controller.getState().screen === "vault") {
          pwInput.value = "";
          confirmInput.value = "";
        }
      });
    });

    card.append(
      intro,
      createField("Master Password", pwInput),
      createField("Confirm Master Password", confirmInput),
      submitBtn,
    );

    const restoreDetails = document.createElement("details");
    restoreDetails.className = "vault-card";

    const restoreSummary = document.createElement("summary");
    restoreSummary.className = "vault-label";
    restoreSummary.textContent = "Already have a backup? Import Encrypted Backup";

    const restoreTextarea = document.createElement("textarea");
    restoreTextarea.className = "vault-textarea vault-textarea--mono";
    restoreTextarea.placeholder = "Paste VaultEnvelopeV1 JSON...";

    const restoreBtn = markBusyLock(
      createButton("Import Backup", "vault-btn vault-btn--sm", () => {
        void controller.importBackup(restoreTextarea.value, false).then((ok) => {
          if (ok) {
            restoreTextarea.value = "";
          }
        });
      }),
    );

    const restoreActions = document.createElement("div");
    restoreActions.className = "vault-row vault-row--end";
    restoreActions.append(restoreBtn);

    restoreDetails.append(
      restoreSummary,
      createField("Encrypted Backup JSON", restoreTextarea),
      restoreActions,
    );

    body.append(card, restoreDetails);
  }

  function buildCorruptedScreen(body: HTMLDivElement, state: PopupState): void {
    const warnCard = document.createElement("div");
    warnCard.className = "vault-card";

    const heading = document.createElement("h2");
    heading.className = "vault-card__title";
    heading.textContent = "Stored Vault Data Is Corrupted";

    const detail = document.createElement("p");
    detail.className = "vault-muted";
    detail.textContent = state.corruptedDetail ?? "The stored VaultEnvelopeV1 failed validation.";

    corruptedActionsSlot = document.createElement("div");
    corruptedActionsSlot.className = "vault-field";

    warnCard.append(heading, detail, corruptedActionsSlot);
    body.append(warnCard);
    renderCorruptedActions(state);
  }

  function renderCorruptedActions(state: PopupState): void {
    if (corruptedActionsSlot === null) {
      return;
    }
    corruptedActionsSlot.replaceChildren();

    if (state.corruptedConfirmReset) {
      const box = document.createElement("div");
      box.className = "vault-card";

      const msg = document.createElement("p");
      msg.className = "vault-inline-confirm__text";
      msg.textContent = "Resetting permanently deletes the corrupted vault. Enter a new master password:";

      const pwInput = document.createElement("input");
      pwInput.type = "password";
      pwInput.className = "vault-input";
      pwInput.placeholder = `New password (min ${String(MIN_MASTER_PASSWORD_LENGTH)} chars)`;

      const confirmInput = document.createElement("input");
      confirmInput.type = "password";
      confirmInput.className = "vault-input";
      confirmInput.placeholder = "Confirm new password";

      const row = document.createElement("div");
      row.className = "vault-row vault-row--end";

      const cancelBtn = createButton("Cancel", "vault-btn vault-btn--sm", () => {
        controller.cancelCorruptedReset();
      });
      const confirmBtn = markBusyLock(
        createButton("Overwrite & Reset", "vault-btn vault-btn--sm vault-btn--danger-solid", () => {
          void controller.createNewVault(pwInput.value, confirmInput.value);
        }),
      );
      row.append(cancelBtn, confirmBtn);
      box.append(
        msg,
        createField("New Master Password", pwInput),
        createField("Confirm New Master Password", confirmInput),
        row,
      );
      corruptedActionsSlot.append(box);
      return;
    }

    if (state.corruptedImportOpen) {
      const box = document.createElement("div");
      box.className = "vault-card";

      if (corruptedImportInput === null) {
        corruptedImportInput = document.createElement("textarea");
        corruptedImportInput.className = "vault-textarea vault-textarea--mono";
        corruptedImportInput.placeholder = "Paste VaultEnvelopeV1 JSON backup here...";
      }

      const row = document.createElement("div");
      row.className = "vault-row vault-row--end";

      const cancelBtn = createButton("Cancel", "vault-btn vault-btn--sm", () => {
        controller.toggleCorruptedImport(false);
      });
      const importBtn = markBusyLock(
        createButton("Overwrite & Import", "vault-btn vault-btn--sm vault-btn--primary", () => {
          const raw = corruptedImportInput?.value ?? "";
          void controller.importBackup(raw, true).then((ok) => {
            if (ok && corruptedImportInput !== null) {
              corruptedImportInput.value = "";
            }
          });
        }),
      );
      row.append(cancelBtn, importBtn);
      box.append(createField("Encrypted Backup JSON", corruptedImportInput), row);
      corruptedActionsSlot.append(box);
      return;
    }

    const row = document.createElement("div");
    row.className = "vault-row";

    const resetBtn = markBusyLock(
      createButton("Reset & Create New Vault", "vault-btn vault-btn--danger", () => {
        controller.requestCorruptedReset();
      }),
    );
    const importBtn = markBusyLock(
      createButton("Import Encrypted Backup", "vault-btn vault-btn--primary", () => {
        controller.toggleCorruptedImport(true);
      }),
    );
    row.append(importBtn, resetBtn);
    corruptedActionsSlot.append(row);
  }

  function buildLockedScreen(body: HTMLDivElement): void {
    const form = document.createElement("form");
    form.className = "vault-card";

    const info = document.createElement("p");
    info.className = "vault-muted";
    info.textContent = "Vault is locked. Enter your master password to decrypt your secrets.";

    const pwInput = document.createElement("input");
    pwInput.type = "password";
    pwInput.className = "vault-input";
    pwInput.autocomplete = "current-password";
    pwInput.placeholder = "Master password";

    const unlockBtn = document.createElement("button");
    unlockBtn.type = "submit";
    unlockBtn.className = "vault-btn vault-btn--primary vault-btn--full";
    unlockBtn.textContent = "Unlock Vault";
    markBusyLock(unlockBtn);

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const pw = pwInput.value;
      void controller.unlock(pw).then(() => {
        if (controller.getState().screen === "vault") {
          pwInput.value = "";
        }
      });
    });

    form.append(info, createField("Master Password", pwInput), unlockBtn);
    body.append(form);
  }

  function buildVaultScreen(body: HTMLDivElement, state: PopupState): void {
    pendingClipSlot = document.createElement("div");
    clipboardSlot = document.createElement("div");

    searchInputEl = document.createElement("input");
    searchInputEl.type = "search";
    searchInputEl.className = "vault-input";
    searchInputEl.placeholder = "Search titles, notes, or URLs...";
    searchInputEl.value = state.searchQuery;
    searchInputEl.addEventListener("input", () => {
      controller.setSearchQuery(searchInputEl?.value ?? "");
    });

    itemsSlot = document.createElement("div");
    itemsSlot.className = "vault-field";

    body.append(pendingClipSlot, clipboardSlot, searchInputEl, itemsSlot);
    renderVaultDynamicSlots(state);
  }

  function renderVaultDynamicSlots(state: PopupState): void {
    if (pendingClipSlot !== null) {
      pendingClipSlot.replaceChildren();
      if (state.pendingClip !== null) {
        const banner = document.createElement("div");
        banner.className = "vault-alert vault-alert--warning vault-field";

        const heading = document.createElement("strong");
        heading.textContent = "Pending right-click selection (RAM-only)";

        const preview = document.createElement("div");
        preview.className = "vault-muted";
        const sourceLabel = state.pendingClip.title ?? state.pendingClip.sourceUrl ?? "Web selection";
        preview.textContent = `Source: ${sourceLabel} (${String(state.pendingClip.text.length)} chars)`;

        const row = document.createElement("div");
        row.className = "vault-row";

        const saveBtn = markBusyLock(
          createButton("Save to Vault", "vault-btn vault-btn--sm vault-btn--primary", () => {
            controller.startSavePendingClip();
          }),
        );
        const discardBtn = markBusyLock(
          createButton("Discard", "vault-btn vault-btn--sm", () => {
            void controller.discardPendingClip();
          }),
        );
        row.append(saveBtn, discardBtn);
        banner.append(heading, preview, row);
        pendingClipSlot.append(banner);
      }
    }

    if (clipboardSlot !== null) {
      clipboardSlot.replaceChildren();
      if (state.clipboardBanner !== null) {
        const banner = document.createElement("div");
        banner.className = "vault-alert vault-alert--warning vault-field";

        const text = document.createElement("span");
        text.textContent = `${state.clipboardBanner.statusMessage} Auto-clearing in ${String(state.clipboardBanner.remainingSeconds)}s (while popup remains open).`;

        const row = document.createElement("div");
        row.className = "vault-row vault-row--end";
        row.append(
          createButton("Clear now", "vault-btn vault-btn--sm", () => {
            void controller.clearClipboardNow(false);
          }),
        );

        banner.append(text, row);
        clipboardSlot.append(banner);
      }
    }

    if (itemsSlot !== null) {
      itemsSlot.replaceChildren();
      const filtered = filterVaultItems(state.items, state.searchQuery);

      if (state.items.length === 0) {
        const empty = document.createElement("p");
        empty.className = "vault-empty";
        empty.textContent = "No secrets stored yet. Click + Add to save your first secret.";
        itemsSlot.append(empty);
        return;
      }

      if (filtered.length === 0) {
        const empty = document.createElement("p");
        empty.className = "vault-empty";
        empty.textContent = "No secrets match your search.";
        itemsSlot.append(empty);
        return;
      }

      for (const item of filtered) {
        const card = document.createElement("article");
        card.className = "vault-card";

        const titleEl = document.createElement("h2");
        titleEl.className = "vault-card__title";
        titleEl.textContent = item.title;

        const secretBox = document.createElement("div");
        secretBox.className = "vault-secret-preview";
        const isRevealed = state.revealedItemId === item.id;
        secretBox.textContent = isRevealed ? item.secret : MASKED_SECRET_DISPLAY;

        card.append(titleEl, secretBox);

        if (item.notes !== undefined && item.notes.length > 0) {
          const notesEl = document.createElement("div");
          notesEl.className = "vault-item-meta";
          notesEl.textContent = item.notes;
          card.append(notesEl);
        }

        if (item.sourceUrl !== undefined && item.sourceUrl.length > 0) {
          const urlEl = document.createElement("div");
          urlEl.className = "vault-item-meta";
          urlEl.textContent = `Source: ${item.sourceUrl}`;
          card.append(urlEl);
        }

        const actionsRow = document.createElement("div");
        actionsRow.className = "vault-row";

        if (state.confirmDeleteId === item.id) {
          const confirmWrap = document.createElement("div");
          confirmWrap.className = "vault-inline-confirm";

          const confirmLabel = document.createElement("span");
          confirmLabel.className = "vault-inline-confirm__text";
          confirmLabel.textContent = "Delete permanently?";

          const confirmButtons = document.createElement("div");
          confirmButtons.className = "vault-row";
          confirmButtons.append(
            createButton("Cancel", "vault-btn vault-btn--sm", () => {
              controller.cancelDeleteItem();
            }),
            markBusyLock(
              createButton("Confirm", "vault-btn vault-btn--sm vault-btn--danger-solid", () => {
                void controller.confirmDeleteItem(item.id);
              }),
            ),
          );
          confirmWrap.append(confirmLabel, confirmButtons);
          actionsRow.append(confirmWrap);
        } else {
          const revealBtn = createButton(
            isRevealed ? "Hide" : "Reveal",
            "vault-btn vault-btn--sm",
            () => {
              controller.toggleReveal(item.id);
            },
          );
          const copyBtn = createButton("Copy", "vault-btn vault-btn--sm", () => {
            void controller.copySecret(item.id);
          });
          const editBtn = markBusyLock(
            createButton("Edit", "vault-btn vault-btn--sm", () => {
              controller.openEditForm(item.id);
            }),
          );
          const deleteBtn = markBusyLock(
            createButton("Delete", "vault-btn vault-btn--sm vault-btn--danger", () => {
              controller.requestDeleteItem(item.id);
            }),
          );

          actionsRow.append(revealBtn, copyBtn, editBtn, deleteBtn);
        }

        card.append(actionsRow);
        itemsSlot.append(card);
      }
    }
  }

  function buildItemFormScreen(body: HTMLDivElement, state: PopupState): void {
    const formState = state.itemForm;
    if (formState === null) {
      return;
    }

    const form = document.createElement("form");
    form.className = "vault-card";

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "vault-input";
    titleInput.placeholder = "e.g., GitHub Token";
    titleInput.value = formState.title;

    const secretInput = document.createElement("input");
    secretInput.type = "password";
    secretInput.className = "vault-input vault-input--mono";
    secretInput.placeholder = "Secret value";
    secretInput.value = formState.secret;

    const toggleSecretBtn = createButton("Show", "vault-btn vault-btn--sm", () => {
      const showing = secretInput.type === "text";
      secretInput.type = showing ? "password" : "text";
      toggleSecretBtn.textContent = showing ? "Show" : "Hide";
    });

    const secretRow = document.createElement("div");
    secretRow.className = "vault-row";
    secretRow.append(secretInput, toggleSecretBtn);

    const secretLabelWrap = document.createElement("div");
    secretLabelWrap.className = "vault-field";
    const secretLabel = document.createElement("label");
    secretLabel.className = "vault-label";
    secretLabel.textContent = "Secret *";
    secretLabelWrap.append(secretLabel, secretRow);

    const notesInput = document.createElement("textarea");
    notesInput.className = "vault-textarea";
    notesInput.placeholder = "Optional notes";
    notesInput.value = formState.notes;

    const urlInput = document.createElement("input");
    urlInput.type = "text";
    urlInput.className = "vault-input";
    urlInput.placeholder = "Optional source URL (https://...)";
    urlInput.value = formState.sourceUrl;

    const actions = document.createElement("div");
    actions.className = "vault-row vault-row--end";

    const cancelBtn = createButton("Cancel", "vault-btn", () => {
      controller.cancelItemForm();
    });
    const saveBtn = document.createElement("button");
    saveBtn.type = "submit";
    saveBtn.className = "vault-btn vault-btn--primary";
    saveBtn.textContent = formState.mode === "edit" ? "Update Secret" : "Save Secret";
    markBusyLock(saveBtn);

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void controller.submitItemForm({
        title: titleInput.value,
        secret: secretInput.value,
        notes: notesInput.value,
        sourceUrl: urlInput.value,
      });
    });

    actions.append(cancelBtn, saveBtn);
    form.append(
      createField("Title *", titleInput),
      secretLabelWrap,
      createField("Notes", notesInput),
      createField("Source URL", urlInput),
      actions,
    );
    body.append(form);
  }

  function buildSettingsScreen(body: HTMLDivElement, state: PopupState): void {
    // 1. Auto-lock timeout
    const lockCard = document.createElement("form");
    lockCard.className = "vault-card";

    const lockTitle = document.createElement("h2");
    lockTitle.className = "vault-card__title";
    lockTitle.textContent = "Auto-Lock Timeout";

    autoLockInputEl = document.createElement("input");
    autoLockInputEl.type = "number";
    autoLockInputEl.min = String(MIN_AUTO_LOCK_MINUTES);
    autoLockInputEl.max = String(MAX_AUTO_LOCK_MINUTES);
    autoLockInputEl.className = "vault-input vault-number-input";
    autoLockInputEl.value = String(state.settings.autoLockMinutes);

    const rangeNote = document.createElement("span");
    rangeNote.className = "vault-muted";
    rangeNote.textContent = `minutes (${String(MIN_AUTO_LOCK_MINUTES)}–${String(MAX_AUTO_LOCK_MINUTES)})`;

    const saveLockBtn = document.createElement("button");
    saveLockBtn.type = "submit";
    saveLockBtn.className = "vault-btn vault-btn--sm vault-btn--primary";
    saveLockBtn.textContent = "Save";
    markBusyLock(saveLockBtn);

    const lockRow = document.createElement("div");
    lockRow.className = "vault-row";
    lockRow.append(autoLockInputEl, rangeNote, saveLockBtn);

    lockCard.addEventListener("submit", (event) => {
      event.preventDefault();
      void controller.saveAutoLockMinutes(autoLockInputEl?.value ?? "");
    });

    lockCard.append(lockTitle, lockRow);

    // 2. Change master password
    const pwCard = document.createElement("form");
    pwCard.className = "vault-card";

    const pwTitle = document.createElement("h2");
    pwTitle.className = "vault-card__title";
    pwTitle.textContent = "Change Master Password";

    const currentPwInput = document.createElement("input");
    currentPwInput.type = "password";
    currentPwInput.className = "vault-input";
    currentPwInput.autocomplete = "current-password";
    currentPwInput.placeholder = "Current master password";

    const newPwInput = document.createElement("input");
    newPwInput.type = "password";
    newPwInput.className = "vault-input";
    newPwInput.autocomplete = "new-password";
    newPwInput.placeholder = `New password (min ${String(MIN_MASTER_PASSWORD_LENGTH)} chars)`;

    const confirmPwInput = document.createElement("input");
    confirmPwInput.type = "password";
    confirmPwInput.className = "vault-input";
    confirmPwInput.autocomplete = "new-password";
    confirmPwInput.placeholder = "Confirm new master password";

    const updatePwBtn = document.createElement("button");
    updatePwBtn.type = "submit";
    updatePwBtn.className = "vault-btn vault-btn--primary";
    updatePwBtn.textContent = "Update Master Password";
    markBusyLock(updatePwBtn);

    pwCard.addEventListener("submit", (event) => {
      event.preventDefault();
      void controller
        .updateMasterPassword(currentPwInput.value, newPwInput.value, confirmPwInput.value)
        .then((ok) => {
          if (ok) {
            currentPwInput.value = "";
            newPwInput.value = "";
            confirmPwInput.value = "";
          }
        });
    });

    pwCard.append(
      pwTitle,
      createField("Current Password", currentPwInput),
      createField("New Password", newPwInput),
      createField("Confirm New Password", confirmPwInput),
      updatePwBtn,
    );

    // 3. Encrypted Backup Export / Import
    const backupCard = document.createElement("div");
    backupCard.className = "vault-card";

    const backupTitle = document.createElement("h2");
    backupTitle.className = "vault-card__title";
    backupTitle.textContent = "Encrypted Backup (VaultEnvelopeV1)";

    const backupInfo = document.createElement("p");
    backupInfo.className = "vault-muted";
    backupInfo.textContent =
      "Exports encrypted JSON only (never plaintext). Importing replaces the stored vault and locks the active session.";

    const exportRow = document.createElement("div");
    exportRow.className = "vault-row";

    const downloadBtn = markBusyLock(
      createButton("Download .json", "vault-btn vault-btn--sm", () => {
        void controller.exportBackup().then((json) => {
          if (json !== null) {
            triggerJsonDownload(json);
          }
        });
      }),
    );

    const exportPreviewBtn = markBusyLock(
      createButton("Show / Copy JSON", "vault-btn vault-btn--sm", () => {
        void controller.exportBackup().then((json) => {
          if (json !== null) {
            void controller.copyExportedBackup();
          }
        });
      }),
    );

    exportRow.append(downloadBtn, exportPreviewBtn);

    settingsExportSlot = document.createElement("div");

    settingsImportInput = document.createElement("textarea");
    settingsImportInput.className = "vault-textarea vault-textarea--mono";
    settingsImportInput.placeholder = "Paste VaultEnvelopeV1 JSON to import...";

    settingsImportConfirmSlot = document.createElement("div");

    backupCard.append(
      backupTitle,
      backupInfo,
      exportRow,
      settingsExportSlot,
      createField("Import Encrypted Backup JSON", settingsImportInput),
      settingsImportConfirmSlot,
    );

    body.append(lockCard, pwCard, backupCard);
    renderSettingsDynamicSlots(state);
  }

  function renderSettingsDynamicSlots(state: PopupState): void {
    if (
      autoLockInputEl !== null &&
      document.activeElement !== autoLockInputEl
    ) {
      autoLockInputEl.value = String(state.settings.autoLockMinutes);
    }

    if (settingsExportSlot !== null) {
      settingsExportSlot.replaceChildren();
      if (state.settings.exportedJson !== null) {
        const preview = document.createElement("textarea");
        preview.className = "vault-textarea vault-textarea--mono";
        preview.readOnly = true;
        preview.value = state.settings.exportedJson;
        settingsExportSlot.append(preview);
      }
    }

    if (settingsImportConfirmSlot !== null) {
      settingsImportConfirmSlot.replaceChildren();
      if (state.settings.confirmImportOverwrite) {
        const box = document.createElement("div");
        box.className = "vault-alert vault-alert--warning vault-field";

        const msg = document.createElement("span");
        msg.textContent =
          "Overwrite your existing vault with this backup? Active session will be locked.";

        const row = document.createElement("div");
        row.className = "vault-row vault-row--end";
        row.append(
          createButton("Cancel", "vault-btn vault-btn--sm", () => {
            controller.cancelImportOverwrite();
          }),
          markBusyLock(
            createButton("Confirm Overwrite & Import", "vault-btn vault-btn--sm vault-btn--danger-solid", () => {
              const raw = settingsImportInput?.value ?? "";
              void controller.importBackup(raw, true).then((ok) => {
                if (ok && settingsImportInput !== null) {
                  settingsImportInput.value = "";
                }
              });
            }),
          ),
        );
        box.append(msg, row);
        settingsImportConfirmSlot.append(box);
      } else {
        const row = document.createElement("div");
        row.className = "vault-row vault-row--end";
        row.append(
          markBusyLock(
            createButton("Import Backup", "vault-btn vault-btn--sm vault-btn--primary", () => {
              const raw = settingsImportInput?.value ?? "";
              void controller.importBackup(raw, false);
            }),
          ),
        );
        settingsImportConfirmSlot.append(row);
      }
    }
  }

  function render(state: PopupState): void {
    if (state.screen !== renderedScreen) {
      renderedScreen = state.screen;
      pendingClipSlot = null;
      clipboardSlot = null;
      itemsSlot = null;
      searchInputEl = null;
      corruptedActionsSlot = null;
      corruptedImportInput = null;
      settingsExportSlot = null;
      settingsImportConfirmSlot = null;
      settingsImportInput = null;
      autoLockInputEl = null;

      const body = buildShell(state);
      if (state.screen === "loading") {
        const p = document.createElement("p");
        p.className = "vault-muted";
        p.textContent = "Loading vault status...";
        body.append(p);
      } else if (state.screen === "create") {
        buildCreateScreen(body);
      } else if (state.screen === "corrupted") {
        buildCorruptedScreen(body, state);
      } else if (state.screen === "locked") {
        buildLockedScreen(body);
      } else if (state.screen === "vault") {
        buildVaultScreen(body, state);
      } else if (state.screen === "item-form") {
        buildItemFormScreen(body, state);
      } else {
        buildSettingsScreen(body, state);
      }
    } else {
      updateHeaderVisibility(state);
      if (state.screen === "corrupted") {
        renderCorruptedActions(state);
      } else if (state.screen === "vault") {
        renderVaultDynamicSlots(state);
      } else if (state.screen === "settings") {
        renderSettingsDynamicSlots(state);
      }
    }

    renderAlert(state);
    updateBusyState(state.busy);
  }

  const unsubscribe = controller.subscribe(render);
  return () => {
    unsubscribe();
    container.removeEventListener("pointerdown", activityHandler);
    container.removeEventListener("keydown", activityHandler);
    controller.dispose();
  };
}
