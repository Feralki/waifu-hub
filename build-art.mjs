import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, "index.html");
const DIST = path.join(ROOT, "dist");
const ART_DIR = path.join(DIST, "art");
const DB = (process.env.DANBOORU_BASE_URL || "https://danbooru.donmai.us").replace(/\/$/, "");
const REQUEST_DELAY_MS = Number(process.env.DANBOORU_DELAY_MS ?? 1200);
const USER_AGENT = "WaifuHub/1.1 (+https://github.com/Feralki/waifu-hub)";

const html = fs.readFileSync(SOURCE, "utf8");
const castBlock = html.match(/var CAST=\[(.*?)\n\];/s);
if (!castBlock) throw new Error("Could not find the CAST array in index.html");
const cast = [...castBlock[1].matchAll(/\["([^"]+)","([^"]+)","([^"]+)"\]/g)]
  .map((m) => ({ tag: m[1], name: m[2], series: m[3] }));
if (!cast.length) throw new Error("No characters were parsed from CAST");
if (new Set(cast.map((c) => c.tag)).size !== cast.length) {
  throw new Error("Duplicate character tags found in CAST; refusing to create ambiguous artwork mapping");
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(ART_DIR, { recursive: true });
fs.copyFileSync(SOURCE, path.join(DIST, "index.html"));

const manifest = Object.create(null);
const failures = [];
let downloaded = 0;

function waitFromHeader(value, attempt) {
  if (value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.max(1000, seconds * 1000);
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(1000, date - Date.now());
  }
  return Math.min(30000, 3000 * (attempt + 1));
}

async function getJson(url) {
  for (let attempt = 0; attempt < 5; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT }
      });
    } catch (error) {
      if (attempt === 4) throw new Error(`API network error: ${error.message}`);
      await sleep(waitFromHeader(null, attempt));
      continue;
    }
    if (response.ok) {
      try { return await response.json(); }
      catch { throw new Error("Danbooru returned invalid JSON"); }
    }
    const detail = `Danbooru API HTTP ${response.status}`;
    if (response.status === 429 || response.status >= 500) {
      if (attempt === 4) throw new Error(`${detail} after retries`);
      await sleep(waitFromHeader(response.headers.get("retry-after"), attempt));
      continue;
    }
    throw new Error(detail);
  }
  throw new Error("API request exhausted retries");
}

function imageType(buffer, contentType, url) {
  if (buffer.length < 12) throw new Error("Image response was too small");
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return ".jpg";
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ".png";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return ".webp";
  if (buffer.toString("ascii", 0, 3) === "GIF") return ".gif";
  const type = (contentType || "").toLowerCase();
  if (type.includes("text/html")) throw new Error("Image server returned an HTML page, not an image");
  throw new Error(`Unrecognised image data (${type || new URL(url).pathname})`);
}

async function downloadImage(url, destinationBase) {
  for (let attempt = 0; attempt < 4; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        headers: {
          Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          "User-Agent": USER_AGENT,
          Referer: `${DB}/`
        }
      });
    } catch (error) {
      if (attempt === 3) throw new Error(`Image network error: ${error.message}`);
      await sleep(waitFromHeader(null, attempt));
      continue;
    }
    if (response.ok) {
      const buffer = Buffer.from(await response.arrayBuffer());
      const ext = imageType(buffer, response.headers.get("content-type"), url);
      const destination = `${destinationBase}${ext}`;
      fs.writeFileSync(destination, buffer);
      return { path: destination, ext, bytes: buffer.length };
    }
    const detail = `Image server HTTP ${response.status}`;
    if (response.status === 429 || response.status >= 500) {
      if (attempt === 3) throw new Error(`${detail} after retries`);
      await sleep(waitFromHeader(response.headers.get("retry-after"), attempt));
      continue;
    }
    throw new Error(detail);
  }
  throw new Error("Image download exhausted retries");
}

function postHasExactCharacterTag(post, tag) {
  const allTags = `${post.tag_string || ""} ${post.tag_string_character || ""}`.split(/\s+/);
  return allTags.includes(tag);
}

for (let i = 0; i < cast.length; i++) {
  const character = cast[i];
  try {
    const params = new URLSearchParams({
      tags: `${character.tag} rating:g order:score`,
      limit: "20"
    });
    const posts = await getJson(`${DB}/posts.json?${params}`);
    if (!Array.isArray(posts)) throw new Error("API response was not a posts array");

    // Verify the exact tag, then rank explicitly by Danbooru's score field.
    const eligible = posts
      .filter((post) => post && post.rating === "g" && !post.is_deleted && !post.is_flagged && !post.is_pending)
      .filter((post) => postHasExactCharacterTag(post, character.tag))
      .sort((a, b) => Number(b.score || 0) - Number(a.score || 0));

    // Keep Danbooru score order: the highest-scoring matching post is tried first.
    const candidates = eligible;
    if (!candidates.length) throw new Error("No matching rating:g posts returned for this exact character tag");

    let saved = null;
    let chosen = null;
    let lastImageError = "No large image URL on returned posts";
    for (const post of candidates.slice(0, 20)) {
      // file_url is the original; large_file_url is the larger sample fallback.
      // Never use preview_file_url (the 180x180 thumbnail).
      const imageUrl = post.file_url || post.large_file_url;
      if (!imageUrl) continue;
      try {
        const safeTag = character.tag.replace(/[^a-zA-Z0-9_-]/g, "_");
        const safePostId = String(post.id).replace(/[^a-zA-Z0-9_-]/g, "_");
        const base = path.join(ART_DIR, `${String(i + 1).padStart(3, "0")}-${safeTag}-${safePostId}`);
        saved = await downloadImage(imageUrl, base);
        chosen = post;
        break;
      } catch (error) {
        lastImageError = error.message;
      }
    }
    if (!saved || !chosen) throw new Error(`Could not download a large image from the top 20 matching posts: ${lastImageError}`);

    const relativeImage = `art/${path.basename(saved.path)}`;
    manifest[character.tag] = {
      tag: character.tag,
      img: relativeImage,
      post: `${DB}/posts/${chosen.id}`,
      postId: chosen.id,
      score: Number(chosen.score || 0),
      width: Number(chosen.image_width || 0),
      height: Number(chosen.image_height || 0),
      bytes: saved.bytes
    };
    downloaded++;
    console.log(`[${i + 1}/${cast.length}] OK ${character.name}: post ${chosen.id}, score ${chosen.score}, ${chosen.image_width || "?"}x${chosen.image_height || "?"}, ${saved.bytes} bytes`);
  } catch (error) {
    failures.push({ tag: character.tag, name: character.name, reason: error.message });
    console.log(`[${i + 1}/${cast.length}] MISSING ${character.name} (${character.tag}): ${error.message}`);
  }

  if (i < cast.length - 1 && REQUEST_DELAY_MS > 0) await sleep(REQUEST_DELAY_MS);
}

fs.writeFileSync(path.join(ART_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(ART_DIR, "report.json"), JSON.stringify({
  total: cast.length,
  downloaded,
  missing: failures.length,
  failures
}, null, 2));

const summary = `Danbooru artwork build: ${downloaded}/${cast.length} characters downloaded; ${failures.length} missing.\n`;
console.log(`\n${summary}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Waifu Hub artwork\n\n${summary}`);
  if (failures.length) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Missing artwork\n${failures.map((f) => `- ${f.name} (${f.tag}): ${f.reason}`).join("\n")}\n`);
  }
}

// A partial pack is published with accurate placeholders and a full report;
// no image is ever assigned to a different character to inflate this count.
