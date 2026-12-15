#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const rootArgIndex = process.argv.indexOf("--root");
const ROOT = rootArgIndex !== -1 && process.argv[rootArgIndex + 1]
  ? path.resolve(process.argv[rootArgIndex + 1])
  : path.resolve(SCRIPT_DIR, "..");
const SKIP_DIRS = new Set([".git", ".github", ".opencode", "assets", "data", "docs", "img", "node_modules", "scripts", "tests", "workers"]);

function findIndexFiles(dir, results = [], depth = 0) {
  if (depth > 3) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      findIndexFiles(path.join(dir, entry.name), results, depth + 1);
    } else if (entry.name === "index.html") {
      results.push(path.join(dir, entry.name));
    }
  }
  return results;
}

function hashOf(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 10);
}

async function main() {
  const rootHtmlPath = path.join(ROOT, "index.html");
  const rootHtml = fs.readFileSync(rootHtmlPath, "utf8");
  const styleMatch = rootHtml.match(/<style>([\s\S]*?)<\/style>/);
  if (!styleMatch) throw new Error("index.html has no inline <style> block");
  const cssSource = styleMatch[1];
  const scriptMatches = [...rootHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const mainScript = scriptMatches.find((match) => match[1].length > 20000);
  if (!mainScript) throw new Error("index.html has no main inline <script> block");
  const jsSource = mainScript[1];

  const cssMin = (await esbuild.transform(cssSource, { loader: "css", minify: true, charset: "utf8" })).code.trim();
  const jsMin = (await esbuild.transform(jsSource, { loader: "js", minify: true, charset: "utf8" })).code.trim();
  new vm.Script(jsMin);
  if (!cssMin.includes("/img/opt/_shared/background-blur.webp")) {
    throw new Error("CSS minification changed the background image URL");
  }

  const cssName = `app.${hashOf(cssMin)}.css`;
  const jsName = `app.${hashOf(jsMin)}.js`;
  const assetsDir = path.join(ROOT, "assets");
  fs.mkdirSync(assetsDir, { recursive: true });
  for (const name of fs.readdirSync(assetsDir)) {
    if (/^app\.[0-9a-f]+\.(css|js)$/.test(name)) fs.rmSync(path.join(assetsDir, name));
  }
  fs.writeFileSync(path.join(assetsDir, cssName), cssMin);
  fs.writeFileSync(path.join(assetsDir, jsName), jsMin);

  const styleBlockPattern = /<style>[\s\S]*?<\/style>/;
  const pages = findIndexFiles(ROOT);
  for (const file of pages) {
    let html = fs.readFileSync(file, "utf8");
    if (!styleBlockPattern.test(html)) throw new Error(`Missing inline style block: ${file}`);
    html = html.replace(styleBlockPattern, `<link rel="stylesheet" href="assets/${cssName}">\n  <link rel="preload" as="script" href="assets/${jsName}">`);
    let replacedScript = false;
    html = html.replace(/<script>([\s\S]*?)<\/script>/g, (match, content) => {
      if (replacedScript || content.length <= 20000) return match;
      replacedScript = true;
      return `<script src="assets/${jsName}"></script>`;
    });
    if (!replacedScript) throw new Error(`Missing main inline script block: ${file}`);
    fs.writeFileSync(file, html);
  }

  console.log(`assets/${cssName}: ${(cssSource.length / 1024).toFixed(1)} KB -> ${(cssMin.length / 1024).toFixed(1)} KB`);
  console.log(`assets/${jsName}: ${(jsSource.length / 1024).toFixed(1)} KB -> ${(jsMin.length / 1024).toFixed(1)} KB`);
  console.log(`Transformed ${pages.length} HTML pages under ${ROOT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
