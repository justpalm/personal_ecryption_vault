// AI-assisted: see AI-ATTRIBUTION.md
import { CONTEXT_MENU_ID, CONTEXT_MENU_TITLE } from "../shared/constants";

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

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenu();
});
