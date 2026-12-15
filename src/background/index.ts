// AI-assisted: see AI-ATTRIBUTION.md
import { CONTEXT_MENU_ID, CONTEXT_MENU_TITLE } from "../shared/constants";
import { handleVaultAlarm, initializeVaultRuntime } from "../vault/index";

function registerContextMenu(): void {
  chrome.contextMenus.create(
    {
      id: CONTEXT_MENU_ID,
      title: CONTEXT_MENU_TITLE,
      contexts: ["selection"],
    },
    () => {
      const lastError = chrome.runtime.lastError;
      if (lastError?.message !== undefined && !lastError.message.includes("duplicate")) {
        console.warn("Context menu registration warning:", lastError.message);
      }
    },
  );
}

function runRuntimeInit(): void {
  void initializeVaultRuntime().catch((error: unknown) => {
    console.error("Failed to initialize vault runtime:", error);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenu();
  runRuntimeInit();
});

chrome.runtime.onStartup.addListener(() => {
  runRuntimeInit();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  void handleVaultAlarm(alarm.name).catch((error: unknown) => {
    console.error("Failed to handle vault alarm:", error);
  });
});
