#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IMG_DIR = path.join(ROOT, "img");
const OPT_DIR = path.join(IMG_DIR, "opt");
const HTML_PATH = path.join(ROOT, "index.html");
const CONCURRENCY = Math.min(8, Math.max(2, os.cpus().length));

const HERO_PHOTOS = new Set([
  "godderob/shepherd-emerald-01.jpg",
  "art/women-strength-black-white-03.jpg",
  "godderob/longgrafitti-01.jpg",
  "art/classic-victory-grey-yellow-03.jpg",
  "godderob/love-like-jesus-01.jpg",
  "sote/jesus-01.jpg",
  "russianorthodox/tee-god-bless-03.jpg",
]);

const SETS = {
  card: { widths: [480, 720], quality: 78, format: "webp" },
  product: { widths: [900, 1300, 1500], quality: 80, format: "webp" },
  hero: { widths: [1080, 1500], quality: 80, format: "webp" },
  avatar: { widths: [192], quality: 82, format: "webp" },
  og: { widths: [1200], quality: 80, format: "jpeg" },
};

const libraryArgIndex = process.argv.indexOf("--library");
const libraryDir = libraryArgIndex !== -1 && process.argv[libraryArgIndex + 1]
  ? path.resolve(process.argv[libraryArgIndex + 1])
  : "";

function brandBlock(html) {
  const start = html.indexOf("const brands = {");
  const end = html.indexOf("\n};\n\n    Object.keys(brands)", start);
  if (start === -1 || end === -1) throw new Error("Could not find brands data in index.html");
  return html.slice(start, end);
}

function collectPhotoUsage(html) {
  const block = brandBlock(html);
  const productPhotos = new Set();
  const cardPhotos = new Set();
  for (const match of block.matchAll(/photos:\s*\[([^\]]*)\]/g)) {
    const photos = [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
    for (const photo of photos) productPhotos.add(photo);
    if (photos[0]) cardPhotos.add(photos[0]);
  }
  for (const match of block.matchAll(/\bphoto:\s*"([^"]+)"/g)) {
    productPhotos.add(match[1]);
    cardPhotos.add(match[1]);
  }
  const ogPhotos = new Set(cardPhotos);
  for (const photo of HERO_PHOTOS) ogPhotos.add(`img/${photo}`);
  return { productPhotos, cardPhotos, ogPhotos };
}

function relativePhoto(photo) {
  const match = /^img\/([a-z0-9_-]+)\/(.+)$/i.exec(photo);
  return match ? `${match[1]}/${match[2]}` : "";
}

function imageJobs(brand, file, meta, usage) {
  const rel = `${brand}/${file}`;
  const srcRel = `img/${rel}`;
  const oriented = [5, 6, 7, 8].includes(meta.orientation);
  const sourceWidth = oriented ? meta.height : meta.width;
  const jobs = [];
  const addSet = (kind) => {
    const spec = SETS[kind];
    for (const width of spec.widths) {
      jobs.push({ kind, width, actualWidth: Math.min(width, sourceWidth), quality: spec.quality, format: spec.format });
    }
  };
  if (/^avatar\.[a-z0-9]+$/i.test(file)) {
    addSet("avatar");
    return jobs;
  }
  const isProduct = usage.productPhotos.has(srcRel);
  const isCard = usage.cardPhotos.has(srcRel);
  if (isProduct) addSet("product");
  if (isCard) addSet("card");
  if (HERO_PHOTOS.has(rel)) addSet("hero");
  if (usage.ogPhotos.has(srcRel)) addSet("og");
  return jobs;
}

async function processImage(brand, file, usage, stats) {
  const sourcePath = path.join(IMG_DIR, brand, file);
  const stem = path.basename(file, path.extname(file));
  const meta = await sharp(sourcePath).metadata();
  const jobs = imageJobs(brand, file, meta, usage);
  if (!jobs.length) return;
  let optimizedBytes = 0;
  for (const job of jobs) {
    const outDir = job.kind === "og" ? path.join(OPT_DIR, "og", brand) : path.join(OPT_DIR, brand, job.kind);
    fs.mkdirSync(outDir, { recursive: true });
    const extension = job.format === "jpeg" ? "jpg" : "webp";
    const outPath = path.join(outDir, `${stem}-${job.width}.${extension}`);
    const pipeline = sharp(sourcePath).rotate().resize({ width: job.actualWidth, withoutEnlargement: true });
    const buffer = job.format === "jpeg"
      ? await pipeline.flatten({ background: "#ffffff" }).jpeg({ quality: job.quality, mozjpeg: true }).toBuffer()
      : await pipeline.webp({ quality: job.quality, effort: 6, smartSubsample: true }).toBuffer();
    fs.writeFileSync(outPath, buffer);
    optimizedBytes += buffer.length;
  }
  const originalBytes = fs.statSync(sourcePath).size;
  stats.originals += originalBytes;
  stats.optimized += optimizedBytes;
  stats.files += 1;
  stats.outputs += jobs.length;
  const brandStats = stats.brands.get(brand) || { files: 0, originals: 0, optimized: 0, outputs: 0 };
  brandStats.files += 1;
  brandStats.outputs += jobs.length;
  brandStats.originals += originalBytes;
  brandStats.optimized += optimizedBytes;
  stats.brands.set(brand, brandStats);
}

async function buildSharedAssets() {
  const source = path.join(IMG_DIR, "godderob", "bog-est-lubov-milk-group-02.jpg");
  const outDir = path.join(OPT_DIR, "_shared");
  fs.mkdirSync(outDir, { recursive: true });
  const buffer = await sharp(source)
    .resize({ width: 96 })
    .modulate({ saturation: 0.72 })
    .blur(2)
    .webp({ quality: 55, effort: 6 })
    .toBuffer();
  fs.writeFileSync(path.join(outDir, "background-blur.webp"), buffer);
}

async function runPool(tasks) {
  let next = 0;
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (next < tasks.length) {
      const task = tasks[next];
      next += 1;
      await task();
    }
  });
  await Promise.all(workers);
}

function syncLibrary() {
  fs.mkdirSync(libraryDir, { recursive: true });
  const originalsDir = path.join(libraryDir, "originals");
  const optimizedDir = path.join(libraryDir, "optimized");
  fs.mkdirSync(originalsDir, { recursive: true });
  for (const entry of fs.readdirSync(IMG_DIR, { withFileTypes: true })) {
    const source = path.join(IMG_DIR, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "opt") continue;
      fs.cpSync(source, path.join(originalsDir, entry.name), {
        recursive: true,
        force: true,
        preserveTimestamps: true,
      });
      continue;
    }
    const sharedDir = path.join(originalsDir, "_shared");
    fs.mkdirSync(sharedDir, { recursive: true });
    fs.copyFileSync(source, path.join(sharedDir, entry.name));
  }
  fs.rmSync(optimizedDir, { recursive: true, force: true });
  fs.cpSync(OPT_DIR, optimizedDir, { recursive: true, force: true });
}

async function main() {
  const started = Date.now();
  const html = fs.readFileSync(HTML_PATH, "utf8");
  const usage = collectPhotoUsage(html);
  for (const photo of [...usage.productPhotos, ...usage.cardPhotos]) {
    if (!relativePhoto(photo)) console.warn(`Photo outside img/<brand>/: ${photo}`);
  }
  fs.rmSync(OPT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OPT_DIR, { recursive: true });
  await buildSharedAssets();
  const stats = { files: 0, outputs: 0, originals: 0, optimized: 0, brands: new Map() };
  const tasks = [];
  for (const entry of fs.readdirSync(IMG_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "opt") continue;
    const brand = entry.name;
    for (const file of fs.readdirSync(path.join(IMG_DIR, brand)).sort()) {
      if (!/\.(jpe?g|png)$/i.test(file)) continue;
      tasks.push(() => processImage(brand, file, usage, stats));
    }
  }
  await runPool(tasks);
  for (const [brand, brandStats] of [...stats.brands].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(
      `${brand.padEnd(16)} files=${String(brandStats.files).padStart(3)} outputs=${String(brandStats.outputs).padStart(3)} ` +
      `${(brandStats.originals / 1048576).toFixed(1)} MB -> ${(brandStats.optimized / 1048576).toFixed(1)} MB`
    );
  }
  console.log(
    `TOTAL            files=${stats.files} outputs=${stats.outputs} ` +
    `${(stats.originals / 1048576).toFixed(1)} MB -> ${(stats.optimized / 1048576).toFixed(1)} MB ` +
    `in ${((Date.now() - started) / 1000).toFixed(1)}s`
  );
  if (libraryDir) {
    syncLibrary();
    console.log(`Library synced: ${libraryDir}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
