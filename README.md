# Quran & Hadith Portal — Tafheem ul Quran + Jami ul Kamil

An independent portal that answers a visitor's question from **two
sources together**:

1. **Tafheem-ul-Quran** by Sayyid Abul A'la Maududi, fetched live
   through the public MCP server of tafheemulquran.net
   (`https://tafheemulquran.net/mcp`, no authentication).
2. **Al-Jami' al-Kamil** by Shaykh Ziya-ur-Rahman Azmi — all 16,546
   ahadith, searched in full, data from the public files of
   jami-al-kamil.com.

With a free Gemini key set, an AI answer is written from ONLY the
retrieved passages, under two headings (Qur'an/Tafheem, then Hadith),
with citations. Without the key — or if the AI call fails — the page
still shows both sources' passages, so it never returns empty.

The page has three tabs: **Ask** (both sources together), **Qur'an**
(open an ayah by reference such as `2:153-157`, or search Tafheem by
topic, with Maududi's notes) and **Hadith** (open ahadith by number,
comma list or range, or browse the 66 books and their chapters). The website
itself can be switched between English and Urdu, and an About page
explains it in both. Urdu AI machine translation is available on
demand for any hadith, with a warning on every page (labelled as machine translation, saved
permanently after the first translation when Upstash is configured).

## Environment variables

- `GEMINI_API_KEY` — free key from https://aistudio.google.com/apikey.
  Switches on the AI-written combined answers.
- `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` — free Upstash
  database (https://console.upstash.com, no card) for permanent Urdu
  translation storage. Without them, Urdu uses local files (fine
  locally; on Vercel the translations are simply not persisted).
- `MYMEMORY_EMAIL` — optional, raises a fallback translator's quota.

See `.env.example`.

## Run locally

```bash
npm install
npm run build   # also runs `npm run data` first (see below)
npm run start
```

For `npm run dev`, run `npm run data` once first, or the portal fetches
the hadith files from the source at run time (slower).

## Speed and reliability

- **Bundled hadith data.** Before each build, `scripts/build-data.mjs`
  downloads the whole Jami collection from jami-al-kamil.com into one
  compact file, `data/jami/jami.json`, which is shipped inside the
  server functions. Search and lookups then read it from local disk, so
  a cold start no longer waits on 66 downloads. The file is generated
  on every build and not committed. If the source is down at build
  time, the build still succeeds and the portal falls back to fetching
  the source at run time.
- **Streamed answers.** `/api/combined-ask` streams NDJSON
  events: the passages from both sources first, then the AI answer
  piece by piece, so visitors read results while the answer is written.
- **Timeouts everywhere.** Every call to Gemini, Tafheem, the
  translators and Upstash has a hard timeout, so a stalled service
  degrades to a sources-only answer instead of hanging the request.

## Deploy (Vercel, free)

Create a new project, set the three environment variables above for
Production and Preview, framework preset Next.js, root directory at
the project root. Every answer credits its sources and links back to
tafheemulquran.net and jami-al-kamil.com on each item.

## How results are found and ranked

- **Hadith search** uses BM25 ranking (`lib/search.ts`): rare words
  weigh more than common ones, long texts are normalised for length,
  and each hadith's **chapter title** is searched too, weighted up.
  Words match their related forms (kindness/kind, pray/prayer) and
  British/American spellings (neighbour/neighbor).
- **Qur'an search** (`lib/tafheem.ts`): Tafheem's search needs every
  word to match, so the portal searches the whole topic and each of
  its words in parallel, then ranks the merged ayahs by how much of
  the question each one covers.
- **Ask** (with a Gemini key): every question is also expanded into
  three phrases in the translations' own vocabulary (`lib/intent.ts`),
  searched alongside the literal question. From that wider pool,
  Gemini picks the passages that answer the question by meaning
  (`lib/rerank.ts`). If that step fails, the keyword ranking stands.
- **Citations** in AI answers, like `[Quran 17:23]` or `[Hadith 1775]`,
  link to the cited card on the page.

## Notes on the sources

- Tafheem search is keyword-based; the portal reduces a question to
  its content words before searching, and falls back gracefully.
- Only passages the Tafheem server marks as Tafheem-ul-Quran are
  presented as Maududi's; comparative translations are labelled.
- The Tafheem endpoint can stall on a cold start; the client retries
  once with a fresh session before giving up for that request.
