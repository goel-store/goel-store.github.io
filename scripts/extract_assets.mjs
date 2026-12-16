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
const ROOT_PAGES = ["index.html", "tracking.html", "delivery.html", "privacy.html"];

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

async function writeAssets(assetsDir, prefix, cssSource, jsSource) {
  const cssMin = (await esbuild.transform(cssSource, { loader: "css", minify: true, charset: "utf8" })).code.trim();
  const jsMin = (await esbuild.transform(jsSource, { loader: "js", minify: true, charset: "utf8" })).code.trim();
  new vm.Script(jsMin);
  const cssName = `${prefix}.${hashOf(cssMin)}.css`;
  const jsName = `${prefix}.${hashOf(jsMin)}.js`;
  fs.writeFileSync(path.join(assetsDir, cssName), cssMin);
  fs.writeFileSync(path.join(assetsDir, jsName), jsMin);
  console.log(`assets/${cssName}: ${(cssSource.length / 1024).toFixed(1)} KB -> ${(cssMin.length / 1024).toFixed(1)} KB`);
  console.log(`assets/${jsName}: ${(jsSource.length / 1024).toFixed(1)} KB -> ${(jsMin.length / 1024).toFixed(1)} KB`);
  return { cssName, jsName };
}

async function main() {
  const assetsDir = path.join(ROOT, "assets");
  fs.mkdirSync(assetsDir, { recursive: true });
  for (const name of fs.readdirSync(assetsDir)) {
    if (/^[a-z0-9]+\.[0-9a-f]+\.(css|js)$/.test(name)) fs.rmSync(path.join(assetsDir, name));
  }

  let indexAssets = null;
  const assetFiles = [];
  for (const pageName of ROOT_PAGES) {
    const file = path.join(ROOT, pageName);
    if (!fs.existsSync(file)) continue;
    let html = fs.readFileSync(file, "utf8");
    const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
    if (!styleMatch) throw new Error(`Missing inline style block: ${file}`);
    const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    const mainScript = pageName === "index.html"
      ? scriptMatches.find((match) => match[1].length > 20000)
      : scriptMatches.find((match) => match[1].trim().length > 0);
    if (!mainScript) throw new Error(`Missing inline script block: ${file}`);
    const prefix = pageName === "index.html" ? "app" : path.basename(pageName, ".html");
    const assets = await writeAssets(assetsDir, prefix, styleMatch[1], mainScript[1]);
    assetFiles.push(assets.cssName, assets.jsName);
    if (pageName === "index.html") {
      if (!styleMatch[1].includes("/img/opt/_shared/background-blur.webp")) {
        throw new Error("CSS background image URL must stay root-absolute");
      }
      indexAssets = assets;
    }
    let replacement = `<link rel="stylesheet" href="assets/${assets.cssName}">`;
    if (pageName === "index.html") {
      replacement += `\n  <link rel="preload" as="script" href="assets/${assets.jsName}">`;
    }
    html = html.replace(/<style>[\s\S]*?<\/style>/, replacement);
    html = html.replace(mainScript[0], `<script src="assets/${assets.jsName}"></script>`);
    fs.writeFileSync(file, html);
  }
  if (!indexAssets) throw new Error("index.html was not found");

  const generatedPages = findIndexFiles(ROOT).filter((file) => file !== path.join(ROOT, "index.html"));
  for (const file of generatedPages) {
    let html = fs.readFileSync(file, "utf8");
    if (!/<style>[\s\S]*?<\/style>/.test(html)) throw new Error(`Missing inline style block: ${file}`);
    html = html.replace(
      /<style>[\s\S]*?<\/style>/,
      `<link rel="stylesheet" href="assets/${indexAssets.cssName}">\n  <link rel="preload" as="script" href="assets/${indexAssets.jsName}">`
    );
    let replacedScript = false;
    html = html.replace(/<script>([\s\S]*?)<\/script>/g, (match, content) => {
      if (replacedScript || content.length <= 20000) return match;
      replacedScript = true;
      return `<script src="assets/${indexAssets.jsName}"></script>`;
    });
    if (!replacedScript) throw new Error(`Missing main inline script block: ${file}`);
    fs.writeFileSync(file, html);
  }
  const swTemplateFile = path.join(SCRIPT_DIR, "sw.template.js");
  if (!fs.existsSync(swTemplateFile)) throw new Error("Missing scripts/sw.template.js");
  const swTemplate = fs.readFileSync(swTemplateFile, "utf8");
  const precacheUrls = [
    ...assetFiles.map((name) => `/assets/${name}`),
    "/img/favicon.svg",
    "/img/opt/_shared/background-blur.webp",
    "/offline.html",
  ].sort();
  const swHash = crypto.createHash("sha256").update(swTemplate);
  for (const url of precacheUrls) {
    const file = path.join(ROOT, url.slice(1));
    if (!fs.existsSync(file)) throw new Error(`Missing service worker precache file: ${url}`);
    swHash.update(url);
    swHash.update(fs.readFileSync(file));
  }
  const swVersion = swHash.digest("hex").slice(0, 10);
  const swSource = swTemplate
    .replaceAll("__SW_VERSION__", swVersion)
    .replace("__SW_PRECACHE__", JSON.stringify(precacheUrls));
  new vm.Script(swSource);
  fs.writeFileSync(path.join(ROOT, "sw.js"), swSource);
  console.log(`sw.js: version ${swVersion}, ${precacheUrls.length} precached files`);
  console.log(`Transformed ${ROOT_PAGES.length} root pages and ${generatedPages.length} generated pages under ${ROOT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
