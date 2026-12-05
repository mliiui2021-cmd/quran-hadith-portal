"use client";

import { useCallback, useEffect, useState } from "react";

interface HadithCard {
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

interface BookOpt { number: number; titleEn: string; titleAr: string; }
interface ChapterOpt { id: string; number: number; titleEn: string; titleAr: string; hadithCount: number; }

interface TafheemItem {
  surah: number;
  ayah: number;
  surahName: string;
  arabic: string;
  translation: string;
  comparative: boolean;
  url: string;
  notes: { note: number; text: string; url: string }[];
  urduText?: string;
  urduNotes?: { note: number; text: string; url: string }[];
}

// Which languages the result cards show — any combination.
interface LangShow { ar: boolean; en: boolean; ur: boolean; }
type AnswerLang = "en" | "ur" | "ar";

// The Ask routes stream NDJSON — one JSON event per line (see
// lib/stream.ts): the sources first, then the AI answer piece by piece.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readEvents(res: Response, onEvent: (e: any) => void): Promise<void> {
  if (!res.body) throw new Error("No response from the server");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
  if (buf.trim()) onEvent(JSON.parse(buf));
}

// Urdu machine translation goes through free translation services
// that block bursts: with Urdu switched on, a 20-result search would
// otherwise fire 20 translations at once. Run at most 3 at a time.
let urduActive = 0;
const urduQueue: (() => void)[] = [];
async function withUrduSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (urduActive >= 3) await new Promise<void>((resolve) => urduQueue.push(resolve));
  urduActive++;
  try {
    return await fn();
  } finally {
    urduActive--;
    urduQueue.shift()?.();
  }
}

function TafheemCard({ a, show }: { a: TafheemItem; show: LangShow }) {
  return (
    <article className="card" id={`q-${a.surah}-${a.ayah}`}>
      <div className="meta">
        <span className="num">Quran {a.surah}:{a.ayah}</span>
        <div className="book">Surah {a.surahName}</div>
        <div className="chapter">{a.comparative ? "Comparative translation" : "Tafheem-ul-Quran — Maududi"}</div>
      </div>
      {show.ar && <p className="arabic" lang="ar">{a.arabic}</p>}
      {show.en && <p className="english">{a.translation}</p>}
      {show.en && a.notes.map((n) => (
        <p className="english" key={n.note} style={{ fontSize: "0.95rem" }}>
          <b>Maududi's note {n.note}:</b> {n.text}
        </p>
      ))}
      {show.ur && a.urduText && (
        <>
          <div className="urdu" lang="ur">{a.urduText}</div>
          {(a.urduNotes ?? []).map((n) => (
            <div className="urdu" lang="ur" key={n.note} style={{ fontSize: "0.95rem" }}>{n.text}</div>
          ))}
          <div className="urdu-note">Tafheem-ul-Quran in Urdu — Maududi's original text, not a machine translation.</div>
        </>
      )}
      {show.ur && !a.urduText && (
        <div className="urdu-note">Urdu text for this ayah is fetched when you ask with Urdu switched on — ask again to load it.</div>
      )}
      <div className="actions">
        <a href={a.url} target="_blank" rel="noreferrer">Original at tafheemulquran.net ↗</a>
      </div>
    </article>
  );
}

function Card({ h, show }: { h: HadithCard; show: LangShow }) {
  const [urdu, setUrdu] = useState<string | null>(null);
  const [urduBusy, setUrduBusy] = useState(false);
  const [urduError, setUrduError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function loadUrdu() {
    setUrduBusy(true);
    setUrduError(null);
    try {
      const d = await withUrduSlot(async () => {
        const r = await fetch(`/api/urdu?n=${h.number}`);
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || "Translation failed");
        return body;
      });
      setUrdu(d.urdu);
    } catch (e) {
      setUrduError(e instanceof Error ? e.message : "Translation failed");
    } finally {
      setUrduBusy(false);
    }
  }

  // When the Urdu language toggle is on, load this card's Urdu
  // translation automatically (it is saved permanently after the
  // first translation, so later loads are instant).
  useEffect(() => {
    if (show.ur && !urdu && !urduError && !urduBusy) loadUrdu();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show.ur, h.number]);

  async function copyAll() {
    const text = `Hadith ${h.number} — Al-Jami' al-Kamil\n${h.bookTitleEn} | ${h.chapterTitleEn}\n\n${h.arabic}\n\n${h.english}${urdu ? `\n\n(UR — machine translation)\n${urdu}` : ""}\n\nSource: ${h.sourceUrl}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard unavailable */ }
  }

  function share() {
    const url = `${window.location.origin}/?n=${h.number}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    window.history.replaceState(null, "", `/?n=${h.number}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <article className="card" id={`h-${h.number}`}>
      <div className="meta">
        <span className="num">Hadith {h.number}</span>
        <div className="book">{h.bookTitleEn}</div>
        <div className="ar-line">{h.bookTitleAr}</div>
        <div className="chapter">{h.chapterTitleEn}</div>
        <div className="ar-line">{h.chapterTitleAr}</div>
      </div>

      {show.ar && <p className="arabic" lang="ar">{h.arabic}</p>}
      {show.en && <p className="english">{h.english}</p>}

      {urdu && (
        <>
          <div className="urdu" lang="ur">{urdu}</div>
          <div className="urdu-note">Machine translation (Urdu) — for understanding only, not a scholarly translation.</div>
        </>
      )}
      {show.ur && !urdu && urduBusy && <div className="urdu-note">Urdu translation loading…</div>}
      {urduError && <div className="urdu-note" style={{ color: "#8c2b2b" }}>Urdu failed: {urduError}</div>}

      <div className="actions">
        {!urdu && !show.ur && (
          <button className="urdu-btn" onClick={loadUrdu} disabled={urduBusy}>
            {urduBusy ? "Translating…" : "اردو ترجمہ — Urdu translation"}
          </button>
        )}
        <button onClick={copyAll}>{copied ? "Copied ✓" : "Copy"}</button>
        <button onClick={share}>Share link</button>
        <a href={h.sourceUrl} target="_blank" rel="noreferrer">Original at jami-al-kamil.com ↗</a>
      </div>
    </article>
  );
}


// Citations in AI answers — [Quran 2:153], [Quran 29:8, 31:14],
// [Hadith 4201], [Hadith 12, 34], even [Quran 2:153; Hadith 12] — become
// links that jump to the cited card below the answer. A cited hadith
// that is not on the page links to its page at jami-al-kamil.com.
const CITE_RE = /\[((?:Quran|Qur'an|Qur’an|Hadith)[^\]]*)\]/g;

function renderCitation(body: string, onPage: Set<string>, key: string) {
  const out: React.ReactNode[] = [];
  let kind: "q" | "h" | null = null;
  body.split(/([,;]\s*)/).forEach((part, i) => {
    if (/^[,;]\s*$/.test(part)) {
      out.push(part);
      return;
    }
    if (/^\s*(?:Quran|Qur'an|Qur’an)/i.test(part)) kind = "q";
    else if (/^\s*Hadith/i.test(part)) kind = "h";
    const ref = kind === "q" ? part.match(/(\d{1,3}):(\d{1,3})/) : kind === "h" ? part.match(/(\d{1,5})/) : null;
    if (!ref) {
      out.push(part);
      return;
    }
    const id = kind === "q" ? `q-${ref[1]}-${ref[2]}` : `h-${ref[1]}`;
    if (onPage.has(id)) {
      out.push(<a key={`${key}-${i}`} href={`#${id}`} className="cite">{part}</a>);
    } else if (kind === "h") {
      out.push(
        <a key={`${key}-${i}`} href={`https://jami-al-kamil.com/hadith/${ref[1]}`} target="_blank" rel="noreferrer" className="cite">{part}</a>
      );
    } else {
      out.push(part);
    }
  });
  return <span key={key} className="cite-group">[{out}]</span>;
}

function renderCitations(text: string, onPage: Set<string>, keyBase: string) {
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  CITE_RE.lastIndex = 0;
  while ((m = CITE_RE.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(renderCitation(m[1], onPage, `${keyBase}-c${m.index}`));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderInline(text: string, keyBase: string, onPage: Set<string>) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((p, i) => {
    const k = `${keyBase}-${i}`;
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <b key={k}>{renderCitations(p.slice(2, -2), onPage, k)}</b>;
    if (p.startsWith("*") && p.endsWith("*") && p.length > 2) return <i key={k}>{renderCitations(p.slice(1, -1), onPage, k)}</i>;
    return <span key={k}>{renderCitations(p, onPage, k)}</span>;
  });
}

// AI answers arrive with light Markdown (### headings, **bold**, *italic*).
// Render it properly instead of showing the raw symbols.
function AnswerText({ text, onPage }: { text: string; onPage: Set<string> }) {
  return (
    <>
      {text.split("\n").map((raw, i) => {
        const line = raw.trim();
        if (!line) return null;
        const h = line.match(/^#{1,4}\s+(.*)$/);
        if (h) return <div key={i} className="answer-title" style={{ marginTop: i ? 12 : 0 }}>{renderInline(h[1], `h${i}`, onPage)}</div>;
        const b = line.match(/^[-*\u2022]\s+(.*)$/);
        if (b) return <div key={i} style={{ paddingInlineStart: 16 }}>\u2022 {renderInline(b[1], `b${i}`, onPage)}</div>;
        return <div key={i}>{renderInline(line, `p${i}`, onPage)}</div>;
      })}
    </>
  );
}

export default function Home() {
  // Language choices, set once at the top and applied everywhere:
  // which texts the cards show (any combination) and the language the
  // AI answer is written in. Remembered in the browser.
  const [show, setShow] = useState<LangShow>({ ar: true, en: true, ur: false });
  const [answerLang, setAnswerLang] = useState<AnswerLang>("en");

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("qhp-langs");
      if (!raw) return;
      const p = JSON.parse(raw) as { show?: Partial<LangShow>; answerLang?: string };
      if (p.show && (p.show.ar || p.show.en || p.show.ur)) {
        setShow({ ar: !!p.show.ar, en: !!p.show.en, ur: !!p.show.ur });
      }
      if (p.answerLang === "ur" || p.answerLang === "ar" || p.answerLang === "en") {
        setAnswerLang(p.answerLang);
      }
    } catch { /* keep defaults */ }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem("qhp-langs", JSON.stringify({ show, answerLang }));
    } catch { /* storage unavailable */ }
  }, [show, answerLang]);

  function toggleLang(k: keyof LangShow) {
    setShow((prev) => {
      const next = { ...prev, [k]: !prev[k] };
      return next.ar || next.en || next.ur ? next : prev; // keep at least one language on
    });
  }

  const [mode, setMode] = useState<"combined" | "tafheem" | "number" | "topic" | "ask">("combined");
  const [input, setInput] = useState("");
  const [results, setResults] = useState<HadithCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [sBusy, setSBusy] = useState<"" | "search" | "ask">("");
  const [tfBusy, setTfBusy] = useState<"" | "search" | "ref">("");
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [answerNote, setAnswerNote] = useState<string | null>(null);
  const [matchTotal, setMatchTotal] = useState<number | null>(null);

  const [cQuestion, setCQuestion] = useState("");
  const [cAnswer, setCAnswer] = useState<string | null>(null);
  const [cNote, setCNote] = useState<string | null>(null);
  const [cTafheem, setCTafheem] = useState<TafheemItem[]>([]);
  const [cHadiths, setCHadiths] = useState<HadithCard[]>([]);
  // True while the AI answer is still being written (the sources are
  // already on screen by then).
  const [cWriting, setCWriting] = useState(false);
  const [writing, setWriting] = useState(false);

  // Cards on the page that answer citations can link to.
  const cOnPage = new Set<string>([
    ...cTafheem.map((a) => `q-${a.surah}-${a.ayah}`),
    ...cHadiths.map((h) => `h-${h.number}`),
  ]);

  const [tfQuery, setTfQuery] = useState("");
  const [tfRef, setTfRef] = useState("");
  const [tfItems, setTfItems] = useState<TafheemItem[]>([]);
  const [tfNote, setTfNote] = useState<string | null>(null);

  function switchMode(m: "combined" | "tafheem" | "number" | "topic" | "ask") {
    if (m === mode) return;
    setMode(m);
    setError(null);
    setAnswer(null);
    setAnswerNote(null);
    setMatchTotal(null);
    // The Jami tabs share one result list: clear it so one tab's
    // results never appear under another.
    setResults([]);
  }

  async function doCombinedAsk() {
    if (cQuestion.trim().length < 4) return;
    setBusy(true);
    setCWriting(false);
    setError(null);
    setCAnswer(null);
    setCNote(null);
    setCTafheem([]);
    setCHadiths([]);
    try {
      const r = await fetch("/api/combined-ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: cQuestion.trim(), answerLang, urdu: show.ur }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || "Ask failed");
      }
      const notes: string[] = [];
      await readEvents(r, (e) => {
        if (e.type === "sources") {
          setCTafheem(e.tafheem ?? []);
          setCHadiths(e.hadiths ?? []);
          if (e.note) notes.push(e.note);
          setCNote(notes.join(" ") || null);
          setBusy(false);
          setCWriting(!!e.aiComing);
        } else if (e.type === "urdu") {
          const byRef = new Map<string, Partial<TafheemItem>>(
            (e.items ?? []).map((u: TafheemItem) => [`${u.surah}:${u.ayah}`, u])
          );
          setCTafheem((prev) => prev.map((a) => ({ ...a, ...(byRef.get(`${a.surah}:${a.ayah}`) ?? {}) })));
        } else if (e.type === "answer") {
          setCAnswer((prev) => (prev ?? "") + e.text);
        } else if (e.type === "answer-failed") {
          setCAnswer(null);
        } else if (e.type === "done") {
          if (e.note) notes.push(e.note);
          setCNote(notes.join(" ") || null);
          setCWriting(false);
        } else if (e.type === "error") {
          throw new Error(e.error || "Ask failed");
        }
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ask failed");
    } finally {
      setBusy(false);
      setCWriting(false);
    }
  }

  async function tfFetch(params: string, which: "search" | "ref") {
    setTfBusy(which);
    setError(null);
    setTfNote(null);
    setTfItems([]);
    try {
      const r = await fetch(`/api/tafheem?${params}&ur=${show.ur ? 1 : 0}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Tafheem fetch failed");
      setTfItems(d.items ?? []);
      if ((d.items ?? []).length === 0) setTfNote("No ayahs matched. Try simpler English words.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tafheem fetch failed");
    } finally {
      setTfBusy("");
    }
  }

  function doTfSearch() {
    if (tfQuery.trim().length >= 2) tfFetch(`q=${encodeURIComponent(tfQuery.trim())}`, "search");
  }

  function doTfRef() {
    if (tfRef.trim()) tfFetch(`ref=${encodeURIComponent(tfRef.trim())}`, "ref");
  }

  async function doSearch() {
    if (query.trim().length < 2) return;
    setSBusy("search");
    setError(null);
    setAnswer(null);
    setAnswerNote(null);
    setMatchTotal(null);
    try {
      const r = await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Search failed");
      setResults(d.hadiths);
      setMatchTotal(d.total);
      if (d.total === 0) setError("No ahadith matched those words. Try simpler words.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Search failed");
    } finally {
      setSBusy("");
    }
  }

  async function doAsk() {
    if (query.trim().length < 4) return;
    setSBusy("ask");
    setWriting(false);
    setError(null);
    setAnswer(null);
    setAnswerNote(null);
    setMatchTotal(null);
    try {
      const r = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: query.trim(), answerLang }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || "Ask failed");
      }
      await readEvents(r, (e) => {
        if (e.type === "sources") {
          setResults(e.hadiths ?? []);
          setWriting(!!e.aiComing);
        } else if (e.type === "answer") {
          setAnswer((prev) => (prev ?? "") + e.text);
        } else if (e.type === "answer-failed") {
          setAnswer(null);
        } else if (e.type === "done") {
          setAnswerNote(e.note ?? null);
          setWriting(false);
        } else if (e.type === "error") {
          throw new Error(e.error || "Ask failed");
        }
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ask failed");
    } finally {
      setSBusy("");
      setWriting(false);
    }
  }

  const jOnPage = new Set<string>(results.map((h) => `h-${h.number}`));

  const [books, setBooks] = useState<BookOpt[]>([]);
  const [bookSel, setBookSel] = useState<number>(1);
  const [chapters, setChapters] = useState<ChapterOpt[]>([]);
  const [chapterSel, setChapterSel] = useState<string>("");

  const fetchNumbers = useCallback(async (nums: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/hadith?nums=${encodeURIComponent(nums)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Fetch failed");
      setResults(d.hadiths);
      if (d.missing?.length) setError(`Not found: ${d.missing.join(", ")}`);
      if (d.hadiths.length === 0) setError("No ahadith found for that input.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fetch failed");
    } finally {
      setBusy(false);
    }
  }, []);

  // Deep link: /?n=25 or /?n=1,25,100-105
  useEffect(() => {
    const n = new URLSearchParams(window.location.search).get("n");
    if (n) {
      setMode("number");
      setInput(n);
      fetchNumbers(n);
    }
  }, [fetchNumbers]);

  useEffect(() => {
    fetch("/api/books")
      .then((r) => r.json())
      .then((d) => setBooks(d.books ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (mode !== "topic") return;
    setChapters([]);
    setChapterSel("");
    fetch(`/api/book/${bookSel}`)
      .then((r) => r.json())
      .then((d) => {
        setChapters(d.chapters ?? []);
        if (d.chapters?.length) setChapterSel(d.chapters[0].id);
      })
      .catch(() => {});
  }, [mode, bookSel]);

  async function loadChapter() {
    if (!chapterSel) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/chapter?book=${bookSel}&chapterId=${chapterSel}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Fetch failed");
      setResults(d.hadiths);
      if (d.hadiths.length === 0) setError("This chapter returned no ahadith.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fetch failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap">
      <header className="site">
        <div className="ar-title">تفہیم القرآن · الجامع الكامل</div>
        <h1>Quran &amp; Hadith Portal</h1>
        <p>Ask a question and get an answer from two sources together — Maududi's Tafheem-ul-Quran and the 16,546 ahadith of Al-Jami' al-Kamil by Shaykh Ziya-ur-Rahman Azmi — with every source cited. Tafheem-ul-Quran also has its own tab, and the Jami collection can be browsed by number or topic, with Urdu translation on demand.</p>
      </header>

      <div className="langbar">
        <span className="lang-label">Show texts:</span>
        <button className={show.ar ? "on" : ""} onClick={() => toggleLang("ar")}>العربية Arabic</button>
        <button className={show.en ? "on" : ""} onClick={() => toggleLang("en")}>English</button>
        <button className={show.ur ? "on" : ""} onClick={() => toggleLang("ur")}>اردو Urdu</button>
        <span className="lang-label">Answer in:</span>
        <select value={answerLang} onChange={(e) => setAnswerLang(e.target.value as AnswerLang)} aria-label="Answer language">
          <option value="en">English</option>
          <option value="ur">اردو (Urdu)</option>
          <option value="ar">العربية (Arabic)</option>
        </select>
      </div>

      <div className="tabs">
        <button className={mode === "combined" ? "active" : ""} onClick={() => switchMode("combined")}>Ask (Quran + Hadith)</button>
        <button className={mode === "tafheem" ? "active" : ""} onClick={() => switchMode("tafheem")}>Tafheem ul Quran</button>
        <button className={mode === "number" ? "active" : ""} onClick={() => switchMode("number")}>Jami by Number</button>
        <button className={mode === "topic" ? "active" : ""} onClick={() => switchMode("topic")}>Jami by Topic</button>
        <button className={mode === "ask" ? "active" : ""} onClick={() => switchMode("ask")}>Jami Search</button>
      </div>

      {mode === "combined" ? (
        <div className="panel">
          <label htmlFor="cq">Ask a question — answered from Tafheem-ul-Quran and Jami ul Kamil together</label>
          <input
            id="cq" type="text" placeholder="e.g. What is said about kindness to parents?"
            value={cQuestion}
            onChange={(e) => setCQuestion(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && cQuestion.trim().length >= 4 && doCombinedAsk()}
          />
          <div className="hint">Both sources are searched live; the first question can take a little longer.</div>
          <button className="go" disabled={busy || cWriting || cQuestion.trim().length < 4} onClick={doCombinedAsk}>
            {busy ? "Searching both sources…" : cWriting ? "Writing the answer…" : "Ask"}
          </button>
        </div>
      ) : mode === "ask" ? (
        <div className="panel">
          <label htmlFor="q">Search all 16,546 ahadith, or ask a question</label>
          <input
            id="q" type="text" placeholder="e.g. patience  ·  kindness to parents"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && query.trim().length >= 2 && doSearch()}
          />
          <div className="hint">Search in English, Urdu, Roman Urdu or Arabic. The first search can take a few seconds while the whole collection loads.</div>
          <div className="btn-row">
            <button className="go" disabled={sBusy !== "" || query.trim().length < 2} onClick={doSearch}>
              {sBusy === "search" ? "Working…" : "Search the ahadith"}
            </button>
            <button className="go" disabled={sBusy !== "" || query.trim().length < 4} onClick={doAsk}>
              {sBusy === "ask" ? (writing ? "Writing the answer…" : "Working…") : "Ask a question (AI)"}
            </button>
          </div>
        </div>
      ) : mode === "number" ? (
        <div className="panel">
          <label htmlFor="nums">Hadith number(s)</label>
          <input
            id="nums" type="text" placeholder="e.g. 1  ·  1, 25, 100  ·  100-105"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && input.trim() && fetchNumbers(input)}
          />
          <div className="hint">One number, several numbers with commas, or a range — up to 50 at a time.</div>
          <button className="go" disabled={busy || !input.trim()} onClick={() => fetchNumbers(input)}>
            {busy ? "Fetching…" : "Fetch Ahadith"}
          </button>
        </div>
      ) : mode === "tafheem" ? (
        <div className="panel">
          <label htmlFor="tfq">Search Tafheem-ul-Quran by topic</label>
          <input
            id="tfq" type="text" placeholder="e.g. patience  ·  gratitude  ·  justice"
            value={tfQuery}
            onChange={(e) => setTfQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && tfQuery.trim().length >= 2 && doTfSearch()}
          />
          <button className="go" disabled={tfBusy !== "" || tfQuery.trim().length < 2} onClick={doTfSearch}>
            {tfBusy === "search" ? "Searching…" : "Search Tafheem"}
          </button>
          <label htmlFor="tfr" style={{ marginTop: "1rem" }}>…or open an ayah directly</label>
          <input
            id="tfr" type="text" placeholder="Surah:Ayah — e.g. 2:153  ·  2:153-155"
            value={tfRef}
            onChange={(e) => setTfRef(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && tfRef.trim() && doTfRef()}
          />
          <button className="go" disabled={tfBusy !== "" || !tfRef.trim()} onClick={doTfRef}>
            {tfBusy === "ref" ? "Loading…" : "Open Ayah"}
          </button>
          <div className="hint">Ayahs are shown with Maududi's translation and his explanatory notes, in the languages switched on above.</div>
        </div>
      ) : (
        <div className="panel">
          <label htmlFor="book">Book (66 books of the collection)</label>
          <select id="book" value={bookSel} onChange={(e) => setBookSel(parseInt(e.target.value, 10))}>
            {books.map((b) => (
              <option key={b.number} value={b.number}>{b.titleEn}</option>
            ))}
          </select>
          <label htmlFor="chapter">Chapter</label>
          <select id="chapter" value={chapterSel} onChange={(e) => setChapterSel(e.target.value)}>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.titleEn} ({c.hadithCount} ahadith)
              </option>
            ))}
          </select>
          <button className="go" disabled={busy || !chapterSel} onClick={loadChapter}>
            {busy ? "Loading…" : "Load Chapter Ahadith"}
          </button>
        </div>
      )}

      {error && <div className="error">{error}</div>}
      {busy && <div className="loading">Loading…</div>}

      {mode === "combined" && (cAnswer || cWriting) && (
        <div className="answer-box" dir={answerLang === "en" ? "ltr" : "rtl"} style={answerLang === "en" ? undefined : { textAlign: "right" }}>
          <div className="answer-title">Answer — from the sources below</div>
          {cAnswer ? <AnswerText text={cAnswer} onPage={cOnPage} /> : <div className="writing">Reading the passages below and writing the answer…</div>}
          <div className="urdu-note">AI-written summary of the listed passages only — always verify against the sources themselves.</div>
        </div>
      )}
      {mode === "combined" && cNote && <div className="loading">{cNote}</div>}
      {mode === "combined" && cTafheem.length > 0 && (
        <>
          <h2 className="group-title">From the Qur'an — Tafheem ul Quran</h2>
          {cTafheem.map((a) => (
            <TafheemCard key={`${a.surah}-${a.ayah}`} a={a} show={show} />
          ))}
        </>
      )}
      {mode === "combined" && cHadiths.length > 0 && (
        <>
          <h2 className="group-title">From the Hadith — Jami ul Kamil</h2>
          {cHadiths.map((h) => (
            <Card key={h.number} h={h} show={show} />
          ))}
        </>
      )}

      {mode === "tafheem" && tfNote && <div className="loading">{tfNote}</div>}
      {mode === "tafheem" && tfItems.map((a) => (
        <TafheemCard key={`${a.surah}-${a.ayah}`} a={a} show={show} />
      ))}

      {(mode === "number" || mode === "topic" || mode === "ask") && (answer || writing) && (
        <div className="answer-box" dir={answerLang === "en" ? "ltr" : "rtl"} style={answerLang === "en" ? undefined : { textAlign: "right" }}>
          <div className="answer-title">Answer — from the ahadith below</div>
          {answer ? <AnswerText text={answer} onPage={jOnPage} /> : <div className="writing">Reading the ahadith below and writing the answer…</div>}
          <div className="urdu-note">AI-written summary of the listed ahadith only — always verify against the ahadith themselves.</div>
        </div>
      )}
      {(mode === "number" || mode === "topic" || mode === "ask") && answerNote && <div className="loading">{answerNote}</div>}
      {(mode === "number" || mode === "topic" || mode === "ask") && matchTotal !== null && matchTotal > 0 && (
        <div className="loading">{matchTotal} ahadith matched — showing the top {results.length}.</div>
      )}

      {(mode === "number" || mode === "topic" || mode === "ask") && results.map((h) => (
        <Card key={h.number} h={h} show={show} />
      ))}

      <section className="about">
        <h2 className="group-title">About this app</h2>
        <p className="english">
          <b>Quran &amp; Hadith Portal</b> — a free web app that brings two trusted sources together: <i>Tafheem-ul-Quran</i> by
          Sayyid Abul A'la Maududi and <i>Al-Jami' al-Kamil</i>, the 16,546 authenticated ahadith collected by Shaykh
          Ziya-ur-Rahman Azmi. Ask a question and receive an answer drawn from both sources together, with every point
          cited. You can also search Tafheem by topic or open any ayah together with the explanatory notes of Tafheem-ul-Quran, and browse or search the
          ahadith by number, book or topic. Everything works in Arabic, English and Urdu, in any combination — and
          answers can be written in the language you choose. The Urdu of the Qur'an section is the original text of Tafheem-ul-Quran; Urdu for the ahadith is machine translation, clearly labelled. A companion site,{" "}
          <a href="https://jami-portal.vercel.app" target="_blank" rel="noreferrer">jami-portal.vercel.app</a>, offers
          the Jami collection on its own.
        </p>
        <div className="urdu" lang="ur">
          <b>قرآن و حدیث پورٹل</b> — ایک مفت ویب ایپ جو دو معتبر ذرائع کو یکجا کرتی ہے: سید ابوالاعلیٰ مودودیؒ کی <i>تفہیم القرآن</i> اور
          شیخ ضیاء الرحمن اعظمیؒ کی مرتب کردہ 16,546 صحیح احادیث کا مجموعہ <i>الجامع الکامل</i>۔ سوال پوچھیں اور دونوں ذرائع سے ماخوذ جواب
          حاصل کریں، ہر بات کے حوالے کے ساتھ۔ آپ تفہیم میں موضوع کے اعتبار سے تلاش بھی کر سکتے ہیں یا تفہیم القرآن کے حواشی کے ساتھ کوئی بھی
          آیت کھول سکتے ہیں، اور احادیث کو نمبر، کتاب یا موضوع کے اعتبار سے دیکھ اور تلاش کر سکتے ہیں۔ تمام مواد عربی، انگریزی اور اردو
          میں، کسی بھی امتزاج میں دستیاب ہے — اور جواب آپ کی منتخب زبان میں لکھا جا سکتا ہے۔ قرآن کے حصے کی اردو تفہیم القرآن کا اصل متن ہے؛
          احادیث کی اردو مشینی ترجمہ ہے، جس کی وضاحت ساتھ درج ہے۔
        </div>
        <p className="arabic" lang="ar" style={{ fontSize: "1.05rem" }}>
          <b>بوابة القرآن والحديث</b> — تطبيق ويب مجاني يجمع بين مصدرين موثوقين: <i>تفهيم القرآن</i> للسيد أبي الأعلى المودودي،
          و<i>الجامع الكامل</i> الذي يضم 16,546 حديثًا صحيحًا جمعها الشيخ ضياء الرحمن الأعظمي. اطرح سؤالًا واحصل على إجابة مستمدة من
          المصدرين معًا، مع توثيق كل نقطة بمصدرها. ويمكنك أيضًا البحث في التفهيم بحسب الموضوع أو فتح أي آية مع حواشي تفهيم القرآن التفسيرية، وتصفح
          الأحاديث والبحث فيها بحسب الرقم أو الكتاب أو الموضوع. كل شيء متاح بالعربية والإنجليزية والأردية، بأي تركيبة تختارها — ويمكن
          كتابة الإجابات باللغة التي تفضلها. أما أردية قسم القرآن فهي النص الأصلي لتفهيم القرآن؛ وأردية الأحاديث ترجمة آلية موضَّحة بذلك.
        </p>
      </section>

      <footer className="site">
        Quran text and tafseer: <i>Tafheem-ul-Quran</i> by Sayyid Abul A'la Maududi, served via <a href="https://tafheemulquran.net" target="_blank" rel="noreferrer">tafheemulquran.net</a>.
        <br />Hadith text: <i>Al-Jāmiʿ al-Kāmil fī al-Ḥadīth al-Ṣaḥīḥ al-Shāmil</i> by Shaykh Ḍiyāʾ al-Raḥmān al-Aʿẓamī,
        served via <a href="https://jami-al-kamil.com" target="_blank" rel="noreferrer">jami-al-kamil.com</a> (English translation: Sadman Zarif Talha).
        <br />Urdu is machine translation, provided for understanding only.
      </footer>
    </div>
  );
}
