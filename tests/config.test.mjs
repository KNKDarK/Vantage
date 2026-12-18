import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function readText(relativePath) {
  return readFileSync(join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function directives(csp) {
  const result = {};
  for (const part of csp.split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) result[name] = values;
  }
  return result;
}

test("the three version fields agree", () => {
  const pkg = readJson("package.json");
  const tauri = readJson("src-tauri/tauri.conf.json");
  const cargo = readText("src-tauri/Cargo.toml").match(/^version = "(.+)"$/m);

  assert.ok(cargo, "Cargo.toml has a package version");
  assert.equal(tauri.version, pkg.version, "tauri.conf.json matches package.json");
  assert.equal(cargo[1], pkg.version, "Cargo.toml matches package.json");
});

test("the production CSP keeps the hardening directives", () => {
  const csp = directives(readJson("src-tauri/tauri.conf.json").app.security.csp);

  assert.deepEqual(csp["default-src"], ["'self'"]);
  assert.deepEqual(csp["object-src"], ["'none'"]);
  assert.deepEqual(csp["base-uri"], ["'self'"]);
  assert.deepEqual(csp["form-action"], ["'none'"]);
  assert.deepEqual(csp["frame-ancestors"], ["'none'"]);
});

test("the production CSP allows only the Tauri IPC host on the network", () => {
  const csp = directives(readJson("src-tauri/tauri.conf.json").app.security.csp);
  assert.deepEqual(csp["connect-src"], ["ipc:", "http://ipc.localhost"]);
  assert.ok(
    !csp["connect-src"].some((source) => source.includes("127.0.0.1")),
    "Rust makes the AI request, not the webview"
  );
});

test("the dev CSP keeps the Vite reload channel open", () => {
  const security = readJson("src-tauri/tauri.conf.json").app.security;
  assert.ok(security.devCsp, "devCsp exists so npm run tauri dev still boots");
  const csp = directives(security.devCsp);
  assert.ok(csp["connect-src"].includes("ws://127.0.0.1:1420"));
  assert.ok(csp["script-src"].includes("'unsafe-inline'"), "React refresh uses an inline preamble");
});

test("the bundle ships only the formats we publish", () => {
  const bundle = readJson("src-tauri/tauri.conf.json").bundle;
  assert.deepEqual(bundle.targets, ["msi", "nsis"]);
});

test("the installer names a real publisher and drops the legacy identifier", () => {
  const config = readJson("src-tauri/tauri.conf.json");
  assert.match(config.identifier, /^[a-z0-9]+(\.[a-z0-9-]+)+$/);
  assert.notEqual(config.identifier, "com.me.vantage");
  assert.equal(config.bundle.publisher, "KNKDarK");
  assert.match(config.bundle.homepage, /^https:\/\/github\.com\/KNKDarK\/Vantage$/);
  assert.match(config.bundle.copyright, /^Copyright \(c\) \d{4} KNKDarK$/);
});

test("the MSI upgrade code stays at the 0.1.0 value", () => {
  const config = readJson("src-tauri/tauri.conf.json");
  // 0.1.0 derived this code from the product name "Vantage". Pinning it keeps
  // the MSI an in-place upgrade even if the product name or identifier change.
  assert.equal(
    config.bundle.windows.wix.upgradeCode,
    "494dbddf-df30-5227-b84c-40f339ea08d2"
  );
});

test("the webview profile migration uses the configured identifier", () => {
  const identifier = readJson("src-tauri/tauri.conf.json").identifier;
  const source = readText("src-tauri/src/lib.rs");
  assert.match(source, new RegExp(`WEBVIEW_IDENTIFIER: &str = "${identifier}"`));
  assert.match(source, /LEGACY_WEBVIEW_IDENTIFIER: &str = "com\.me\.vantage"/);
});

test("the installer policy keeps in-place upgrades and blocks silent downgrades", () => {
  const config = readJson("src-tauri/tauri.conf.json");
  assert.equal(
    config.bundle.windows.wix.upgradeCode,
    "494dbddf-df30-5227-b84c-40f339ea08d2"
  );
  assert.equal(config.bundle.windows.nsis.installMode, "currentUser");
  assert.equal(config.bundle.windows.allowDowngrades, false);
  const workflow = readText(".github/workflows/release.yml");
  assert.match(workflow, /WINDOWS_CERTIFICATE_BASE64/);
  assert.match(workflow, /Get-AuthenticodeSignature/);
  assert.match(workflow, /\*\.msi/);
  assert.match(workflow, /\*\.exe/);
});

test("the JSON export types match the versioned camelCase contract", () => {
  const source = readText("src/lib/types.ts");
  assert.match(source, /export type JsonExportDocument = \{/);
  assert.match(source, /schemaVersion: 2;/);
  assert.match(source, /exportedAt: string;/);
  for (const key of [
    "preferences",
    "operatorState",
    "workspaceProfile",
    "workspaceSites",
    "appMeta",
    "platforms",
    "workSessions",
    "payouts",
    "pipelineLogs",
    "dailyTargets",
    "weeklySchedule",
    "notes",
    "todos",
  ]) {
    assert.match(source, new RegExp(`\\b${key}:`), `JsonExportDocument has ${key}`);
  }
  for (const key of [
    "monthlyEarningsTargetMinor",
    "targetRateMinor",
    "amountUsdCents",
    "settledInrPaise",
  ]) {
    assert.match(source, new RegExp(`\\b${key}:`), `${key} is an exact minor-unit export field`);
  }
  const prefsBlock = source.slice(
    source.indexOf("export type ExportPreferences"),
    source.indexOf("export type ExportOperatorState")
  );
  assert.doesNotMatch(prefsBlock, /[a-z]_[a-z]/, "export preference fields use camelCase");
});

test("every screenshot in the README exists", () => {
  const readme = readText("README.md");
  const sources = [...readme.matchAll(/<img[^>]+src="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(sources.length > 0, "the README shows screenshots");
  for (const source of sources) {
    assert.ok(existsSync(join(root, source)), `${source} is in the repo`);
  }
});
