import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isAllowedMarkdownUrl, safeMarkdownUrl } from "../src/lib/markdownPolicy.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function readText(relativePath) {
  return readFileSync(join(root, relativePath), "utf8");
}

test("markdown link policy blocks dangerous and non-http schemes", () => {
  const blocked = [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "java\nscript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///C:/Windows/System32/calc.exe",
    "vbscript:msgbox(1)",
    "mailto:user@example.com",
    "ftp://example.com/file",
    "//evil.example/path",
    "/relative/path",
    "#anchor",
    "",
    "   ",
    "http://user:pass@example.com/",
  ];
  for (const url of blocked) {
    assert.equal(safeMarkdownUrl(url), null, `${JSON.stringify(url)} must be blocked`);
    assert.equal(isAllowedMarkdownUrl(url), false);
  }
});

test("markdown link policy allows only http and https URLs", () => {
  assert.equal(safeMarkdownUrl("http://example.com/a?b=1"), "http://example.com/a?b=1");
  assert.equal(
    safeMarkdownUrl("https://example.com/docs#section"),
    "https://example.com/docs#section"
  );
  assert.equal(isAllowedMarkdownUrl("https://example.com/"), true);
});

test("rendered markdown links cannot navigate the main WebView", () => {
  const source = readText("src/components/Markdown.tsx");
  assert.match(source, /safeMarkdownUrl/);
  assert.match(source, /api\.openExternalUrl/);
  assert.doesNotMatch(source, /<a\b/, "links must not be raw anchors that can navigate the WebView");
  assert.doesNotMatch(source, /\bhref\s*=/, "links must not set a navigable href");

  const rust = readText("src-tauri/src/lib.rs");
  assert.match(rust, /fn open_external_url\(/);
  assert.match(rust, /ShellExecuteW/);
});

test("markdown rendering keeps raw HTML disabled", () => {
  for (const path of ["src/components/Markdown.tsx", "src/components/NotesTimeline.tsx"]) {
    const source = readText(path);
    assert.doesNotMatch(source, /rehype-raw/, `${path} must not use rehype-raw`);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, `${path} must not inject raw HTML`);
  }
  const pkg = JSON.parse(readText("package.json"));
  const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.equal(allDeps["rehype-raw"], undefined, "rehype-raw is not a dependency");
});
