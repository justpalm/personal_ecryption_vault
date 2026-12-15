// AI-assisted: see AI-ATTRIBUTION.md
import { PopupController, type StorageChangeLike } from "./controller";
import { mountPopupApp } from "./render";

export function startPopupApp(root: HTMLElement): () => void {
  const controller = new PopupController();
  const unmount = mountPopupApp(root, controller);

  const storageListener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    const normalized: Record<string, StorageChangeLike> = {};
    for (const [key, change] of Object.entries(changes)) {
      normalized[key] = {
        oldValue: change.oldValue,
        newValue: change.newValue,
      };
    }
    controller.handleStorageChanged(normalized, areaName);
  };

  const hasChromeStorageEvents =
    typeof chrome !== "undefined" &&
    typeof chrome.storage.onChanged.addListener === "function";

  if (hasChromeStorageEvents) {
    chrome.storage.onChanged.addListener(storageListener);
  }

  void controller.initialize();

  const cleanup = (): void => {
    if (hasChromeStorageEvents) {
      chrome.storage.onChanged.removeListener(storageListener);
    }
    unmount();
  };

  window.addEventListener("unload", cleanup, { once: true });
  return cleanup;
}

const appRoot = document.getElementById("app");
if (appRoot !== null) {
  startPopupApp(appRoot);
}
