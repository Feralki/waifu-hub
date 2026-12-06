import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, "index.html");
const DIST = path.join(ROOT, "dist");
const ART_DIR = path.join(DIST, "art");
const UA = "WaifuHub static-site artwork builder (GitHub Actions)";
const html = fs.readFileSync(SOURCE, "utf8");
const castBlock = html.match(/var CAST=\[(.*?)\n\];/s);
if (!castBlock) throw new Error("Could not read CAST list from index.html");
const cast = [...castBlock[1].matchAll(/\["([^"]+)","([^"]+)","([^"]+)"\]/g)]
  .map((m) => ({ tag: m[1], name: m[2], series: m[3] }));
if (!cast.length) throw new Error("No characters found in CAST list");

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(ART_DIR, { recursive: true });
fs.copyFileSync(SOURCE, path.join(DIST, "index.html"));
const manifest = {};
let downloaded = 0;
let missing = 0;

function extensionFrom(url, contentType) {
  const pathname = new URL(url).pathname;
  const ext = path.extname(pathname).toLowerCase();
  if ([".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) return ext === ".jpeg" ? ".jpg" : ext;
  if (contentType?.includes("png")) return ".png";
  if (contentType?.includes("webp")) return ".webp";
  if (contentType?.includes("gif")) return ".gif";
  return ".jpg";
}

async function getJson(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA } });
    if (response.ok) return response.json();
    if (response.status === 429 || response.status >= 500) {
      await sleep(2500 * (attempt + 1));
      continue;
    }
    throw new Error(`Danbooru API returned ${response.status}`);
  }
  throw new Error("Danbooru API remained unavailable after retries");
}

async function downloadImage(url, destination) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": UA, "Referer": "https://danbooru.donmai.us/" }
    });
    if (response.ok) {
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length) throw new Error("Empty image response");
      fs.writeFileSync(destination, buffer);
      return extensionFrom(url, response.headers.get("content-type"));
    }
    if (response.status === 429 || response.status >= 500) {
      await sleep(2500 * (attempt + 1));
      continue;
    }
    throw new Error(`Danbooru image server returned ${response.status}`);
  }
  throw new Error("Image download failed after retries");
}

for (let i = 0; i < cast.length; i++) {
  const character = cast[i];
  try {
    const params = new URLSearchParams({ tags: `${character.tag} rating:g order:score`, limit: "5" });
    const posts = await getJson(`https://danbooru.donmai.us/posts.json?${params}`);
    const post = Array.isArray(posts) ? posts.find((p) => p.preview_file_url || p.large_file_url || p.file_url) : null;
    if (!post) {
      missing++;
      console.log(`[${i + 1}/${cast.length}] No general-rated art: ${character.name}`);
      await sleep(400);
      continue;
    }
    const imageUrl = post.preview_file_url || post.large_file_url || post.file_url;
    const ext = extensionFrom(imageUrl, "");
    const base = character.tag.replace(/[^a-zA-Z0-9_-]/g, "_");
    const temporaryPath = path.join(ART_DIR, `${base}${ext}`);
    const actualExt = await downloadImage(imageUrl, temporaryPath);
    let finalName = `${base}${actualExt}`;
    if (actualExt !== ext) fs.renameSync(temporaryPath, path.join(ART_DIR, finalName));
    manifest[character.tag] = { img: `art/${finalName}`, post: `https://danbooru.donmai.us/posts/${post.id}` };
    downloaded++;
    console.log(`[${i + 1}/${cast.length}] Downloaded: ${character.name}`);
  } catch (error) {
    missing++;
    console.log(`[${i + 1}/${cast.length}] Skipped ${character.name}: ${error.message}`);
  }
  await sleep(450);
}

fs.writeFileSync(path.join(ART_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`Finished: ${downloaded} thumbnails downloaded; ${missing} characters had no usable G-rated image.`);
if (downloaded < 10) throw new Error("Too few thumbnails downloaded. Refusing to publish an empty artwork pack.");
