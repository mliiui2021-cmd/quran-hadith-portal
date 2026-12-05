"use client";

import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ABOUT, HADITH_URDU_WARNING, STRINGS, type Strings, type UiLang } from "./strings";

// The interface language (English or Urdu) for every component.
const UiCtx = createContext<Strings>(STRINGS.en);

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
interface Note { note: number; text: string; url: string; }

interface TafheemItem {
  surah: number;
  ayah: number;
  surahName: string;
  arabic: string;
  translation: string;
  comparative: boolean;
  url: string;
  notes: Note[];
  urduText?: string;
  urduNotes?: Note[];
}

// Which texts the passages show, in any combination.
interface LangShow { ar: boolean; en: boolean; ur: boolean; }
type AnswerLang = "en" | "ur" | "ar";
type Tab = "ask" | "quran" | "hadith" | "about";

// ───────── Streaming ─────────

// The Ask route streams NDJSON, one JSON event per line (lib/stream.ts):
// the passages first, then the AI answer piece by piece.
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

// Urdu machine translation goes through free services that block
// bursts: run at most 3 at a time.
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

// ───────── Icons (one stroke family) ─────────

function Icon({ d, label }: { d: string; label?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden={label ? undefined : true} role={label ? "img" : undefined} aria-label={label}>
      <path d={d} />
    </svg>
  );
}
const I = {
  arrow: "M5 12h14M13 6l6 6-6 6",
  copy: "M9 9h10v10H9zM5 15V5h10",
  check: "M5 12.5l4.5 4.5L19 7",
  share: "M12 3v12M7 8l5-5 5 5M5 14v5h14v-5",
  out: "M14 4h6v6M20 4l-9 9M18 14v5H5V6h5",
  spin: "M12 3a9 9 0 1 0 9 9",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
  book: "M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5C4.7 20 4 19.3 4 18.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z",
};

function GoButton({ busy, disabled, onClick, label, busyLabel, className = "go" }: {
  busy: boolean; disabled: boolean; onClick: () => void; label: string; busyLabel: string; className?: string;
}) {
  return (
    <button type="submit" className={className} disabled={disabled} onClick={onClick} aria-busy={busy || undefined}>
      {busy ? (
        <>
          <span className="spin" style={{ display: "inline-flex" }}><Icon d={I.spin} /></span>
          <span>{busyLabel}</span>
        </>
      ) : (
        <>
          <span>{label}</span>
          <Icon d={I.arrow} />
        </>
      )}
    </button>
  );
}

// ───────── Copy and share ─────────

function useFlag(ms = 1800): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  return [on, () => {
    setOn(true);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setOn(false), ms);
  }];
}

async function shareLink(path: string, title: string, done: () => void) {
  const url = `${window.location.origin}${path}`;
  try {
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    done();
  } catch { /* share sheet closed or clipboard unavailable */ }
}

function Tools({ copyText, sharePath, shareTitle, source, sourceLabel, extra }: {
  copyText: () => string; sharePath: string; shareTitle: string; source: string; sourceLabel: string; extra?: React.ReactNode;
}) {
  const t = useContext(UiCtx);
  const [copied, flagCopied] = useFlag();
  const [shared, flagShared] = useFlag();
  return (
    <div className="tools">
      {extra}
      <button className="tool" onClick={async () => {
        try { await navigator.clipboard.writeText(copyText()); flagCopied(); } catch { /* clipboard unavailable */ }
      }}>
        <Icon d={copied ? I.check : I.copy} />{copied ? t.copied : t.copy}
      </button>
      <button className="tool" onClick={() => shareLink(sharePath, shareTitle, flagShared)}>
        <Icon d={shared ? I.check : I.share} />{shared ? t.linkCopied : t.share}
      </button>
      <a className="tool" href={source} target="_blank" rel="noreferrer">
        <Icon d={I.out} />{sourceLabel}
      </a>
      <span className="visually-hidden" aria-live="polite">{copied ? t.copied : shared ? t.linkCopied : ""}</span>
    </div>
  );
}

// ───────── Marking the question's words in a passage ─────────

const STOP = new Set("what which when where does about with from that this have there their they them said says your into also does should would could whom whose than then were been being will shall upon according quran hadith islam allah prophet".split(" "));

function hitTerms(question: string): RegExp | null {
  if (!/^[\x00-\x7F’‘“”]*$/.test(question)) return null; // English questions only
  const stems = Array.from(new Set(
    question.toLowerCase().split(/[^a-z']+/)
      .filter((w) => w.length >= 4 && !STOP.has(w))
      .map((w) => w.replace(/'s$/, "").replace(/(ness|ings?|ed|es|s)$/, ""))
      .filter((s) => s.length >= 4)
  ));
  if (!stems.length) return null;
  return new RegExp(`\\b(${stems.map((s) => s.replace(/[^a-z]/g, "")).join("|")})[a-z]*`, "gi");
}

function marked(text: string, re: RegExp | null, key: string): React.ReactNode {
  if (!re) return text;
  const out: React.ReactNode[] = [];
  let last = 0;
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<mark className="hit" key={`${key}-${m.index}`}>{m[0]}</mark>);
    last = m.index + m[0].length;
  }
  if (last === 0) return text;
  out.push(text.slice(last));
  return out;
}

// ───────── Maududi's note marks ─────────

// "[22]" in a translation is Maududi's note 22. When the note came with
// the ayah it becomes a button that unfolds it; otherwise a plain mark.
function NotedText({ text, notes, open, toggle, re, k }: {
  text: string; notes: Note[]; open: Set<number>; toggle: (n: number) => void; re: RegExp | null; k: string;
}) {
  const have = new Set(notes.map((n) => n.note));
  return (
    <>
      {text.split(/\[(\d{1,4})\]/).map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{marked(part, re, `${k}${i}`)}</Fragment>;
        const n = Number(part);
        return have.has(n) ? (
          <button key={i} className="nm" aria-expanded={open.has(n)} aria-label={`Maududi's note ${n}`} onClick={() => toggle(n)}>{n}</button>
        ) : (
          <span key={i} className="nm" aria-hidden="true">{n}</span>
        );
      })}
    </>
  );
}

// ───────── Passages ─────────

function QuranPassage({ a, show, re }: { a: TafheemItem; show: LangShow; re: RegExp | null }) {
  const t = useContext(UiCtx);
  const [openEn, setOpenEn] = useState<Set<number>>(new Set());
  const [openUr, setOpenUr] = useState<Set<number>>(new Set());
  const flip = (set: React.Dispatch<React.SetStateAction<Set<number>>>) => (n: number) =>
    set((prev) => { const s = new Set(prev); if (s.has(n)) s.delete(n); else s.add(n); return s; });
  const ref = `${a.surah}:${a.ayah}`;
  const urdu = a.urduText?.replace(/^\s*\d+\.\s*/, "");
  const enNotes = a.notes.filter((n) => openEn.has(n.note));
  const urNotes = (a.urduNotes ?? []).filter((n) => openUr.has(n.note));

  return (
    <article className="passage q" id={`q-${a.surah}-${a.ayah}`} tabIndex={-1} aria-label={`Qur'an ${ref}`}>
      <header className="rhead">
        <span className="ref">{ref}</span>
        {/[\u0600-\u06FF]/.test(a.surahName) ? <span className="where" lang="ar" dir="rtl">سورة {a.surahName.replace(/^سورة\s*/, "")}</span> : <span className="where">{t.surah} {a.surahName}</span>}
        {a.comparative && <span className="tag">{t.comparative}</span>}
      </header>
      {show.ar && <p className="ar" lang="ar" dir="rtl">{a.arabic}</p>}
      {show.en && (
        <>
          <p className="en" lang="en" dir="ltr"><NotedText text={a.translation} notes={a.notes} open={openEn} toggle={flip(setOpenEn)} re={re} k="e" /></p>
          {enNotes.length > 0 && (
            <div className="notes" lang="en" dir="ltr">
              {enNotes.map((n) => <p className="note" key={n.note}><b>Note {n.note}</b>{n.text}</p>)}
            </div>
          )}
        </>
      )}
      {show.ur && urdu && (
        <>
          <p className="ur" lang="ur" dir="rtl"><NotedText text={urdu} notes={a.urduNotes ?? []} open={openUr} toggle={flip(setOpenUr)} re={null} k="u" /></p>
          {urNotes.length > 0 && (
            <div className="notes" lang="ur" dir="rtl">
              {urNotes.map((n) => <p className="note ur-note" key={n.note}><b>حاشیہ {n.note}</b>{n.text}</p>)}
            </div>
          )}
          <span className="label">{t.urTafheemLabel}</span>
        </>
      )}
      {show.ur && !urdu && !show.en && !show.ar && <p className="grade">{t.urNotLoaded}</p>}
      <Tools
        copyText={() => `Qur'an ${ref}, Surah ${a.surahName} (Tafheem-ul-Quran)\n\n${a.arabic}\n\n${a.translation.replace(/\s*\[\d+\]\s*/g, " ")}${urdu ? `\n\n${urdu.replace(/\s*\[\d+\]\s*/g, " ")}` : ""}\n\n${window.location.origin}/?ref=${ref}`}
        sharePath={`/?ref=${ref}`}
        shareTitle={`Qur'an ${ref}`}
        source={a.url}
        sourceLabel="tafheemulquran.net"
      />
    </article>
  );
}

function HadithPassage({ h, show, re }: { h: HadithCard; show: LangShow; re: RegExp | null }) {
  const t = useContext(UiCtx);
  const [urdu, setUrdu] = useState<string | null>(null);
  const [urduBusy, setUrduBusy] = useState(false);
  const [urduError, setUrduError] = useState<string | null>(null);

  async function loadUrdu() {
    setUrduBusy(true);
    setUrduError(null);
    try {
      const d = await withUrduSlot(async () => {
        const r = await fetch(`/api/urdu?n=${h.number}`);
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || "the translation service did not answer");
        return body;
      });
      setUrdu(d.urdu);
    } catch (e) {
      setUrduError(e instanceof Error ? e.message : "the translation service did not answer");
    } finally {
      setUrduBusy(false);
    }
  }

  // With Urdu switched on, translate automatically (saved after the
  // first translation, so later loads are instant).
  useEffect(() => {
    if (show.ur && !urdu && !urduError && !urduBusy) loadUrdu();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show.ur, h.number]);

  const chapter = show.en || !show.ar ? h.chapterTitleEn : h.chapterTitleAr;
  // The texts open with their own number ("1775 — ", "١٧٧٥ — "),
  // already shown in the running head.
  const lead = /^\s*[\d\u0660-\u0669\u06F0-\u06F9]+\s*[—–-]\s*/;
  const arabic = h.arabic.replace(lead, "");
  const english = h.english.replace(lead, "");

  return (
    <article className="passage h" id={`h-${h.number}`} tabIndex={-1} aria-label={`Hadith ${h.number}`}>
      <header className="rhead">
        <span className="ref">{t.hadith} {h.number}</span>
        <span className="where" lang="en">{h.bookTitleEn}</span>
      </header>
      {chapter && <p className="chapter" lang={chapter === h.chapterTitleAr ? "ar" : "en"} dir={chapter === h.chapterTitleAr ? "rtl" : "ltr"}>{chapter}</p>}
      {show.ar && <p className="ar" lang="ar" dir="rtl">{arabic}</p>}
      {show.en && <p className="en" lang="en" dir="ltr">{marked(english, re, `h${h.number}`)}</p>}
      {urdu && (
        <>
          <p className="ur" lang="ur" dir="rtl">{urdu}</p>
          <span className="label">{t.urHadithLabel}</span>
        </>
      )}
      {show.ur && !urdu && urduBusy && <p className="grade">{t.translating}</p>}
      {urduError && <p className="grade" role="status">{t.urFailed} <button className="tool" style={{ minHeight: 0, padding: 0 }} onClick={loadUrdu}>{t.tryAgain}</button></p>}
      <Tools
        copyText={() => `Hadith ${h.number}, Al-Jami' al-Kamil\n${h.bookTitleEn}: ${h.chapterTitleEn}\n\n${h.arabic}\n\n${h.english}${urdu ? `\n\n(Urdu, AI machine translation)\n${urdu}` : ""}\n\n${h.sourceUrl}`}
        sharePath={`/?n=${h.number}`}
        shareTitle={`Hadith ${h.number}`}
        source={h.sourceUrl}
        sourceLabel="jami-al-kamil.com"
        extra={!urdu && !show.ur ? (
          <button className="tool ur-btn" lang="ur" onClick={loadUrdu} disabled={urduBusy}>
            {urduBusy ? "ترجمہ ہو رہا ہے…" : "اردو ترجمہ"}
          </button>
        ) : undefined}
      />
    </article>
  );
}

function Skeletons({ n = 3 }: { n?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <div className="skeleton" key={i}><i /><i /><i /><i /><i /></div>
      ))}
    </div>
  );
}

// ───────── The AI answer ─────────

// Citations: [Quran 2:153], [Quran 29:8, 31:14], [Hadith 4201],
// [Quran 2:153; Hadith 12] become links to their passage. A hadith not
// on the page links to jami-al-kamil.com.
const CITE_RE = /\[((?:Quran|Qur'an|Qur’an|Hadith)[^\]]*)\]/g;

function flash(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove("flash");
  void el.offsetWidth; // restart the sweep
  el.classList.add("flash");
  el.focus({ preventScroll: true });
}

function renderCitation(body: string, onPage: Set<string>, key: string) {
  const out: React.ReactNode[] = [];
  let kind: "q" | "h" | null = null;
  const seen = new Set<string>();
  body.split(/[,;]\s*/).forEach((part, i) => {
    if (/^\s*(?:Quran|Qur'an|Qur’an)/i.test(part)) kind = "q";
    else if (/^\s*Hadith/i.test(part)) kind = "h";
    const ref = kind === "q" ? part.match(/(\d{1,3}):(\d{1,3})/) : kind === "h" ? part.match(/(\d{1,5})/) : null;
    if (!ref || !kind) return;
    const label = kind === "q" ? `${ref[1]}:${ref[2]}` : `Hadith ${ref[1]}`;
    const id = kind === "q" ? `q-${ref[1]}-${ref[2]}` : `h-${ref[1]}`;
    if (seen.has(id)) return;
    seen.add(id);
    if (onPage.has(id)) {
      out.push(<a key={`${key}-${i}`} href={`#${id}`} className={`cite ${kind}`} onClick={() => flash(id)}>{label}</a>);
    } else if (kind === "h") {
      out.push(<a key={`${key}-${i}`} href={`https://jami-al-kamil.com/hadith/${ref[1]}`} target="_blank" rel="noreferrer" className="cite h">{label}</a>);
    } else {
      out.push(<span key={`${key}-${i}`} className="cite">{label}</span>);
    }
  });
  return <Fragment key={key}>{out}</Fragment>;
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
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((p, i) => {
    const k = `${keyBase}-${i}`;
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <b key={k}>{renderCitations(p.slice(2, -2), onPage, k)}</b>;
    if (p.startsWith("*") && p.endsWith("*") && p.length > 2) return <i key={k}>{renderCitations(p.slice(1, -1), onPage, k)}</i>;
    return <Fragment key={k}>{renderCitations(p, onPage, k)}</Fragment>;
  });
}

// The answer arrives as light Markdown: headings, bullets, bold.
function AnswerText({ text, onPage }: { text: string; onPage: Set<string> }) {
  const blocks: React.ReactNode[] = [];
  let bullets: React.ReactNode[] = [];
  const flush = (i: number) => {
    if (bullets.length) blocks.push(<ul key={`u${i}`}>{bullets}</ul>);
    bullets = [];
  };
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return flush(i);
    // Headings come as Markdown, bold lines, or plain short lines
    // without end punctuation ("From the Qur'an (Tafheem ul Quran)").
    const h = line.match(/^#{1,4}\s+(.*)$/) ?? line.match(/^\*\*([^*]+)\*\*:?$/) ??
      (line.length <= 70 && !CITE_RE.test(line) && !/[.!?؟۔:،,]$/.test(line) ? [line, line] : null);
    CITE_RE.lastIndex = 0;
    const b = line.match(/^[-*•]\s+(.*)$/);
    if (b) { bullets.push(<li key={i}>{renderInline(b[1], `b${i}`, onPage)}</li>); return; }
    flush(i);
    if (h) blocks.push(<h3 key={i}>{renderInline(h[1], `h${i}`, onPage)}</h3>);
    else blocks.push(<p key={i}>{renderInline(line, `p${i}`, onPage)}</p>);
  });
  flush(-1);
  return <>{blocks}</>;
}

// ───────── The page ─────────

const EXAMPLES: { q: string; lang?: string }[] = [
  { q: "How should I treat my parents?" },
  { q: "صبر کے بارے میں کیا حکم ہے؟", lang: "ur" },
  { q: "jhoot bolna kaisa hai?" },
  { q: "Rights of neighbours" },
];

// Quick starts; their labels come from strings.ts, in the same order.
const QURAN_PICKS = ["2:255", "103:1-3", "31:13-15", "2:153"];
const HADITH_PICKS = ["1775", "1", "100-105"];

const REF_RE = /^\s*\d{1,3}\s*[:.]\s*\d{1,3}(\s*-\s*\d{1,3})?\s*$/;

export default function Home() {
  // The website's own language (English or Urdu), remembered; Urdu by
  // default for a browser set to Urdu.
  const [uiLang, setUiLang] = useState<UiLang>("en");
  const t = STRINGS[uiLang];
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("qhp-ui");
      if (saved === "ur" || saved === "en") setUiLang(saved);
      else if (/^ur\b/i.test(navigator.language)) setUiLang("ur");
    } catch { /* keep English */ }
  }, []);
  useEffect(() => {
    document.documentElement.lang = uiLang;
    document.documentElement.dir = uiLang === "ur" ? "rtl" : "ltr";
  }, [uiLang]);
  function switchUi() {
    const next = t.switchToLang;
    setUiLang(next);
    try { window.localStorage.setItem("qhp-ui", next); } catch { /* storage unavailable */ }
  }

  // Language choices for the passages, applied everywhere and remembered.
  const [show, setShow] = useState<LangShow>({ ar: true, en: true, ur: false });
  const [answerLang, setAnswerLang] = useState<AnswerLang>("en");

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("qhp-langs");
      if (!raw) return;
      const p = JSON.parse(raw) as { show?: Partial<LangShow>; answerLang?: string };
      if (p.show && (p.show.ar || p.show.en || p.show.ur)) setShow({ ar: !!p.show.ar, en: !!p.show.en, ur: !!p.show.ur });
      if (p.answerLang === "ur" || p.answerLang === "ar" || p.answerLang === "en") setAnswerLang(p.answerLang);
    } catch { /* keep defaults */ }
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem("qhp-langs", JSON.stringify({ show, answerLang })); } catch { /* storage unavailable */ }
  }, [show, answerLang]);

  function toggleLang(k: keyof LangShow) {
    setShow((prev) => {
      const next = { ...prev, [k]: !prev[k] };
      return next.ar || next.en || next.ur ? next : prev; // at least one stays on
    });
  }

  const [tab, setTab] = useState<Tab>("ask");
  const [error, setError] = useState<string | null>(null);

  // Ask
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState(""); // the question the results belong to
  const [searching, setSearching] = useState(false);
  const [writing, setWriting] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [quran, setQuran] = useState<TafheemItem[]>([]);
  const [hadiths, setHadiths] = useState<HadithCard[]>([]);
  const [hasRun, setHasRun] = useState(false);

  // Qur'an tab
  const [tfInput, setTfInput] = useState("");
  const [tfBusy, setTfBusy] = useState(false);
  const [tfItems, setTfItems] = useState<TafheemItem[]>([]);
  const [tfNote, setTfNote] = useState<string | null>(null);
  const [tfTerms, setTfTerms] = useState("");

  // Hadith tab
  const [hdView, setHdView] = useState<"number" | "book">("number");
  const [numInput, setNumInput] = useState("");
  const [hdBusy, setHdBusy] = useState(false);
  const [hdItems, setHdItems] = useState<HadithCard[]>([]);
  const [books, setBooks] = useState<BookOpt[]>([]);
  const [bookSel, setBookSel] = useState<number>(1);
  const [chapters, setChapters] = useState<ChapterOpt[]>([]);
  const [chapterSel, setChapterSel] = useState<string>("");

  const onPage = new Set<string>([
    ...quran.map((a) => `q-${a.surah}-${a.ayah}`),
    ...hadiths.map((h) => `h-${h.number}`),
  ]);

  function setUrl(params: string) {
    window.history.replaceState(null, "", params ? `/?${params}` : "/");
  }

  function openTab(next: Tab) {
    setTab(next);
    setError(null);
    if (next === "about") window.scrollTo({ top: 0 });
  }

  const ask = useCallback(async (q: string) => {
    const text = q.trim();
    if (text.length < 4) return;
    setTab("ask");
    setQuestion(text);
    setAsked(text);
    setHasRun(true);
    setSearching(true);
    setWriting(false);
    setError(null);
    setAnswer(null);
    setNote(null);
    setQuran([]);
    setHadiths([]);
    setUrl(`q=${encodeURIComponent(text)}`);
    try {
      const r = await fetch("/api/combined-ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, answerLang, urdu: show.ur }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || "search failed");
      }
      const notes: string[] = [];
      await readEvents(r, (e) => {
        if (e.type === "sources") {
          setQuran(e.tafheem ?? []);
          setHadiths(e.hadiths ?? []);
          if (e.note) notes.push(e.note);
          setNote(notes.join(" ") || null);
          setSearching(false);
          setWriting(!!e.aiComing);
        } else if (e.type === "urdu") {
          const byRef = new Map<string, Partial<TafheemItem>>((e.items ?? []).map((u: TafheemItem) => [`${u.surah}:${u.ayah}`, u]));
          setQuran((prev) => prev.map((a) => ({ ...a, ...(byRef.get(`${a.surah}:${a.ayah}`) ?? {}) })));
        } else if (e.type === "answer") {
          setAnswer((prev) => (prev ?? "") + e.text);
        } else if (e.type === "answer-failed") {
          setAnswer(null);
        } else if (e.type === "done") {
          if (e.note) notes.push(e.note);
          setNote(notes.join(" ") || null);
          setWriting(false);
        } else if (e.type === "error") {
          throw new Error(e.error || "search failed");
        }
      });
    } catch {
      setError(tRef.current.errSearch);
    } finally {
      setSearching(false);
      setWriting(false);
    }
  }, [answerLang, show.ur]);

  const openQuran = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (text.length < 2) return;
    const isRef = REF_RE.test(text);
    const param = isRef ? `ref=${encodeURIComponent(text.replace(/\s+/g, "").replace(".", ":"))}` : `q=${encodeURIComponent(text)}`;
    setTab("quran");
    setTfInput(text);
    setTfBusy(true);
    setError(null);
    setTfNote(null);
    setTfItems([]);
    setTfTerms(isRef ? "" : text);
    setUrl(isRef ? param : "");
    try {
      const r = await fetch(`/api/tafheem?${param}&ur=${show.ur ? 1 : 0}`);
      const d = await r.json();
      if (!r.ok) {
        if (r.status === 400 && isRef) { setTfNote(tRef.current.noAyahRef); return; }
        throw new Error(d.error || "tafheem failed");
      }
      setTfItems(d.items ?? []);
      if ((d.items ?? []).length === 0) setTfNote(isRef ? tRef.current.noAyahRef : tRef.current.noAyahTopic);
    } catch {
      setError(tRef.current.errTafheem);
    } finally {
      setTfBusy(false);
    }
  }, [show.ur]);

  const openNumbers = useCallback(async (nums: string) => {
    if (!nums.trim()) return;
    setTab("hadith");
    setHdView("number");
    setNumInput(nums);
    setHdBusy(true);
    setError(null);
    setHdItems([]);
    setUrl(`n=${encodeURIComponent(nums.replace(/\s+/g, ""))}`);
    try {
      const r = await fetch(`/api/hadith?nums=${encodeURIComponent(nums)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "hadith failed");
      setHdItems(d.hadiths);
      if (d.hadiths.length === 0) setError(tRef.current.noHadith);
      else if (d.missing?.length) setError(tRef.current.notFound(d.missing.join(", ")));
    } catch {
      setError(tRef.current.errHadith);
    } finally {
      setHdBusy(false);
    }
  }, []);

  // Links: /?q=question  /?ref=2:153  /?n=25 or /?n=1,25,100-105
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const p = new URLSearchParams(window.location.search);
    const n = p.get("n");
    const ref = p.get("ref");
    const q = p.get("q");
    if (n) openNumbers(n);
    else if (ref) openQuran(ref);
    else if (q) setTimeout(() => ask(q), 0); // after saved languages load
  }, [ask, openNumbers, openQuran]);

  useEffect(() => {
    if (tab !== "hadith" || hdView !== "book" || books.length) return;
    fetch("/api/books").then((r) => r.json()).then((d) => setBooks(d.books ?? [])).catch(() => {});
  }, [tab, hdView, books.length]);

  useEffect(() => {
    if (tab !== "hadith" || hdView !== "book") return;
    setChapters([]);
    setChapterSel("");
    fetch(`/api/book/${bookSel}`)
      .then((r) => r.json())
      .then((d) => {
        setChapters(d.chapters ?? []);
        if (d.chapters?.length) setChapterSel(d.chapters[0].id);
      })
      .catch(() => {});
  }, [tab, hdView, bookSel]);

  async function loadChapter() {
    if (!chapterSel) return;
    setHdBusy(true);
    setError(null);
    setHdItems([]);
    try {
      const r = await fetch(`/api/chapter?book=${bookSel}&chapterId=${chapterSel}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "chapter failed");
      setHdItems(d.hadiths);
      if (d.hadiths.length === 0) setError(tRef.current.emptyChapter);
    } catch {
      setError(tRef.current.errChapter);
    } finally {
      setHdBusy(false);
    }
  }

  const askRe = hitTerms(asked);
  const tfRe = hitTerms(tfTerms);
  const rtlAnswer = answerLang !== "en";

  // Which texts every passage shows; the same control on every tab.
  const textsControl = (id: string) => (
    <div className="segmented">
      <span id={`texts-${id}`}>{t.showTexts}</span>
      <div className="segmented-group" role="group" aria-labelledby={`texts-${id}`} dir="ltr">
        <button type="button" aria-pressed={show.ar} onClick={() => toggleLang("ar")}><span className="ar-label" lang="ar">عربي</span><span className="visually-hidden"> Arabic</span></button>
        <button type="button" aria-pressed={show.en} onClick={() => toggleLang("en")}>English</button>
        <button type="button" aria-pressed={show.ur} onClick={() => toggleLang("ur")}><span className="ur-label" lang="ur">اردو</span><span className="visually-hidden"> Urdu</span></button>
      </div>
    </div>
  );
  const ur = uiLang === "ur";
  const tabs: Exclude<Tab, "about">[] = ["ask", "quran", "hadith"];

  return (
    <UiCtx.Provider value={t}>
    <div className={ur ? "ui-ur" : "ui-en"} lang={uiLang} dir={ur ? "rtl" : "ltr"}>
      <header className="binding">
        <div className="binding-inner">
          <a className="title" href="/" onClick={(e) => { e.preventDefault(); setUrl(""); openTab("ask"); }}>
            <span className="title-ur" lang="ur" dir="rtl">قرآن و حدیث</span>
            <span className="title-en" lang="en" dir="ltr">Quran &amp; Hadith Portal</span>
          </a>
          <div className="mast-tools">
            <button type="button" className={`mast-btn${tab === "about" ? " on" : ""}`} aria-pressed={tab === "about"} onClick={() => openTab(tab === "about" ? "ask" : "about")} aria-label={t.aboutTitle}>
              <Icon d={I.info} /><span className="about-word">{t.about}</span>
            </button>
            <button type="button" className="mast-btn lang-switch" lang={t.switchToLang} onClick={switchUi} aria-label={t.switchLabel}>
              {t.switchTo}
            </button>
          </div>
        </div>
      </header>

      <nav className="ribbon" aria-label={t.jumpTo}>
        <div className="ribbon-inner" role="tablist">
          {tabs.map((id) => (
            <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => openTab(id)}>{t.tabs[id]}</button>
          ))}
        </div>
      </nav>

      <main className="page">
        {/* ───── Ask ───── */}
        <section id="panel-ask" role="tabpanel" aria-labelledby="tab-ask" hidden={tab !== "ask"}>
          <form onSubmit={(e) => { e.preventDefault(); ask(question); }}>
            <label className="field-label" htmlFor="question">{t.askLabel}</label>
            <div className="field">
              <input
                id="question" type="search" enterKeyHint="search" autoComplete="off"
                placeholder={t.askPlaceholder}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                dir="auto"
              />
              <GoButton busy={searching || writing} disabled={searching || writing || question.trim().length < 4} onClick={() => {}} label={t.ask} busyLabel={searching ? t.searching : t.writingShort} />
            </div>
            <div className="prefs">
              {textsControl("ask")}
              <div className="segmented">
                <span id="ans-lang">{t.answerIn}</span>
                <div className="segmented-group" role="group" aria-labelledby="ans-lang" dir="ltr">
                  <button type="button" aria-pressed={answerLang === "en"} onClick={() => setAnswerLang("en")}>English</button>
                  <button type="button" aria-pressed={answerLang === "ur"} onClick={() => setAnswerLang("ur")}><span className="ur-label" lang="ur">اردو</span></button>
                  <button type="button" aria-pressed={answerLang === "ar"} onClick={() => setAnswerLang("ar")}><span className="ar-label" lang="ar">العربية</span></button>
                </div>
              </div>
            </div>
          </form>

          {!hasRun && (
            <>
              <div className="examples">
                <p>{t.tryThese}</p>
                <ul>
                  {EXAMPLES.map((x) => (
                    <li key={x.q}><button type="button" lang={x.lang ?? "en"} dir={x.lang ? "rtl" : "ltr"} onClick={() => ask(x.q)}>{x.q}</button></li>
                  ))}
                </ul>
              </div>
              <p className="promise">{t.promise}</p>
            </>
          )}

          {error && tab === "ask" && <p className="error" role="alert">{error}</p>}

          {searching && (
            <div role="status">
              <p className="stage">{t.stage}</p>
              <Skeletons />
            </div>
          )}

          {(quran.length > 0 || hadiths.length > 0) && (
            <nav className="jump" aria-label={t.jumpTo}>
              {(answer || writing) && <a href="#answer">{t.answer}</a>}
              {quran.length > 0 && <a className="q" href="#sec-quran">{t.tabs.quran} <span className="n">{quran.length}</span></a>}
              {hadiths.length > 0 && <a className="h" href="#sec-hadith">{t.tabs.hadith} <span className="n">{hadiths.length}</span></a>}
            </nav>
          )}

          {(answer || writing) && (
            <section id="answer" className="answer" aria-live="polite" aria-busy={writing}>
              <div className="answer-head"><strong><Icon d={I.book} />{t.answer}</strong><span>{writing ? t.writingDots : t.fromPassages}</span></div>
              <div className="answer-body" dir={rtlAnswer ? "rtl" : "ltr"} lang={answerLang}>
                {answer ? (
                  <div className={writing ? "caret" : undefined}><AnswerText text={answer} onPage={onPage} /></div>
                ) : (
                  <p className="writing" lang={uiLang} dir={ur ? "rtl" : "ltr"}>{t.writingAnswer}</p>
                )}
              </div>
              <p className="answer-foot">{t.answerFoot}</p>
            </section>
          )}
          {note && <p className="notice" role="status" lang="en" dir="ltr">{note}</p>}

          {quran.length > 0 && (
            <>
              <h2 className="volume q" id="sec-quran">{t.fromQuran} <span className="count">{t.ayahCount(quran.length)}</span></h2>
              <div className="arrive">{quran.map((a) => <QuranPassage key={`${a.surah}-${a.ayah}`} a={a} show={show} re={askRe} />)}</div>
            </>
          )}
          {hadiths.length > 0 && (
            <>
              <h2 className="volume h" id="sec-hadith">{t.fromHadith} <span className="count">{t.hadithCount(hadiths.length)}</span></h2>
              <div className="arrive">{hadiths.map((h) => <HadithPassage key={h.number} h={h} show={show} re={askRe} />)}</div>
            </>
          )}
        </section>

        {/* ───── Qur'an ───── */}
        <section id="panel-quran" role="tabpanel" aria-labelledby="tab-quran" hidden={tab !== "quran"}>
          <form onSubmit={(e) => { e.preventDefault(); openQuran(tfInput); }}>
            <label className="field-label" htmlFor="tf">{t.quranLabel}</label>
            <div className="field">
              <input
                id="tf" type="search" enterKeyHint="search" autoComplete="off"
                placeholder={t.quranPlaceholder}
                value={tfInput}
                onChange={(e) => setTfInput(e.target.value)}
                dir="auto"
              />
              <GoButton busy={tfBusy} disabled={tfBusy || tfInput.trim().length < 2} onClick={() => {}} label={REF_RE.test(tfInput) ? t.open : t.search} busyLabel={t.loading} />
            </div>
            <p className="hint">{t.quranHint}</p>
            <div className="prefs">{textsControl("quran")}</div>
          </form>
          {!tfBusy && tfItems.length === 0 && !tfNote && (
            <div className="quick q">
              <p>{t.startWith}</p>
              <ul>
                {QURAN_PICKS.map((r, i) => (
                  <li key={r}><button type="button" onClick={() => openQuran(r)}><b dir="ltr">{r}</b>{t.quranPicks[i]}</button></li>
                ))}
              </ul>
            </div>
          )}
          {error && tab === "quran" && <p className="error" role="alert">{error}</p>}
          {tfBusy && <Skeletons n={2} />}
          {tfNote && <p className="notice" role="status">{tfNote}</p>}
          {tfItems.length > 0 && (
            <div className="arrive" style={{ marginTop: "1rem" }}>{tfItems.map((a) => <QuranPassage key={`${a.surah}-${a.ayah}`} a={a} show={show} re={tfRe} />)}</div>
          )}
        </section>

        {/* ───── Hadith ───── */}
        <section id="panel-hadith" role="tabpanel" aria-labelledby="tab-hadith" hidden={tab !== "hadith"}>
          <div className="subtabs" role="tablist" aria-label={t.openAhadith}>
            <button role="tab" aria-selected={hdView === "number"} onClick={() => { setHdView("number"); setHdItems([]); setError(null); }}>{t.byNumber}</button>
            <button role="tab" aria-selected={hdView === "book"} onClick={() => { setHdView("book"); setHdItems([]); setError(null); }}>{t.byBook}</button>
          </div>

          {hdView === "number" ? (
            <form onSubmit={(e) => { e.preventDefault(); openNumbers(numInput); }}>
              <label className="field-label" htmlFor="nums">{t.numsLabel}</label>
              <div className="field">
                <input
                  id="nums" type="text" inputMode="numeric" enterKeyHint="go" autoComplete="off"
                  placeholder={t.numsPlaceholder}
                  value={numInput}
                  onChange={(e) => setNumInput(e.target.value.replace(/[^\d,\s-]/g, ""))}
                  dir="ltr"
                />
                <GoButton busy={hdBusy} disabled={hdBusy || !numInput.trim()} onClick={() => {}} label={t.open} busyLabel={t.loading} />
              </div>
              <p className="hint">{t.numsHint}</p>
              <div className="prefs">{textsControl("hadith")}</div>
            </form>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); loadChapter(); }}>
              <label className="field-label" htmlFor="book">{t.book}</label>
              <select className="select" id="book" value={bookSel} onChange={(e) => setBookSel(parseInt(e.target.value, 10))} dir="ltr" lang="en">
                {books.length === 0 && <option>{t.loadingBooks}</option>}
                {books.map((b) => <option key={b.number} value={b.number}>{b.number}. {b.titleEn}</option>)}
              </select>
              <label className="field-label" htmlFor="chapter">{t.chapter}</label>
              <select className="select" id="chapter" value={chapterSel} onChange={(e) => setChapterSel(e.target.value)} disabled={!chapters.length} dir="ltr" lang="en">
                {chapters.length === 0 && <option>{t.loadingChapters}</option>}
                {chapters.map((c) => <option key={c.id} value={c.id}>{c.titleEn} ({c.hadithCount})</option>)}
              </select>
              <GoButton className="go wide-go" busy={hdBusy} disabled={hdBusy || !chapterSel} onClick={() => {}} label={t.readChapter} busyLabel={t.loading} />
              <div className="prefs">{textsControl("hadith-book")}</div>
            </form>
          )}
          {hdView === "number" && !hdBusy && hdItems.length === 0 && (
            <div className="quick h">
              <p>{t.startWith}</p>
              <ul>
                {HADITH_PICKS.map((n, i) => (
                  <li key={n}><button type="button" onClick={() => openNumbers(n)}><b dir="ltr">{n}</b>{t.hadithPicks[i]}</button></li>
                ))}
              </ul>
            </div>
          )}
          {error && tab === "hadith" && <p className="error" role="alert">{error}</p>}
          {hdBusy && <Skeletons n={2} />}
          {hdItems.length > 0 && (
            <div className="arrive" style={{ marginTop: "1rem" }}>{hdItems.map((h) => <HadithPassage key={h.number} h={h} show={show} re={null} />)}</div>
          )}
        </section>

        {/* ───── About (both languages; the interface language first) ───── */}
        {tab === "about" && (
          <section className="about" aria-labelledby="about-title">
            <h2 id="about-title" className="about-title">{t.aboutTitle}</h2>
            {(ur ? (["ur", "en"] as const) : (["en", "ur"] as const)).map((l) => {
              const a = ABOUT[l];
              return (
                <article key={l} className={`about-sheet ${l}`} lang={l} dir={l === "ur" ? "rtl" : "ltr"}>
                  <h3>{l === "ur" ? "اردو" : "English"}</h3>
                  <p>{a.intro}</p>
                  <dl>
                    {a.items.map(([k, v]) => (
                      <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
                    ))}
                  </dl>
                  <p>{a.languages}</p>
                  <p className="about-honesty">{a.honesty}</p>
                </article>
              );
            })}
            <button type="button" className="go" onClick={() => openTab("ask")}>{t.back}</button>
          </section>
        )}
      </main>

      <footer className="credits">
        <div className="warning" role="note">
          <p lang="en" dir="ltr">{HADITH_URDU_WARNING.en}</p>
          <p lang="ur" dir="rtl">{HADITH_URDU_WARNING.ur}</p>
        </div>
        <p>{t.credits.split(/(tafheemulquran\.net|jami-al-kamil\.com)/).map((part, i) =>
          i % 2 ? <a key={i} href={`https://${part}`} target="_blank" rel="noreferrer" dir="ltr">{part}</a> : part)}</p>
        <p>{t.aiNote}</p>
        <p><button type="button" className="link-btn" onClick={() => openTab("about")}>{t.aboutTitle}</button></p>
      </footer>
    </div>
    </UiCtx.Provider>
  );
}
