// AI-assisted: see AI-ATTRIBUTION.md
import { APP_NAME } from "../shared/constants";

export function renderPopupStub(container: HTMLElement): void {
  container.replaceChildren();

  const heading = document.createElement("h1");
  heading.className = "vault-popup__title";
  heading.textContent = APP_NAME;

  const status = document.createElement("p");
  status.className = "vault-popup__status";
  status.textContent = "Vault scaffold ready.";

  container.append(heading, status);
}

const appRoot = document.getElementById("app");
if (appRoot !== null) {
  renderPopupStub(appRoot);
}
