// Urdu translation on demand (English -> Urdu, machine translation).
//
// Design: translate once, save forever. Each hadith's Urdu text is stored
// the first time it is requested, and served from that store afterwards.
//
// Storage (chosen automatically):
//   - If UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set,
//     translations live in a free Upstash Redis database (permanent,
//     shared across every server instance) via its REST API.
//   - Otherwise they fall back to local files in .data/urdu/<number>.json
//     (right for local development; on Vercel the disk is per-instance
//     and temporary, so set the Upstash variables there).
//
// Providers are tried in order until one answers:
//   1. Google Translate (Chrome-extension endpoint, free, no key)
//   2. Google Translate (gtx endpoint, free, no key)
//   3. MyMemory (free; set MYMEMORY_EMAIL env to raise the daily quota)
//
// The result is MACHINE translation and is always labelled as such in
// the UI. It is an aid to understanding, not a scholarly translation.

import { promises as fs } from "fs";
import path from "path";

const DIR = path.join(process.cwd(), ".data", "urdu");

interface UrduEntry {
  number: number;
  urdu: string;
  provider: string;
  createdAt: string;
}

// ---------- storage ----------

const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

export function storageKind(): "upstash" | "file" {
  return UPSTASH_URL && UPSTASH_TOKEN ? "upstash" : "file";
}

async function upstashGet(n: number): Promise<UrduEntry | null> {
  const res = await fetch(`${UPSTASH_URL}/get/urdu:${n}`, {
    headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Upstash GET ${res.status}`);
  const data = (await res.json()) as { result: string | null };
  return data.result ? (JSON.parse(data.result) as UrduEntry) : null;
}

async function upstashSet(entry: UrduEntry): Promise<void> {
  const res = await fetch(`${UPSTASH_URL}/set/urdu:${entry.number}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
    body: JSON.stringify(entry),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Upstash SET ${res.status}`);
}

export async function getSavedUrdu(n: number): Promise<UrduEntry | null> {
  if (storageKind() === "upstash") {
    try {
      return await upstashGet(n);
    } catch {
      return null; // treat a store outage as a miss; translation can retry the save
    }
  }
  try {
    return JSON.parse(await fs.readFile(path.join(DIR, `${n}.json`), "utf8")) as UrduEntry;
  } catch {
    return null;
  }
}

async function saveUrdu(entry: UrduEntry): Promise<void> {
  // Best-effort: a failed save (store outage, read-only filesystem on
  // Vercel in file mode) must never fail an otherwise good translation.
  try {
    if (storageKind() === "upstash") {
      await upstashSet(entry);
      return;
    }
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(path.join(DIR, `${entry.number}.json`), JSON.stringify(entry, null, 2));
  } catch {
    // translation is still returned; it just is not persisted this time
  }
}

function chunkText(text: string, max = 1100): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      chunks.push(cur);
      cur = s;
    } else {
      cur += s;
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

async function googleChromeEx(text: string, sl: string, tl: string): Promise<string> {
  const url =
    `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${sl}&tl=${tl}&dt=t&q=` +
    encodeURIComponent(text);
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`chrome-ex ${res.status}`);
  const data = (await res.json()) as unknown;
  if (Array.isArray(data)) {
    if (typeof data[0] === "string") return data[0];
    // With sl=auto the endpoint nests the result: [["text","ur"]]
    if (Array.isArray(data[0]) && typeof data[0][0] === "string") return data[0][0];
  }
  throw new Error("chrome-ex unexpected shape");
}

async function googleGtx(text: string, sl: string, tl: string): Promise<string> {
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=` +
    encodeURIComponent(text);
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`gtx ${res.status}`);
  const data = (await res.json()) as [ [string, string][] ];
  const parts = data?.[0];
  if (!Array.isArray(parts)) throw new Error("gtx unexpected shape");
  return parts.map((p) => p[0]).join("");
}

async function myMemory(text: string, sl: string, tl: string): Promise<string> {
  // MyMemory has no "auto" source — guess Urdu vs Arabic from the
  // characters only Urdu uses.
  const src = sl === "auto" ? (/[ٹڈڑھےں]/.test(text) ? "ur" : "ar") : sl;
  const email = process.env.MYMEMORY_EMAIL;
  const url =
    `https://api.mymemory.translated.net/get?langpair=${src}|${tl}&q=` +
    encodeURIComponent(text.slice(0, 480)) +
    (email ? `&de=${encodeURIComponent(email)}` : "");
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`mymemory ${res.status}`);
  const data = (await res.json()) as { responseData?: { translatedText?: string } };
  const t = data.responseData?.translatedText;
  if (!t || t.includes("MYMEMORY WARNING")) throw new Error("mymemory quota");
  return t;
}

const PROVIDERS: { name: string; fn: (t: string, sl: string, tl: string) => Promise<string> }[] = [
  { name: "google-chrome-ex", fn: googleChromeEx },
  { name: "google-gtx", fn: googleGtx },
  { name: "mymemory", fn: myMemory },
];

// Translate one short text between any two languages, trying each
// free provider in turn.
export async function translateText(
  text: string,
  sl: string,
  tl: string
): Promise<{ text: string; provider: string }> {
  let lastError: unknown = null;
  for (const provider of PROVIDERS) {
    try {
      const out = await provider.fn(text, sl, tl);
      if (out && out.trim()) return { text: out, provider: provider.name };
      throw new Error(`${provider.name} returned empty`);
    } catch (e) {
      lastError = e;
    }
  }
  throw new Error(
    `All translation providers failed (${lastError instanceof Error ? lastError.message : "unknown"})`
  );
}

// Both search backends (Tafheem's keyword search and the Jami corpus)
// are indexed in English, so a question typed in Urdu or Arabic
// script must be translated before it can be searched. (Added after a
// Urdu question about ihsan retrieved Noah's-ark passages instead.)
export async function questionToEnglish(question: string): Promise<string> {
  // Try "auto" first, then the script-detected language, then the
  // other one: a named source can return a TRANSLITERATION instead of
  // a translation (Arabic حضرت نوح -> "Hazrat Nuh", which matches
  // nothing in the English texts), while auto-detect returned
  // "Prophet Noah". Accept the first result that is real English
  // (no Arabic script left in it).
  const detected = /[ٹڈڑھےں]/.test(question) ? "ur" : "ar";
  const other = detected === "ur" ? "ar" : "ur";
  const candidates = /[\u0600-\u06FF]/.test(question) ? ["auto", detected, other] : ["auto"];
  let lastError: unknown = null;
  for (const sl of candidates) {
    try {
      const { text } = await translateText(question, sl, "en");
      const t = text.trim();
      if (t.length >= 2 && !/[\u0600-\u06FF]/.test(t)) return t;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("translation failed");
}

export async function translateToUrdu(
  number: number,
  english: string
): Promise<UrduEntry> {
  const saved = await getSavedUrdu(number);
  if (saved) return saved;

  // Drop the leading "12 — " numbering token; it translates badly and the
  // card already shows the number.
  const clean = english.replace(/^\s*\d+\s+—\s+/, "").trim();
  const chunks = chunkText(clean);

  const out: string[] = [];
  let providerName = "";
  for (const c of chunks) {
    const r = await translateText(c, "en", "ur");
    out.push(r.text);
    providerName = r.provider;
  }
  const entry: UrduEntry = {
    number,
    urdu: out.join(" "),
    provider: providerName,
    createdAt: new Date().toISOString(),
  };
  await saveUrdu(entry);
  return entry;
}

// ---------------------------------------------------------------------
// Roman Urdu: Urdu typed in Latin letters ("jhooti gawahi", "namaz ka
// sawab"). The free translation endpoints CANNOT read it — sl=ur
// returns the text unchanged and auto-detect mistakes it for Hindi or
// Malay (both verified) — so conversion here is dictionary-based:
// function words are dropped and content words are mapped to the
// English words the translations actually use. Gemini's intent
// analysis (lib/intent.ts) also reads Roman Urdu directly and backs
// this up in the Ask routes whenever results are thin.
// ---------------------------------------------------------------------

function normRoman(token: string): string {
  return token
    .toLowerCase()
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/ai/g, "ay")
    .replace(/v/g, "w")
    .replace(/q/g, "k")
    .replace(/([a-z])\1+/g, "$1");
}

// Urdu function words in Roman spelling — dropped in conversion, and
// their presence is what marks a Latin-script text as Roman Urdu.
const ROMAN_FUNCTION_RAW = [
  "ka", "ki", "ke", "hai", "hain", "mein", "ne", "ko", "se", "aur",
  "par", "bhi", "nahi", "na", "kya", "kyun", "kyon", "kaise", "kab",
  "kahan", "kidhar", "mera", "meri", "mere", "tumhara", "tumhari",
  "tum", "aap", "hum", "ye", "yeh", "wo", "woh", "chahiye", "wala",
  "wali", "wale", "hota", "hoti", "hote", "karna", "karne", "karke",
  "raha", "rahi", "rahe", "gaya", "gayi", "hoga", "hogi", "tha",
  "thi", "matlab", "yani", "lekin", "magar", "agar", "jab", "tak",
  "toh", "bhi", "hi", "jo", "jis", "us", "is", "in", "un", "apna",
  "apni", "apne", "sab", "kuch", "koi", "bohat", "bahut", "boht",
  "zyada", "kam", "pehle", "baad", "liye", "bina", "sath", "sath",
  "wala", "wali", "krna", "h", "hy", "han", "kr", "rha", "rhi",
];
const ROMAN_FUNCTION = new Set(ROMAN_FUNCTION_RAW.map(normRoman));

// Roman Urdu content words -> the English word the translations use.
// Keys are written in natural spellings and normalised at load, so
// jhooti/jhuti/jhuthi and gawahi/gavahi all land on the same key.
const ROMAN_WORDS_RAW: Record<string, string> = {
  jhoot: "lie", jhooti: "false", jhoota: "false", jhoote: "false",
  sach: "truth", sachai: "truth", gawahi: "witness", gawah: "witness",
  shahadat: "witness", sabar: "patience", sabr: "patience",
  namaz: "prayer", roza: "fasting", roze: "fasting", zakat: "charity",
  sadqa: "charity", sadaqa: "charity", khairat: "charity",
  hajj: "pilgrimage", umrah: "pilgrimage", maa: "mother",
  baap: "father", walid: "father", walida: "mother",
  walidain: "parents", khidmat: "service", ajar: "reward",
  sawab: "reward", gunah: "sin", tauba: "repentance",
  tawba: "repentance", astaghfar: "forgiveness",
  maghfirat: "forgiveness", maafi: "forgiveness", rehmat: "mercy",
  reham: "mercy", allah: "allah", khuda: "god", nabi: "prophet",
  rasool: "messenger", paighambar: "prophet", jannat: "paradise",
  bahisht: "paradise", dozakh: "hell", jahannam: "hell", aag: "fire",
  maut: "death", zindagi: "life", dil: "heart", rooh: "soul",
  jism: "body", farishta: "angel", farishte: "angels",
  shaitan: "satan", iblees: "satan", dua: "prayer",
  neki: "good deeds", burai: "evil", dost: "friend",
  dushman: "enemy", mohabbat: "love", nafrat: "hatred",
  gussa: "anger", khushi: "happiness", gham: "sorrow",
  dukh: "sorrow", dard: "pain", shadi: "marriage", nikah: "marriage",
  biwi: "wife", shohar: "husband", bacha: "child",
  bache: "children", aulaad: "children", beta: "son", beti: "daughter",
  bhai: "brother", behen: "sister", khandan: "family", ghar: "home",
  aman: "peace", sukoon: "peace", jang: "war", zulm: "oppression",
  insaf: "justice", adal: "justice", haq: "truth", qabar: "grave",
  qayamat: "resurrection", hashar: "resurrection", hisab: "reckoning",
  aakhirat: "hereafter", akhirah: "hereafter", duniya: "world",
  rizq: "provision", rozi: "provision", shifa: "healing",
  bimari: "illness", sehat: "health", dolat: "wealth",
  maal: "wealth", ghurbat: "poverty", ghareeb: "poor", ameer: "rich",
  ilm: "knowledge", ustad: "teacher", kitaab: "book", kitab: "book",
  quran: "quran", hadees: "hadith", sunnat: "sunnah",
  wuzu: "ablution", wazu: "ablution", ghusl: "bath",
  masjid: "mosque", qurbani: "sacrifice", ramzan: "ramadan",
  ramadan: "ramadan", iftar: "fast", tahajjud: "night prayer",
  jumma: "friday", juma: "friday", barkat: "blessing",
  hidayat: "guidance", gumrahi: "misguidance", iman: "faith",
  emaan: "faith", kufr: "disbelief", shirk: "idolatry",
  munafiq: "hypocrite", kafir: "disbeliever", zina: "adultery",
  sharab: "wine", jua: "gambling", sood: "interest",
  byaaj: "interest", haram: "forbidden", halal: "lawful",
  waada: "promise", qasam: "oath", kasam: "oath", lanat: "curse",
  bolna: "speaking", kehna: "saying", sunna: "hearing",
  dekhna: "seeing", dena: "giving", lena: "taking", aana: "coming",
  jaana: "going", peena: "drinking", likhna: "writing",
  parhna: "reading", fazilat: "virtue", abba: "father",
  ammi: "mother", bewi: "wife", mian: "husband",
  mehr: "bridal gifts", mahr: "bridal gifts", dowry: "bridal gifts",
  khwab: "dream", khawab: "dream", raat: "night", din: "day",
  zameen: "earth", aasman: "heaven", paani: "water", khana: "food",
  safar: "journey", mehman: "guest", shukr: "grateful",
  ikhlas: "sincerity", takabbur: "pride", gharoor: "pride",
  ajizi: "humility", yateem: "orphan", miskeen: "needy",
  faqeer: "poor", miras: "inheritance", virasat: "inheritance",
  talaq: "divorce", janaza: "funeral", farz: "obligatory",
  jihad: "struggle", jihaad: "struggle", kurbani: "sacrifice",
};
const ROMAN_WORDS: Record<string, string> = Object.fromEntries(
  Object.entries(ROMAN_WORDS_RAW).map(([k, v]) => [normRoman(k), v])
);

function romanTokens(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
}

// Heuristic detection, kept conservative so plain English is never
// misread: Roman Urdu needs at least two function words, or one
// function word plus a known content word, or two content words, or
// one known content word standing alone (e.g. "sabar").
export function looksRomanUrdu(text: string): boolean {
  if (/[\u0600-\u06FF]/.test(text)) return false;
  const tokens = romanTokens(text);
  if (!tokens.length) return false;
  let fn = 0;
  let dict = 0;
  for (const t of tokens) {
    const n = normRoman(t);
    if (ROMAN_FUNCTION.has(n)) fn++;
    else if (ROMAN_WORDS[n]) dict++;
  }
  if (tokens.length === 1 && dict === 1) return true;
  return fn >= 2 || (fn >= 1 && dict >= 1) || dict >= 2;
}

// Convert a Roman Urdu question into an English search phrase, or
// null when no content word is recognised.
export function romanUrduToEnglish(text: string): string | null {
  const words: string[] = [];
  for (const t of romanTokens(text)) {
    const n = normRoman(t);
    if (ROMAN_FUNCTION.has(n)) continue;
    const en = ROMAN_WORDS[n];
    if (en) words.push(...en.split(" "));
  }
  const unique = [...new Set(words)];
  return unique.length ? unique.join(" ") : null;
}
