// AI-assisted: see AI-ATTRIBUTION.md
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { APP_NAME, REQUIRED_PERMISSIONS } from "../src/shared/constants";

interface ManifestV3Shape {
  manifest_version: number;
  name: string;
  permissions?: string[];
  host_permissions?: string[];
  content_scripts?: unknown[];
  action?: {
    default_popup?: string;
  };
  background?: {
    service_worker?: string;
    type?: string;
  };
}

function loadManifest(): ManifestV3Shape {
  const manifestPath = fileURLToPath(new URL("../public/manifest.json", import.meta.url));
  return JSON.parse(readFileSync(manifestPath, "utf8")) as ManifestV3Shape;
}

describe("MV3 project scaffold smoke test", () => {
  it("uses Manifest V3 with least-privilege permissions only", () => {
    const manifest = loadManifest();

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe(APP_NAME);
    expect(manifest.permissions).toEqual([...REQUIRED_PERMISSIONS]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
  });

  it("declares popup and module service worker entrypoints", () => {
    const manifest = loadManifest();

    expect(manifest.action?.default_popup).toBe("popup.html");
    expect(manifest.background?.service_worker).toBe("background.js");
    expect(manifest.background?.type).toBe("module");
  });
});
