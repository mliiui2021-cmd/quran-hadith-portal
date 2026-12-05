// Full-text search across all 16,546 ahadith.
//
// The corpus (every book's hadiths, plus each hadith's chapter title)
// is loaded once per server instance and kept in memory.
//
// Ranking is BM25, the standard search-engine formula:
//  - a word that is RARE in the collection counts for much more than a
//    common one ("backbiting" vs "messenger", "said", "allah"), which
//    the earlier hand-tuned scoring did not distinguish;
//  - repeated mentions count with diminishing returns, and long texts
//    (long narrator chains) are normalised for length, so a long
//    hadith cannot win on bulk;
//  - the CHAPTER TITLE is searched too, weighted up: the compiler's
//    chapter headings ("Warning against lying", "The rights of the
//    neighbour") are the best topic signal the collection has.
// Matching is whole-word with light stemming: "kindness" also finds
// "kind" and "kindly", "parents" finds "parent", "pray" finds "prayer"
// (an exact form scores a little higher than a related form). Matching
// more of the query's words and the exact phrase add further weight.
// Arabic queries match the Arabic text by substring (Arabic word forms
// vary too much for whole-word matching).

import { getBooks, getBookHadiths, getBookChapters, getHadithByNumber, type HadithCard, type HadithRecord } from "./source";

interface CorpusItem {
  n: number;
  en: string; // lowercased English, for matching
  ch: string; // lowercased chapter title
  ar: string; // Arabic text
  len: number; // English length in words, for BM25 length normalisation
}

let corpusCache: CorpusItem[] | null = null;
let avgLen = 120;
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
        const perBook: { recs: HadithRecord[]; chapters: Map<string, string> }[] = [];
        let failed = 0;
        const BATCH = 8;
        for (let i = 0; i < books.length; i += BATCH) {
          const slice = books.slice(i, i + BATCH);
          const part = await Promise.all(
            slice.map(async (b) => {
              try {
                const [recs, chapters] = await Promise.all([
                  getBookHadiths(b.book_number),
                  getBookChapters(b.book_number).catch(() => []),
                ]);
                return { recs, chapters: new Map(chapters.map((c) => [c.id, c.title_en ?? ""])) };
              } catch {
                failed++;
                return { recs: [] as HadithRecord[], chapters: new Map<string, string>() };
              }
            })
          );
          perBook.push(...part);
        }
        const items: CorpusItem[] = [];
        for (const { recs, chapters } of perBook) {
          for (const r of recs) {
            const en = (r.english_display ?? "").toLowerCase();
            items.push({
              n: r.hadith_number,
              en,
              ch: (chapters.get(r.chapter_id) ?? "").toLowerCase(),
              ar: r.arabic_display ?? "",
              len: en.split(/\s+/).length,
            });
          }
        }
        if (items.length) avgLen = items.reduce((t, x) => t + x.len, 0) / items.length;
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

const STOPWORDS = new Set([
  "to", "of", "the", "and", "or", "in", "on", "for", "with", "a", "an",
  "is", "are", "was", "were", "be", "by", "at", "from", "that", "this",
  "it", "its", "he", "she", "they", "we", "you", "his", "her", "their",
  "our", "your", "my", "not", "no", "do", "does", "did", "will", "would",
  "can", "could", "should", "what", "which", "who", "whom", "when",
  "where", "why", "how", "said", "say", "says", "about", "islam",
  "me", "i", "us", "them", "him", "has", "have", "had", "there", "any",
  "tell", "regarding", "according", "concerning", "mentioned",
]);

// The stem of a query word: common English suffixes removed, so the
// word's other forms can be matched ("kindness" -> "kind",
// "neighbours" -> "neighbour", "lying" -> "ly" is too short and falls
// back to the word itself). Deliberately light: only stems of 4+
// letters are used for related-form matching.
function stemOf(t: string): string {
  const rules: [RegExp, string][] = [
    [/iness$/, "y"], [/ness$/, ""], [/fulness$/, ""], [/ful$/, ""], [/ings?$/, ""],
    [/ied$/, "y"], [/ies$/, "y"], [/ed$/, ""], [/ers?$/, ""], [/ly$/, ""],
    [/ments?$/, ""], [/tions?$/, "t"], [/ence$/, ""], [/ance$/, ""], [/ity$/, ""],
    [/es$/, ""], [/s$/, ""], [/y$/, ""],
  ];
  for (const [re, rep] of rules) {
    if (re.test(t)) {
      const st = t.replace(re, rep);
      if (st.length >= 4) return st;
    }
  }
  return t;
}

// Irregular forms the stemmer cannot reach.
const IRREGULAR: Record<string, string[]> = {
  lying: ["lie", "lies", "lied", "liar", "liars", "lying", "falsehood"],
  lie: ["lie", "lies", "lied", "liar", "liars", "lying"],
  liar: ["lie", "lies", "lied", "liar", "liars", "lying"],
  neighbor: ["neighbour", "neighbours", "neighbor", "neighbors"],
  neighbors: ["neighbour", "neighbours", "neighbor", "neighbors"],
  honor: ["honour", "honours", "honor", "honored", "honoured"],
  children: ["child", "children"],
  child: ["child", "children"],
  women: ["woman", "women"],
  woman: ["woman", "women"],
  men: ["man", "men"],
};

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Endings that make a related form of the same word. A closed list, not
// "any few letters": "right" must reach "rights" but not "righteous",
// "kind" must reach "kindness" but not "kindred".
const SUFFIXES =
  "(?:s|es|ed|er|ers|ing|ings|ly|ily|ness|ful|fully|ment|ments|ity|ies|ied|y|ion|ions|ence|ences|ent|ently|ance|ant|ants|ive)?";

interface QueryTerm {
  term: string;
  exact: Set<string>; // forms counted as exact
  re: RegExp; // matches the word and its related forms
}

function buildTerm(term: string): QueryTerm {
  const exact = new Set<string>([term, term + "s", term + "es"]);
  const alts = IRREGULAR[term];
  if (alts) for (const a of alts) exact.add(a);
  // British and American spellings (neighbour/neighbor, honour/honor):
  // the translations use both.
  for (const f of [...exact]) {
    if (f.length >= 5 && f.includes("our")) exact.add(f.replace("our", "or"));
    else if (f.length >= 5 && /[^o]or/.test(f)) exact.add(f.replace(/([^o])or/, "$1our"));
  }
  const stem = stemOf(term);
  const parts = [...exact].map(escapeRe);
  // Related forms: the stem plus a known ending (kind -> kindly,
  // kindness; pray -> prayer, prayers). Only for stems of 4+ letters,
  // so short words do not sprawl ("lie" must not match "lien").
  if (stem.length >= 4) {
    parts.push(`${escapeRe(stem)}${SUFFIXES}`);
    if (stem.includes("our")) parts.push(`${escapeRe(stem.replace("our", "or"))}${SUFFIXES}`);
  }
  return { term, exact, re: new RegExp(`(?<![a-z0-9'])(?:${parts.join("|")})(?![a-z0-9'])`, "g") };
}

// Occurrences of a term in text: exact forms count 1, related forms 0.7.
function termFreq(text: string, qt: QueryTerm): number {
  let tf = 0;
  qt.re.lastIndex = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = qt.re.exec(text)) !== null) {
    tf += qt.exact.has(m[0]) ? 1 : 0.7;
    if (++n >= 30) break; // cap: very common words should not dominate
  }
  return tf;
}

export interface ScoredHit {
  n: number;
  score: number;
}

const K1 = 1.2;
const B = 0.75;
// A chapter-title match counts like 2 mentions in the text (once per
// title: a heading that repeats a common word must not dominate).
const TITLE_WEIGHT = 2;

export async function searchNumbers(query: string, limit: number): Promise<{ hits: ScoredHit[]; total: number }> {
  const q = query.trim();
  if (!q) return { hits: [], total: 0 };
  const corpus = await loadCorpus();
  const N = corpus.length || 1;

  const hasArabic = /[\u0600-\u06FF]/.test(q);
  const words = q.toLowerCase().split(/[^a-z0-9']+/).filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  const terms = [...new Set(words)].slice(0, 8).map(buildTerm);
  const phrase = q.toLowerCase().replace(/\s+/g, " ").trim();
  const arabicQ = hasArabic ? q.replace(/[^\u0600-\u06FF\s]/g, "").trim() : "";

  // Pass 1: term frequencies per document (only documents that match
  // something are kept), and document frequencies for the IDF.
  const df = new Array<number>(terms.length).fill(0);
  const matches: { i: number; tf: number[]; arabic: number }[] = [];
  for (let i = 0; i < corpus.length; i++) {
    const item = corpus[i];
    let any = false;
    const tf = new Array<number>(terms.length).fill(0);
    for (let j = 0; j < terms.length; j++) {
      const f = termFreq(item.en, terms[j]) + TITLE_WEIGHT * Math.min(termFreq(item.ch, terms[j]), 1);
      if (f > 0) {
        tf[j] = f;
        df[j]++;
        any = true;
      }
    }
    const arabic = arabicQ ? Math.min(countOccurrences(item.ar, arabicQ), 3) : 0;
    if (any || arabic) matches.push({ i, tf, arabic });
  }

  // Pass 2: BM25 + coverage and phrase bonuses.
  const idf = df.map((d) => Math.log(1 + (N - d + 0.5) / (d + 0.5)));
  const maxIdf = idf.reduce((t, x) => t + x, 0) || 1;
  const scored: ScoredHit[] = [];
  for (const { i, tf, arabic } of matches) {
    const item = corpus[i];
    const norm = K1 * (1 - B + (B * item.len) / avgLen);
    let score = 0;
    let covered = 0;
    let coveredIdf = 0;
    for (let j = 0; j < terms.length; j++) {
      if (!tf[j]) continue;
      covered++;
      coveredIdf += idf[j];
      score += (idf[j] * (tf[j] * (K1 + 1))) / (tf[j] + norm);
    }
    if (terms.length > 1) {
      // Matching more of the question matters most: scale by the share
      // of the query's (IDF-weighted) meaning that this hadith covers.
      score *= 0.4 + 0.6 * (coveredIdf / maxIdf);
      if (covered === terms.length && phrase.length > 3 && (item.en.includes(phrase) || item.ch.includes(phrase))) score *= 1.5;
    }
    if (arabic) score += arabic * 4;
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
