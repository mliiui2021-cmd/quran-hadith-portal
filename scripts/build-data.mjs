// Runs before `next build` (npm "prebuild").
//
// Downloads Al-Jami' al-Kamil from the public content files of
// jami-al-kamil.com and writes ONE compact file, data/jami/jami.json,
// that is bundled into the server functions. Searches then read the
// whole collection from local disk on a cold start (a fraction of a
// second) instead of downloading 66 book files from the source site
// first (several seconds, and a failure point on every cold start).
//
// The file is generated, not committed (see .gitignore): every deploy
// rebuilds it from the source, so the portal always carries the
// source's current text and the repo does not redistribute it.
//
// If the source cannot be reached, the build still succeeds without
// the file and the portal falls back to fetching the source at run
// time, exactly as before.

import { promises as fs } from "fs";
import path from "path";

const SOURCE = "https://jami-al-kamil.com";
const OUT_DIR = path.join(process.cwd(), "data", "jami");
const OUT = path.join(OUT_DIR, "jami.json");
const CONCURRENCY = 8;

async function getJson(urlPath) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(SOURCE + urlPath, {
        headers: { "user-agent": "JamiPortal/0.1 (+build-time data bundle)" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${urlPath}`);
      return await res.json();
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw lastError;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

async function main() {
  const started = Date.now();
  const rawBooks = await getJson("/content/books.json");
  const books = rawBooks.map((b) => ({
    book_number: b.book_number,
    title_en: b.title_en,
    title_ar: b.title_ar,
    id: b.id,
  }));

  const perBook = await mapLimit(books, CONCURRENCY, async (b) => {
    const [ch, hs] = await Promise.all([
      getJson(`/content/book-${b.book_number}/chapters.json`),
      getJson(`/content/book-${b.book_number}/hadiths.json`),
    ]);
    return {
      book: b.book_number,
      chapters: (ch.chapters ?? []).map((c) => ({
        id: c.id,
        chapter_number: c.chapter_number,
        title_en: c.title_en,
        title_ar: c.title_ar,
      })),
      // [number, chapterId, arabic, english] — the only fields the
      // portal uses (the source files carry ~4x more).
      hadiths: hs.map((h) => [h.hadith_number, h.chapter_id, h.arabic_display ?? "", h.english_display ?? ""]),
    };
  });

  const chapters = {};
  const hadiths = {};
  let count = 0;
  for (const p of perBook) {
    chapters[p.book] = p.chapters;
    hadiths[p.book] = p.hadiths;
    count += p.hadiths.length;
  }
  if (count < 16000) throw new Error(`only ${count} ahadith downloaded — refusing to bundle an incomplete collection`);

  await fs.mkdir(OUT_DIR, { recursive: true });
  const tmp = OUT + ".tmp";
  await fs.writeFile(tmp, JSON.stringify({ builtAt: new Date().toISOString(), books, chapters, hadiths }));
  await fs.rename(tmp, OUT);
  const mb = ((await fs.stat(OUT)).size / 1e6).toFixed(1);
  console.log(`[build-data] bundled ${count} ahadith from ${books.length} books (${mb} MB) in ${Date.now() - started} ms`);
}

main().catch(async (e) => {
  // Never ship a stale or partial bundle: remove it, warn, and let the
  // build continue — the portal then fetches the source at run time.
  await fs.rm(OUT, { force: true }).catch(() => {});
  console.warn(`[build-data] WARNING: could not bundle the hadith data (${e?.message ?? e}).`);
  console.warn("[build-data] The site will still work, fetching the source at run time (slower cold starts).");
});
