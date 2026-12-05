// Data layer for the Jami ul Kamil portal.
//
// All hadith data comes from the public static content files of
// jami-al-kamil.com (the same files its own offline mode uses):
//   /content/books.json            -> the 66 books
//   /content/hadith-index.json     -> [{ n: hadithNumber, b: bookNumber }]
//   /content/book-<n>/chapters.json
//   /content/book-<n>/hadiths.json
// Files are cached on disk (.data/source) for 7 days so the source site
// is touched as rarely as possible.

import { promises as fs } from "fs";
import path from "path";

const SOURCE = "https://jami-al-kamil.com";
const CACHE_DIR = path.join(process.cwd(), ".data", "source");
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
  try {
    const st = await fs.stat(file);
    if (Date.now() - st.mtimeMs < TTL_MS) {
      return JSON.parse(await fs.readFile(file, "utf8")) as T;
    }
  } catch {
    // no cache yet
  }
  const data = await fetchWithRetry<T>(`${SOURCE}${urlPath}`);
  // Best-effort disk cache: on Vercel the filesystem is read-only, so a
  // failed write must never fail the request — the in-memory caches
  // above still serve repeat lookups for the life of the instance.
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(file, JSON.stringify(data));
  } catch {
    // read-only filesystem (e.g. Vercel) — skip the disk cache
  }
  return data;
}

let booksCache: Book[] | null = null;
let indexCache: Map<number, number> | null = null;
const bookHadithsCache = new Map<number, HadithRecord[]>();
const bookChaptersCache = new Map<number, Chapter[]>();

export async function getBooks(): Promise<Book[]> {
  if (!booksCache) {
    booksCache = await fetchJsonCached<Book[]>("/content/books.json", "books.json");
  }
  return booksCache;
}

export async function getIndex(): Promise<Map<number, number>> {
  if (!indexCache) {
    const raw = await fetchJsonCached<{ n: number; b: number }[]>(
      "/content/hadith-index.json",
      "hadith-index.json"
    );
    indexCache = new Map(raw.map((r) => [r.n, r.b]));
  }
  return indexCache;
}

export async function getBookHadiths(bookNumber: number): Promise<HadithRecord[]> {
  if (!bookHadithsCache.has(bookNumber)) {
    const data = await fetchJsonCached<HadithRecord[]>(
      `/content/book-${bookNumber}/hadiths.json`,
      `book-${bookNumber}-hadiths.json`
    );
    bookHadithsCache.set(bookNumber, data);
  }
  return bookHadithsCache.get(bookNumber)!;
}

export async function getBookChapters(bookNumber: number): Promise<Chapter[]> {
  if (!bookChaptersCache.has(bookNumber)) {
    const data = await fetchJsonCached<{ chapters: Chapter[] }>(
      `/content/book-${bookNumber}/chapters.json`,
      `book-${bookNumber}-chapters.json`
    );
    bookChaptersCache.set(bookNumber, data.chapters);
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
  const hadiths = await getBookHadiths(bookNumber);
  const rec = hadiths.find((h) => h.hadith_number === n);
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
