import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("production CSP has no unsafe-eval or script unsafe-inline", () => {
  const csp = directives(readJson("src-tauri/tauri.conf.json").app.security.csp);
  assert.ok(!readJson("src-tauri/tauri.conf.json").app.security.csp.includes("unsafe-eval"));
  assert.deepEqual(csp["script-src"], ["'self'"]);
  assert.ok(!csp["default-src"].includes("'unsafe-inline'"));
  assert.ok(!csp["default-src"].includes("'unsafe-eval'"));
});

test("capabilities grant only main with no fs, shell, http, or wildcard permissions", () => {
  const capabilities = readJson("src-tauri/capabilities/default.json");
  assert.deepEqual(capabilities.windows, ["main"]);
  for (const permission of capabilities.permissions) {
    assert.doesNotMatch(permission, /^(fs|shell|http)[:.]/i, `${permission} is too broad`);
    assert.ok(!permission.includes("*"), `${permission} must not be a wildcard`);
  }
});

test("Markdown component never enables raw HTML", () => {
  const markdown = readText("src/components/Markdown.tsx");
  const timeline = readText("src/components/NotesTimeline.tsx");
  assert.doesNotMatch(markdown, /rehype-raw/);
  assert.doesNotMatch(markdown, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(timeline, /rehype-raw/);
  assert.doesNotMatch(timeline, /dangerouslySetInnerHTML/);
});

test("main webview is created with navigation and popup guards", () => {
  const config = readJson("src-tauri/tauri.conf.json");
  const mainWindow = config.app.windows[0];
  assert.equal(mainWindow.create, false, "the main webview is built in Rust to attach guards");
  const rust = readText("src-tauri/src/lib.rs");
  assert.match(rust, /\.on_navigation\(/);
  assert.match(rust, /\.on_new_window\(/);
  assert.match(rust, /NewWindowResponse::Deny/);
});
