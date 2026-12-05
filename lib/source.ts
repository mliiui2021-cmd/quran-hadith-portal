// Data layer for the Jami ul Kamil portal.
//
// All hadith data comes from the public static content files of
// jami-al-kamil.com (the same files its own offline mode uses):
//   /content/books.json            -> the 66 books
//   /content/hadith-index.json     -> [{ n: hadithNumber, b: bookNumber }]
//   /content/book-<n>/chapters.json
//   /content/book-<n>/hadiths.json
//
// Two ways in, fastest first:
//  1. The BUNDLE: data/jami/jami.json, written by scripts/build-data.mjs
//     at build time and shipped inside the functions. One local read
//     gives the whole collection, so a cold start no longer waits on 66
//     downloads.
//  2. The network: the source files, cached on disk (.data/source) for
//     7 days where the disk is writable. Used only when the bundle is
//     missing (e.g. the source was down at build time, or `next dev`
//     without `npm run data`). If a refresh fails, an older cached copy
//     is served rather than failing the request.

import { promises as fs } from "fs";
import path from "path";

const SOURCE = "https://jami-al-kamil.com";
const CACHE_DIR = path.join(process.cwd(), ".data", "source");
const BUNDLE_FILE = path.join(process.cwd(), "data", "jami", "jami.json");
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const TOTAL_HADITHS = 16546;

export interface Book {
  book_number: number;
  title_en: string;
  title_ar: string;
  id: string;
}

export interface Chapter {
  id: string;
  chapter_number: number;
  title_en: string;
  title_ar: string;
}

export interface HadithRecord {
  hadith_number: number;
  chapter_id: string;
  arabic_display: string;
  english_display: string;
}

export interface HadithCard {
  number: number;
  bookNumber: number;
  bookTitleEn: string;
  bookTitleAr: string;
  chapterTitleEn: string;
  chapterTitleAr: string;
  arabic: string;
  english: string;
  sourceUrl: string;
}

// Fetch JSON with a hard timeout and one retry. A stalled connection
// must fail fast (and be retryable) instead of hanging the request
// until the hosting platform kills it — on Vercel a killed function
// returns a non-JSON error page, which broke the Ask/Search routes
// on 2026-12-04 (their corpus load fetches all 66 book files).
async function fetchWithRetry<T>(url: string): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": "JamiPortal/0.1 (+personal study portal)" },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`Source returned ${res.status} for ${url}`);
      return (await res.json()) as T;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Fetch failed for ${url}`);
}

async function fetchJsonCached<T>(urlPath: string, fileName: string): Promise<T> {
  const file = path.join(CACHE_DIR, fileName);
  let stale: T | null = null;
  try {
    const st = await fs.stat(file);
    const cached = JSON.parse(await fs.readFile(file, "utf8")) as T;
    if (Date.now() - st.mtimeMs < TTL_MS) return cached;
    stale = cached;
  } catch {
    // no cache yet
  }
  let data: T;
  try {
    data = await fetchWithRetry<T>(`${SOURCE}${urlPath}`);
  } catch (e) {
    // The source is down: an older copy beats an error.
    if (stale !== null) return stale;
    throw e;
  }
  // Best-effort disk cache: on Vercel the filesystem is read-only, so a
  // failed write must never fail the request — the in-memory caches
  // below still serve repeat lookups for the life of the instance.
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(file, JSON.stringify(data));
  } catch {
    // read-only filesystem (e.g. Vercel) — skip the disk cache
  }
  return data;
}

// ---------- the bundle ----------

type HadithTuple = [number, string, string, string]; // number, chapterId, arabic, english

interface Bundle {
  books: Book[];
  chapters: Record<string, Chapter[]>;
  hadiths: Record<string, HadithTuple[]>;
}

let bundlePromise: Promise<Bundle | null> | null = null;

// Loaded once per server instance; null when there is no bundle.
export function loadBundle(): Promise<Bundle | null> {
  if (!bundlePromise) {
    bundlePromise = fs
      .readFile(BUNDLE_FILE, "utf8")
      .then((raw) => JSON.parse(raw) as Bundle)
      .catch(() => null);
  }
  return bundlePromise;
}

let booksCache: Book[] | null = null;
let indexCache: Map<number, number> | null = null;
const bookHadithsCache = new Map<number, HadithRecord[]>();
const bookChaptersCache = new Map<number, Chapter[]>();
const bookByNumberCache = new Map<number, Map<number, HadithRecord>>();

export async function getBooks(): Promise<Book[]> {
  if (!booksCache) {
    const bundle = await loadBundle();
    booksCache = bundle ? bundle.books : await fetchJsonCached<Book[]>("/content/books.json", "books.json");
  }
  return booksCache;
}

export async function getIndex(): Promise<Map<number, number>> {
  if (!indexCache) {
    const bundle = await loadBundle();
    if (bundle) {
      const m = new Map<number, number>();
      for (const [book, list] of Object.entries(bundle.hadiths)) {
        for (const h of list) m.set(h[0], Number(book));
      }
      indexCache = m;
    } else {
      const raw = await fetchJsonCached<{ n: number; b: number }[]>(
        "/content/hadith-index.json",
        "hadith-index.json"
      );
      indexCache = new Map(raw.map((r) => [r.n, r.b]));
    }
  }
  return indexCache;
}

// In-flight loads, so parallel lookups in the same book share one
// download instead of each starting their own.
const bookHadithsPending = new Map<number, Promise<HadithRecord[]>>();

export async function getBookHadiths(bookNumber: number): Promise<HadithRecord[]> {
  const cached = bookHadithsCache.get(bookNumber);
  if (cached) return cached;
  let pending = bookHadithsPending.get(bookNumber);
  if (!pending) {
    pending = (async () => {
      const bundle = await loadBundle();
      const data: HadithRecord[] = bundle
        ? (bundle.hadiths[bookNumber] ?? []).map((h) => ({
            hadith_number: h[0],
            chapter_id: h[1],
            arabic_display: h[2],
            english_display: h[3],
          }))
        : await fetchJsonCached<HadithRecord[]>(
            `/content/book-${bookNumber}/hadiths.json`,
            `book-${bookNumber}-hadiths.json`
          );
      const byNumber = new Map<number, HadithRecord>();
      for (const r of data) byNumber.set(r.hadith_number, r);
      bookByNumberCache.set(bookNumber, byNumber);
      bookHadithsCache.set(bookNumber, data);
      return data;
    })().finally(() => bookHadithsPending.delete(bookNumber));
    bookHadithsPending.set(bookNumber, pending);
  }
  return pending;
}

export async function getBookChapters(bookNumber: number): Promise<Chapter[]> {
  if (!bookChaptersCache.has(bookNumber)) {
    const bundle = await loadBundle();
    const data = bundle
      ? (bundle.chapters[bookNumber] ?? [])
      : (
          await fetchJsonCached<{ chapters: Chapter[] }>(
            `/content/book-${bookNumber}/chapters.json`,
            `book-${bookNumber}-chapters.json`
          )
        ).chapters;
    bookChaptersCache.set(bookNumber, data);
  }
  return bookChaptersCache.get(bookNumber)!;
}

async function toCard(rec: HadithRecord, bookNumber: number): Promise<HadithCard> {
  const books = await getBooks();
  const chapters = await getBookChapters(bookNumber);
  const book = books.find((b) => b.book_number === bookNumber);
  const chapter = chapters.find((c) => c.id === rec.chapter_id);
  return {
    number: rec.hadith_number,
    bookNumber,
    bookTitleEn: book?.title_en ?? `Book ${bookNumber}`,
    bookTitleAr: book?.title_ar ?? "",
    chapterTitleEn: chapter?.title_en ?? "",
    chapterTitleAr: chapter?.title_ar ?? "",
    arabic: rec.arabic_display,
    english: rec.english_display,
    sourceUrl: `${SOURCE}/hadith/${rec.hadith_number}`,
  };
}

export async function getHadithByNumber(n: number): Promise<HadithCard | null> {
  if (!Number.isInteger(n) || n < 1 || n > TOTAL_HADITHS) return null;
  const index = await getIndex();
  const bookNumber = index.get(n);
  if (!bookNumber) return null;
  await getBookHadiths(bookNumber);
  const rec = bookByNumberCache.get(bookNumber)?.get(n);
  if (!rec) return null;
  return toCard(rec, bookNumber);
}

export async function getChapterHadiths(
  bookNumber: number,
  chapterId: string
): Promise<HadithCard[]> {
  const hadiths = await getBookHadiths(bookNumber);
  const inChapter = hadiths.filter((h) => h.chapter_id === chapterId);
  const cards: HadithCard[] = [];
  for (const rec of inChapter) cards.push(await toCard(rec, bookNumber));
  return cards;
}

// Accepts "1", "1, 25, 100", "100-105" (and mixes). Max 50 numbers per call.
export function parseNumbers(input: string): number[] {
  const out: number[] = [];
  for (const part of input.split(",")) {
    const p = part.trim();
    if (!p) continue;
    const range = p.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const a = parseInt(range[1], 10);
      const b = parseInt(range[2], 10);
      for (let n = Math.min(a, b); n <= Math.max(a, b); n++) out.push(n);
    } else if (/^\d+$/.test(p)) {
      out.push(parseInt(p, 10));
    }
  }
  return [...new Set(out)].filter((n) => n >= 1 && n <= TOTAL_HADITHS).slice(0, 50);
}
