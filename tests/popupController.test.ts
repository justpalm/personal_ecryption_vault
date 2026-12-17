// AI-assisted: see AI-ATTRIBUTION.md
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  VaultDecryptionError,
  type VaultDataV1,
  type VaultEnvelopeV1,
  type VaultItemV1,
} from "../src/crypto/index";
import {
  PopupController,
  type ClipboardLike,
  type TimerApiLike,
  type VaultApiLike,
} from "../src/popup/controller";
import {
  filterVaultItems,
  parseAutoLockMinutesInput,
  validateEditItemForm,
  validateNewItemForm,
  validateNewMasterPasswordInput,
} from "../src/popup/helpers";
import {
  CLIPBOARD_AUTO_CLEAR_SECONDS,
  SESSION_PENDING_CLIP_KEY,
  SESSION_VAULT_KEY,
  TOUCH_AUTO_LOCK_THROTTLE_MS,
} from "../src/shared/constants";
import {
  type PendingClip,
  VaultAlreadyExistsError,
  VaultLockedError,
  type VaultStatus,
} from "../src/vault/index";

function makeItem(overrides: Partial<VaultItemV1> = {}): VaultItemV1 {
  return {
    id: "item-1",
    title: "GitHub Token",
    secret: "ghp_super_secret_123",
    createdAt: "2026-12-14T10:00:00.000Z",
    updatedAt: "2026-12-14T10:00:00.000Z",
    ...overrides,
  };
}

function makeEnvelope(): VaultEnvelopeV1 {
  return {
    version: 1,
    kdf: {
      name: "PBKDF2-SHA256",
      iterations: 600_000,
      salt: "AAAAAAAAAAAAAAAAAAAAAA==",
    },
    cipher: {
      name: "AES-256-GCM",
      iv: "AAAAAAAAAAAAAAAA",
    },
    ciphertext: "AAAAAAAAAAAAAAAAAAAAAA==",
  };
}

function createFakeTimers(): {
  timers: TimerApiLike;
  tick: (steps?: number) => void;
  activeCount: () => number;
} {
  let nextId = 1;
  const callbacks = new Map<number, () => void>();
  return {
    timers: {
      setInterval: (cb) => {
        const id = nextId;
        nextId += 1;
        callbacks.set(id, cb);
        return id;
      },
      clearInterval: (id) => {
        callbacks.delete(id as number);
      },
    },
    tick: (steps = 1) => {
      for (let i = 0; i < steps; i += 1) {
        for (const cb of [...callbacks.values()]) {
          cb();
        }
      }
    },
    activeCount: () => callbacks.size,
  };
}

function createMockHarness(initialStatus: VaultStatus = { state: "locked", hasPendingClip: false }): {
  controller: PopupController;
  vault: VaultApiLike;
  clipboardWrites: string[];
  ticks: (steps?: number) => void;
  activeTimers: () => number;
  advanceNow: (ms: number) => void;
  setStatus: (status: VaultStatus) => void;
  setItems: (items: VaultItemV1[]) => void;
  setPendingClip: (clip: PendingClip | null) => void;
} {
  let status = initialStatus;
  let items: VaultItemV1[] = [];
  let pendingClip: PendingClip | null = null;
  let autoLockMinutes = 5;
  let nowMs = 1_700_000_000_000;
  const clipboardWrites: string[] = [];
  const fakeTimers = createFakeTimers();

  const clipboard: ClipboardLike = {
    writeText: vi.fn<ClipboardLike["writeText"]>(async (text) => {
      await Promise.resolve();
      clipboardWrites.push(text);
    }),
  };

  const makeData = (): VaultDataV1 => ({
    version: 1,
    updatedAt: new Date(nowMs).toISOString(),
    items: [...items],
  });

  const vault: VaultApiLike = {
    initializeVaultRuntime: vi.fn<VaultApiLike["initializeVaultRuntime"]>(async () => {
      await Promise.resolve();
    }),
    getVaultStatus: vi.fn<VaultApiLike["getVaultStatus"]>(async () => {
      await Promise.resolve();
      return status;
    }),
    createVault: vi.fn<VaultApiLike["createVault"]>(async (_pw, options) => {
      await Promise.resolve();
      if (status.state === "corrupted" && options?.overwriteCorrupted !== true) {
        throw new VaultAlreadyExistsError("Explicit reset required.");
      }
      items = [];
      status = {
        state: "unlocked",
        expiresAt: nowMs + autoLockMinutes * 60_000,
        hasPendingClip: pendingClip !== null,
      };
      return makeData();
    }),
    unlockVault: vi.fn<VaultApiLike["unlockVault"]>(async (pw) => {
      await Promise.resolve();
      if (pw !== "correct-master-pass-123") {
        throw new VaultDecryptionError("Bad password");
      }
      status = {
        state: "unlocked",
        expiresAt: nowMs + autoLockMinutes * 60_000,
        hasPendingClip: pendingClip !== null,
      };
      return makeData();
    }),
    lockVault: vi.fn<VaultApiLike["lockVault"]>(async () => {
      await Promise.resolve();
      pendingClip = null;
      status = { state: "locked", hasPendingClip: false };
    }),
    touchAutoLock: vi.fn<VaultApiLike["touchAutoLock"]>(async () => {
      await Promise.resolve();
      return status.state === "unlocked";
    }),
    loadVaultData: vi.fn<VaultApiLike["loadVaultData"]>(async () => {
      await Promise.resolve();
      if (status.state !== "unlocked") {
        throw new VaultLockedError("Vault is locked.");
      }
      return makeData();
    }),
    addVaultItem: vi.fn<VaultApiLike["addVaultItem"]>(async (input) => {
      await Promise.resolve();
      const newItem: VaultItemV1 = {
        id: `item-${String(items.length + 1)}`,
        title: input.title,
        secret: input.secret,
        createdAt: new Date(nowMs).toISOString(),
        updatedAt: new Date(nowMs).toISOString(),
      };
      if (input.notes !== undefined) {
        newItem.notes = input.notes;
      }
      if (input.sourceUrl !== undefined) {
        newItem.sourceUrl = input.sourceUrl;
      }
      items = [...items, newItem];
      return { data: makeData(), item: newItem };
    }),
    updateVaultItem: vi.fn<VaultApiLike["updateVaultItem"]>(async (id, patch) => {
      await Promise.resolve();
      const idx = items.findIndex((entry) => entry.id === id);
      const existing = items[idx];
      if (existing === undefined) {
        throw new Error("Item not found");
      }
      const updated: VaultItemV1 = {
        ...existing,
        title: patch.title ?? existing.title,
        secret: patch.secret ?? existing.secret,
        updatedAt: new Date(nowMs + 1000).toISOString(),
      };
      if (patch.notes === null) {
        delete updated.notes;
      } else if (patch.notes !== undefined) {
        updated.notes = patch.notes;
      }
      if (patch.sourceUrl === null) {
        delete updated.sourceUrl;
      } else if (patch.sourceUrl !== undefined) {
        updated.sourceUrl = patch.sourceUrl;
      }
      items = items.map((entry) => (entry.id === id ? updated : entry));
      return { data: makeData(), item: updated };
    }),
    deleteVaultItem: vi.fn<VaultApiLike["deleteVaultItem"]>(async (id) => {
      await Promise.resolve();
      items = items.filter((entry) => entry.id !== id);
      return makeData();
    }),
    changeMasterPassword: vi.fn<VaultApiLike["changeMasterPassword"]>(async (currentPw) => {
      await Promise.resolve();
      if (currentPw !== "correct-master-pass-123") {
        throw new VaultDecryptionError("Wrong current password");
      }
    }),
    getAutoLockMinutes: vi.fn<VaultApiLike["getAutoLockMinutes"]>(async () => {
      await Promise.resolve();
      return autoLockMinutes;
    }),
    setAutoLockMinutes: vi.fn<VaultApiLike["setAutoLockMinutes"]>(async (minutes) => {
      await Promise.resolve();
      autoLockMinutes = minutes;
      return autoLockMinutes;
    }),
    exportEncryptedVault: vi.fn<VaultApiLike["exportEncryptedVault"]>(async () => {
      await Promise.resolve();
      return JSON.stringify(makeEnvelope(), null, 2);
    }),
    importEncryptedVault: vi.fn<VaultApiLike["importEncryptedVault"]>(async (_json, options) => {
      await Promise.resolve();
      if (
        (status.state === "locked" || status.state === "unlocked" || status.state === "corrupted") &&
        options?.overwrite !== true
      ) {
        throw new VaultAlreadyExistsError("Overwrite required");
      }
      status = { state: "locked", hasPendingClip: false };
      pendingClip = null;
      return makeEnvelope();
    }),
    getPendingClip: vi.fn<VaultApiLike["getPendingClip"]>(async () => {
      await Promise.resolve();
      return pendingClip;
    }),
    clearPendingClip: vi.fn<VaultApiLike["clearPendingClip"]>(async () => {
      await Promise.resolve();
      pendingClip = null;
    }),
  };

  const controller = new PopupController({
    vault,
    clipboard,
    timers: fakeTimers.timers,
    now: () => nowMs,
  });

  return {
    controller,
    vault,
    clipboardWrites,
    ticks: fakeTimers.tick,
    activeTimers: fakeTimers.activeCount,
    advanceNow: (ms: number) => {
      nowMs += ms;
    },
    setStatus: (next: VaultStatus) => {
      status = next;
    },
    setItems: (next: VaultItemV1[]) => {
      items = next;
    },
    setPendingClip: (next: PendingClip | null) => {
      pendingClip = next;
    },
  };
}

describe("Popup helpers (src/popup/helpers.ts)", () => {
  it("validates master password policy and confirmation match", () => {
    expect(validateNewMasterPasswordInput("   ", "   ").ok).toBe(false);
    expect(validateNewMasterPasswordInput("short-pass", "short-pass").ok).toBe(false);
    expect(validateNewMasterPasswordInput("a".repeat(1025), "a".repeat(1025)).ok).toBe(false);
    expect(validateNewMasterPasswordInput("long-valid-pass-1", "long-valid-pass-2").ok).toBe(false);
    expect(validateNewMasterPasswordInput("long-valid-pass-1", "long-valid-pass-1")).toEqual({
      ok: true,
      value: "long-valid-pass-1",
    });
  });

  it("validates add/edit item inputs without trimming secret values", () => {
    expect(validateNewItemForm({ title: "  ", secret: "abc", notes: "", sourceUrl: "" }).ok).toBe(false);
    expect(validateNewItemForm({ title: "Key", secret: "", notes: "", sourceUrl: "" }).ok).toBe(false);

    const added = validateNewItemForm({
      title: "  API Key  ",
      secret: "  keep-spaces  ",
      notes: "  prod  ",
      sourceUrl: " ",
    });
    expect(added).toEqual({
      ok: true,
      value: {
        title: "API Key",
        secret: "  keep-spaces  ",
        notes: "prod",
      },
    });

    const edited = validateEditItemForm({
      title: "API Key",
      secret: "new-secret",
      notes: "",
      sourceUrl: "   ",
    });
    expect(edited).toEqual({
      ok: true,
      value: {
        title: "API Key",
        secret: "new-secret",
        notes: null,
        sourceUrl: null,
      },
    });
  });

  it("filters items by metadata only and never matches secret values", () => {
    const items = [
      makeItem({ id: "1", title: "Alpha", secret: "hidden-xyz-token", notes: "first", updatedAt: "2026-12-14T09:00:00.000Z" }),
      makeItem({ id: "2", title: "Beta", secret: "other", sourceUrl: "https://github.com/org", updatedAt: "2026-12-14T11:00:00.000Z" }),
    ];

    expect(filterVaultItems(items, "").map((x) => x.id)).toEqual(["2", "1"]);
    expect(filterVaultItems(items, "github").map((x) => x.id)).toEqual(["2"]);
    expect(filterVaultItems(items, "hidden-xyz-token")).toEqual([]);
  });

  it("bounds-checks autoLockMinutes inputs", () => {
    expect(parseAutoLockMinutesInput("0").ok).toBe(false);
    expect(parseAutoLockMinutesInput("61").ok).toBe(false);
    expect(parseAutoLockMinutesInput("5.5").ok).toBe(false);
    expect(parseAutoLockMinutesInput("15")).toEqual({ ok: true, value: 15 });
  });
});

describe("PopupController state machine (src/popup/controller.ts)", () => {
  it("handles uninitialized vault creation and transitions to unlocked vault", async () => {
    const { controller } = createMockHarness({ state: "uninitialized", hasPendingClip: false });
    await controller.initialize();
    expect(controller.getState().screen).toBe("create");

    await controller.createNewVault("short", "short");
    expect(controller.getState().screen).toBe("create");
    expect(controller.getState().error).toContain("12");

    await controller.createNewVault("correct-master-pass-123", "correct-master-pass-123");
    expect(controller.getState().screen).toBe("vault");
    expect(controller.getState().items).toEqual([]);
  });

  it("handles corrupted vault recovery via explicit reset confirmation or encrypted import", async () => {
    const { controller } = createMockHarness({
      state: "corrupted",
      error: "Invalid JSON",
      hasPendingClip: false,
    });
    await controller.initialize();
    expect(controller.getState().screen).toBe("corrupted");
    expect(controller.getState().corruptedDetail).toBe("Invalid JSON");

    // Must explicitly confirm reset first
    await controller.createNewVault("correct-master-pass-123", "correct-master-pass-123");
    expect(controller.getState().screen).toBe("corrupted");
    expect(controller.getState().error).toContain("confirm");

    controller.requestCorruptedReset();
    await controller.createNewVault("correct-master-pass-123", "correct-master-pass-123");
    expect(controller.getState().screen).toBe("vault");

    // Corrupted import path
    const h2 = createMockHarness({
      state: "corrupted",
      error: "Tampered",
      hasPendingClip: false,
    });
    await h2.controller.initialize();
    const ok = await h2.controller.importBackup(JSON.stringify(makeEnvelope()), true);
    expect(ok).toBe(true);
    expect(h2.controller.getState().screen).toBe("locked");
  });

  it("handles unlock error feedback, reveal one-at-a-time, CRUD, and inline delete confirm", async () => {
    const harness = createMockHarness({ state: "locked", hasPendingClip: false });
    harness.setItems([
      makeItem({ id: "a", title: "Item A", secret: "secret-a", updatedAt: "2026-12-14T10:00:00.000Z" }),
      makeItem({ id: "b", title: "Item B", secret: "secret-b", updatedAt: "2026-12-14T10:01:00.000Z" }),
    ]);
    await harness.controller.initialize();
    expect(harness.controller.getState().screen).toBe("locked");

    await harness.controller.unlock("wrong-password");
    expect(harness.controller.getState().screen).toBe("locked");
    expect(harness.controller.getState().error).toBe("Incorrect master password.");
    expect(harness.controller.getState().items).toEqual([]);

    await harness.controller.unlock("correct-master-pass-123");
    expect(harness.controller.getState().screen).toBe("vault");
    expect(harness.controller.getState().items).toHaveLength(2);

    // Reveal one at a time
    harness.controller.toggleReveal("a");
    expect(harness.controller.getState().revealedItemId).toBe("a");
    harness.controller.toggleReveal("b");
    expect(harness.controller.getState().revealedItemId).toBe("b");

    // Add item
    harness.controller.openAddForm();
    expect(harness.controller.getState().revealedItemId).toBeNull();
    await harness.controller.submitItemForm({
      title: "Item C",
      secret: "secret-c",
      notes: "note",
      sourceUrl: "",
    });
    expect(harness.controller.getState().screen).toBe("vault");
    expect(harness.controller.getState().items).toHaveLength(3);

    // Edit item
    harness.controller.openEditForm("a");
    await harness.controller.submitItemForm({
      title: "Item A Edited",
      secret: "secret-a-2",
      notes: "",
      sourceUrl: "",
    });
    expect(harness.controller.getState().items.find((x) => x.id === "a")?.title).toBe("Item A Edited");

    // Inline delete confirmation
    harness.controller.requestDeleteItem("b");
    expect(harness.controller.getState().confirmDeleteId).toBe("b");
    await harness.controller.confirmDeleteItem("b");
    expect(harness.controller.getState().items.some((x) => x.id === "b")).toBe(false);
    expect(harness.controller.getState().confirmDeleteId).toBeNull();
  });

  it("copies secret with 15s auto-clear countdown and manual clear", async () => {
    const harness = createMockHarness({ state: "unlocked", expiresAt: Date.now() + 60_000, hasPendingClip: false });
    harness.setItems([makeItem({ id: "a", title: "Prod Key", secret: "top-secret-val" })]);
    await harness.controller.initialize();

    await harness.controller.copySecret("a");
    expect(harness.clipboardWrites).toEqual(["top-secret-val"]);
    expect(harness.controller.getState().clipboardBanner?.remainingSeconds).toBe(
      CLIPBOARD_AUTO_CLEAR_SECONDS,
    );
    expect(harness.activeTimers()).toBe(1);

    harness.ticks(CLIPBOARD_AUTO_CLEAR_SECONDS - 1);
    expect(harness.controller.getState().clipboardBanner?.remainingSeconds).toBe(1);

    harness.ticks(1);
    await vi.waitFor(() => {
      expect(harness.clipboardWrites).toEqual(["top-secret-val", ""]);
    });
    expect(harness.controller.getState().clipboardBanner).toBeNull();
    expect(harness.activeTimers()).toBe(0);

    // Manual clear before timer finishes
    await harness.controller.copySecret("a");
    expect(harness.activeTimers()).toBe(1);
    await harness.controller.clearClipboardNow(false);
    expect(harness.clipboardWrites).toEqual(["top-secret-val", "", "top-secret-val", ""]);
    expect(harness.controller.getState().clipboardBanner).toBeNull();
    expect(harness.activeTimers()).toBe(0);
  });

  it("immediately wipes in-memory secrets when session is cleared in chrome.storage.onChanged", async () => {
    const harness = createMockHarness({ state: "unlocked", expiresAt: Date.now() + 60_000, hasPendingClip: true });
    harness.setItems([makeItem({ id: "a", secret: "sensitive" })]);
    harness.setPendingClip({
      text: "pending-secret",
      title: "Page Title",
      sourceUrl: "https://example.com",
      capturedAt: "2026-12-14T12:00:00.000Z",
      expiresAt: Date.now() + 60_000,
    });
    await harness.controller.initialize();
    harness.controller.toggleReveal("a");
    await harness.controller.copySecret("a");

    // Simulate background auto-lock alarm clearing chrome.storage.session
    harness.controller.handleStorageChanged(
      { [SESSION_VAULT_KEY]: { oldValue: { key: "k" }, newValue: undefined } },
      "session",
    );

    const state = harness.controller.getState();
    expect(state.screen).toBe("locked");
    expect(state.items).toEqual([]);
    expect(state.revealedItemId).toBeNull();
    expect(state.pendingClip).toBeNull();
    expect(state.clipboardBanner).toBeNull();
    expect(harness.activeTimers()).toBe(0);
  });

  it("throttles touchAutoLock on user activity and handles pending clip save/discard", async () => {
    const harness = createMockHarness({ state: "unlocked", expiresAt: Date.now() + 60_000, hasPendingClip: true });
    harness.setPendingClip({
      text: "clip-secret-token",
      title: "Docs Page",
      sourceUrl: "https://docs.example.com",
      capturedAt: "2026-12-14T12:00:00.000Z",
      expiresAt: Date.now() + 60_000,
    });
    await harness.controller.initialize();

    // Activity within throttle window does not fire touchAutoLock
    harness.controller.onUserActivity();
    expect(harness.vault.touchAutoLock).toHaveBeenCalledTimes(0);

    harness.advanceNow(TOUCH_AUTO_LOCK_THROTTLE_MS);
    harness.controller.onUserActivity();
    expect(harness.vault.touchAutoLock).toHaveBeenCalledTimes(1);

    // Save pending clip via pre-filled form
    harness.controller.startSavePendingClip();
    expect(harness.controller.getState().screen).toBe("item-form");
    expect(harness.controller.getState().itemForm?.secret).toBe("clip-secret-token");
    expect(harness.controller.getState().itemForm?.fromPendingClip).toBe(true);

    // Cancelling keeps pendingClip available
    harness.controller.cancelItemForm();
    expect(harness.controller.getState().pendingClip).not.toBeNull();

    // Completing save clears pendingClip
    harness.controller.startSavePendingClip();
    await harness.controller.submitItemForm({
      title: "Docs Token",
      secret: "clip-secret-token",
      notes: "",
      sourceUrl: "https://docs.example.com",
    });
    expect(harness.controller.getState().pendingClip).toBeNull();
    expect(harness.controller.getState().items).toHaveLength(1);

    // Simulate new pending clip arriving via storage.onChanged, then Discard
    harness.controller.handleStorageChanged(
      {
        [SESSION_PENDING_CLIP_KEY]: {
          newValue: {
            text: "another-clip",
            capturedAt: "2026-12-14T12:01:00.000Z",
            expiresAt: 1_700_000_500_000,
          },
        },
      },
      "session",
    );
    expect(harness.controller.getState().pendingClip?.text).toBe("another-clip");
    await harness.controller.discardPendingClip();
    expect(harness.controller.getState().pendingClip).toBeNull();
  });

  it("handles settings: auto-lock update, password rotation (stays unlocked), export, and import overwrite confirm", async () => {
    const harness = createMockHarness({ state: "unlocked", expiresAt: Date.now() + 60_000, hasPendingClip: false });
    harness.setItems([makeItem({ id: "a", secret: "keep-secret" })]);
    await harness.controller.initialize();
    await harness.controller.openSettings();
    expect(harness.controller.getState().screen).toBe("settings");

    await harness.controller.saveAutoLockMinutes("15");
    expect(harness.controller.getState().settings.autoLockMinutes).toBe(15);

    const wrongCurrent = await harness.controller.updateMasterPassword(
      "wrong-current-password",
      "new-strong-master-pass-456",
      "new-strong-master-pass-456",
    );
    expect(wrongCurrent).toBe(false);
    expect(harness.controller.getState().error).toBe("Incorrect current master password.");

    const changed = await harness.controller.updateMasterPassword(
      "correct-master-pass-123",
      "new-strong-master-pass-456",
      "new-strong-master-pass-456",
    );
    expect(changed).toBe(true);
    expect(harness.controller.getState().screen).toBe("settings");

    const exported = await harness.controller.exportBackup();
    expect(exported).not.toBeNull();

    // First import without overwrite prompts confirmation
    const firstAttempt = await harness.controller.importBackup(exported ?? "", false);
    expect(firstAttempt).toBe(false);
    expect(harness.controller.getState().settings.confirmImportOverwrite).toBe(true);

    // Confirmed overwrite imports and locks active session
    const confirmedAttempt = await harness.controller.importBackup(exported ?? "", true);
    expect(confirmedAttempt).toBe(true);
    expect(harness.controller.getState().screen).toBe("locked");
    expect(harness.controller.getState().items).toEqual([]);
  });

  it("transitions to corrupted recovery if session decryption fails during initialize (tampered envelope)", async () => {
    const harness = createMockHarness({
      state: "unlocked",
      expiresAt: 1_700_000_500_000,
      hasPendingClip: false,
    });
    harness.setItems([makeItem({ id: "a", secret: "do-not-leak" })]);
    vi.mocked(harness.vault.loadVaultData).mockRejectedValueOnce(
      new VaultDecryptionError("Failed to decrypt vault: incorrect master password or corrupted envelope."),
    );

    await harness.controller.initialize();

    const state = harness.controller.getState();
    expect(state.screen).toBe("corrupted");
    expect(state.busy).toBe(false);
    expect(state.items).toEqual([]);
    expect(state.corruptedDetail).toContain("corrupted envelope");
  });

  it("enforces strict MV3 CSP patterns in popup.html and DOM renderer", () => {
    const htmlPath = fileURLToPath(new URL("../popup.html", import.meta.url));
    const renderPath = fileURLToPath(new URL("../src/popup/render.ts", import.meta.url));
    const mainPath = fileURLToPath(new URL("../src/popup/main.ts", import.meta.url));

    const html = readFileSync(htmlPath, "utf8");
    const renderTs = readFileSync(renderPath, "utf8");
    const mainTs = readFileSync(mainPath, "utf8");

    expect(html).not.toMatch(/style\s*=/i);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(renderTs).not.toMatch(/\.innerHTML\b/);
    expect(renderTs).not.toMatch(/\.style\b/);
    expect(mainTs).not.toMatch(/\.innerHTML\b/);
    expect(mainTs).not.toMatch(/\.style\b/);
  });
});
