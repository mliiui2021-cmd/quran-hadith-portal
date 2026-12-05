// Full-text search across all 16,546 ahadith.
//
// The corpus (every book's hadiths.json) is loaded once per server
// instance, in parallel, and kept in memory. English matching is
// WHOLE-WORD: an earlier version matched substrings, so "lie" also
// matched "believe" and flooded the results, and long hadiths with
// long narrator chains floated to the top on raw counts. Scoring now
// rewards matching more of the query's words and the exact phrase,
// and counts repeated mentions only weakly, so a long text cannot
// win on bulk. Arabic queries match the Arabic text by substring
// (Arabic word forms vary too much for whole-word matching).

import { getBooks, getBookHadiths, getHadithByNumber, type HadithCard, type HadithRecord } from "./source";

interface CorpusItem {
  n: number;
  en: string; // lowercased English, for matching
  ar: string; // Arabic text
}

let corpusCache: CorpusItem[] | null = null;
let corpusLoading: Promise<CorpusItem[]> | null = null;

async function loadCorpus(): Promise<CorpusItem[]> {
  if (corpusCache) return corpusCache;
  if (!corpusLoading) {
    corpusLoading = (async () => {
      try {
        const books = await getBooks();
        // Load in small batches rather than all 66 files in one burst:
        // without the bundle, a single burst can stall on the source
        // CDN. (With the bundle these are local and instant.)
        const perBook: HadithRecord[][] = [];
        let failed = 0;
        const BATCH = 8;
        for (let i = 0; i < books.length; i += BATCH) {
          const slice = books.slice(i, i + BATCH);
          const part = await Promise.all(
            slice.map((b) =>
              getBookHadiths(b.book_number).catch(() => {
                failed++;
                return [] as HadithRecord[];
              })
            )
          );
          perBook.push(...part);
        }
        const items: CorpusItem[] = [];
        for (const recs of perBook) {
          for (const r of recs) {
            items.push({
              n: r.hadith_number,
              en: (r.english_display ?? "").toLowerCase(),
              ar: r.arabic_display ?? "",
            });
          }
        }
        // Only a COMPLETE collection is kept. If any book failed to
        // load, this request searches what did load, and the next one
        // retries the missing books (loaded books stay cached in
        // lib/source.ts) — a passing outage must not drop a whole book
        // from search until the server restarts.
        if (failed === 0) corpusCache = items;
        else corpusLoading = null;
        return items;
      } catch (e) {
        // Do not cache a failed load — the next request retries.
        corpusLoading = null;
        throw e;
      }
    })();
  }
  return corpusLoading;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let i = haystack.indexOf(needle);
  while (i !== -1) {
    count++;
    if (count >= 20) break; // cap: very common words should not dominate
    i = haystack.indexOf(needle, i + needle.length);
  }
  return count;
}

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[a-z0-9']/.test(ch);
}

// Whole-word occurrences of a term in lowercased English text, with a
// simple plural tolerance (witness -> witnesses, lie -> lies).
function countWordOccurrences(haystack: string, term: string): number {
  if (!term) return 0;
  let count = 0;
  let i = haystack.indexOf(term);
  while (i !== -1) {
    const before = i > 0 ? haystack[i - 1] : undefined;
    let end = i + term.length;
    if (haystack[end] === "s" && !isWordChar(haystack[end + 1])) end += 1;
    else if (haystack[end] === "e" && haystack[end + 1] === "s" && !isWordChar(haystack[end + 2])) end += 2;
    if (!isWordChar(before) && !isWordChar(haystack[end])) {
      count++;
      if (count >= 20) break;
    }
    i = haystack.indexOf(term, i + 1);
  }
  return count;
}

export interface ScoredHit {
  n: number;
  score: number;
}

export async function searchNumbers(query: string, limit: number): Promise<{ hits: ScoredHit[]; total: number }> {
  const q = query.trim();
  if (!q) return { hits: [], total: 0 };
  const corpus = await loadCorpus();

  const hasArabic = /[\u0600-\u06FF]/.test(q);
  const STOPWORDS = new Set([
    "to", "of", "the", "and", "or", "in", "on", "for", "with", "a", "an",
    "is", "are", "was", "were", "be", "by", "at", "from", "that", "this",
    "it", "its", "he", "she", "they", "we", "you", "his", "her", "their",
    "our", "your", "my", "not", "no", "do", "does", "did", "will", "would",
    "can", "could", "should", "what", "which", "who", "whom", "when",
    "where", "why", "how", "said", "say", "says", "about", "islam",
  ]);
  const terms = [...new Set(q.toLowerCase().split(/[^a-z0-9']+/).filter((t) => t.length >= 2 && !STOPWORDS.has(t)))];
  const phrase = q.toLowerCase().replace(/\s+/g, " ").trim();

  const scored: ScoredHit[] = [];
  for (const item of corpus) {
    let score = 0;
    let matchedTerms = 0;
    if (hasArabic) {
      const c = countOccurrences(item.ar, q);
      if (c > 0) {
        matchedTerms = 1;
        score += Math.min(c, 3) * 15;
      }
    }
    for (const t of terms) {
      const c = countWordOccurrences(item.en, t);
      if (c > 0) {
        matchedTerms++;
        // The first few mentions carry the relevance; further repeats
        // (long texts, narrator chains) add only a little.
        score += Math.min(c, 3) * 10 + Math.min(c, 20) * 0.25;
      }
    }
    if (terms.length > 1 && phrase.length > 3 && item.en.includes(phrase)) score += 40;
    if (matchedTerms > 1) score += matchedTerms * 25; // matching more of the query matters most
    if (score > 0) scored.push({ n: item.n, score });
  }
  scored.sort((a, b) => b.score - a.score || a.n - b.n);
  return { hits: scored.slice(0, limit), total: scored.length };
}

export async function searchCards(
  query: string,
  limit = 20
): Promise<{ hadiths: HadithCard[]; total: number }> {
  const { hits, total } = await searchNumbers(query, limit);
  const hadiths: HadithCard[] = [];
  for (const h of hits) {
    const card = await getHadithByNumber(h.n);
    if (card) hadiths.push(card);
  }
  return { hadiths, total };
}

export async function topCardsForQuestion(question: string, limit = 8): Promise<HadithCard[]> {
  const { hadiths } = await searchCards(question, limit);
  return hadiths;
}
