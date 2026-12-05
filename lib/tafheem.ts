// Client for the public Tafheem ul Quran MCP server
// (https://tafheemulquran.net/mcp, no authentication).
//
// Speaks MCP over Streamable HTTP with plain fetch: initialize,
// notifications/initialized, then tools/call. The tools return their
// payload as a JSON string inside the result's text content, which is
// parsed here. The endpoint can stall on a cold start, so each call
// gets one retry with a fresh session.

const ENDPOINT = "https://tafheemulquran.net/mcp";
// Per call. A healthy call answers in about a second; a stalled one
// is abandoned quickly and retried once on a fresh session, instead of
// holding the visitor for 40 s.
const TIMEOUT_MS = 12_000;

// One MCP session, shared by the requests that use it. Each call keeps
// a reference to the session it started on, so when a failure (or an
// empty-result reset) replaces the shared session, calls already in
// flight on the old one carry on undisturbed — an earlier version
// reset one global session id and broke other visitors' requests.
interface Session {
  id: string | null;
  ready: Promise<void>;
}

let current: Session | null = null;
let seq = 0;

interface RpcResponse {
  result?: unknown;
  error?: unknown;
}

async function rpc(session: Session, method: string, params: unknown, notification = false): Promise<RpcResponse> {
  seq += 1;
  const id = notification ? undefined : seq;
  const body: Record<string, unknown> = { jsonrpc: "2.0", method, params };
  if (id !== undefined) body.id = id;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-03-26",
  };
  if (session.id) headers["Mcp-Session-Id"] = session.id;
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const sid = res.headers.get("mcp-session-id");
  if (sid) session.id = sid;
  if (notification) return {};
  if (!res.ok) throw new Error(`Tafheem server returned HTTP ${res.status}`);
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("text/event-stream")) {
    const text = await res.text();
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      try {
        const msg = JSON.parse(line.slice(5).trim()) as RpcResponse & { id?: number };
        if (msg.id === id && (msg.result !== undefined || msg.error !== undefined)) return msg;
      } catch {
        // keep scanning
      }
    }
    throw new Error("Tafheem server returned an unreadable event stream");
  }
  return (await res.json()) as RpcResponse;
}

// The shared session, initialized once: concurrent callers wait on
// the same initialization instead of each starting their own.
function getSession(): Session {
  if (!current) {
    const s: Session = { id: null, ready: Promise.resolve() };
    s.ready = (async () => {
      const r = await rpc(s, "initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "quran-hadith-portal", version: "1" },
      });
      if (r.error) throw new Error("Tafheem server refused initialization");
      await rpc(s, "notifications/initialized", {}, true);
    })();
    // A failed initialization must not stick for later callers.
    s.ready.catch(() => {
      if (current === s) current = null;
    });
    current = s;
  }
  return current;
}

async function callToolOnce(name: string, args: Record<string, unknown>): Promise<unknown> {
  const session = getSession();
  try {
    await session.ready;
    const r = await rpc(session, "tools/call", { name, arguments: args });
    if (r.error) throw new Error(`Tafheem tool ${name} returned an error`);
    const result = r.result as { content?: { type: string; text?: string }[]; isError?: boolean };
    if (!result || result.isError) throw new Error(`Tafheem tool ${name} failed`);
    const text = result.content?.find((c) => c.type === "text")?.text;
    if (!text) throw new Error(`Tafheem tool ${name} returned no text`);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  } catch (e) {
    // Retire this session for future calls (only if nobody replaced
    // it already); calls in flight on it are left alone.
    if (current === session) current = null;
    throw e;
  }
}

export async function callTafheemTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    return await callToolOnce(name, args);
  } catch {
    // One retry on a fresh session (cold-start stalls are known).
    return callToolOnce(name, args);
  }
}

function resetTafheemSession(): void {
  current = null;
}

export interface TafheemAyah {
  surah: number;
  ayah: number;
  surahName: string;
  arabic: string;
  translation: string;
  comparative: boolean;
  url: string;
}

export interface TafheemNote {
  note: number;
  text: string;
  url: string;
}

export async function searchTafheem(query: string, limit = 7): Promise<TafheemAyah[]> {
  const data = (await callTafheemTool("search_quran", { query, limit })) as {
    ayahs?: Record<string, unknown>[];
  };
  const ayahs = Array.isArray(data?.ayahs) ? data.ayahs : [];
  const seen = new Set<string>();
  return ayahs
    .map((a) => ({
      surah: Number(a.surah),
      ayah: Number(a.ayah),
      surahName: String(a.surah_name ?? ""),
      arabic: String(a.arabic ?? ""),
      translation: String(a.translation ?? ""),
      comparative: Boolean(a.comparative),
      url: String(a.url ?? ""),
    }))
    .filter((a) => {
      // Their search occasionally returns the same ayah twice.
      const key = `${a.surah}:${a.ayah}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// Their search needs EVERY keyword to match, so one extra word can
// zero the results: "hazrat noah" finds nothing ("hazrat" appears in
// no translation), while "noah" finds plenty. Clean the question to a
// topic, then fall back word by word until something matches.
const TOPIC_STOPWORDS = new Set([
  "what", "is", "are", "was", "were", "the", "a", "an", "of", "about", "say", "says", "said",
  "in", "on", "to", "for", "and", "or", "does", "do", "did", "how", "why", "when", "which",
  "who", "whom", "this", "that", "it", "its", "me", "tell", "give", "show", "islam", "islamic",
  "quran", "qur'an", "allah", "god", "mentioned", "according", "hazrat", "hazrath", "prophet",
]);

// Transliterated prophet names (as machine translation often returns
// them) mapped to the spellings the English translations actually use
// — searching "nuh" finds nothing, "noah" finds plenty.
const NAME_MAP: Record<string, string> = {
  nuh: "noah", musa: "moses", isa: "jesus", yusuf: "joseph",
  ibrahim: "abraham", ismail: "ishmael", ishaq: "isaac", yaqub: "jacob",
  yunus: "jonah", ayyub: "job", dawud: "david", sulaiman: "solomon",
  sulayman: "solomon", harun: "aaron", yahya: "john", idris: "enoch",
  lut: "lot", zakariya: "zechariah", mohammed: "muhammad", mohamed: "muhammad",
};

export function topicPhrase(q: string): string {
  const words = q
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !TOPIC_STOPWORDS.has(w))
    .map((w) => NAME_MAP[w] ?? w);
  return (words.length ? words : q.trim().split(/\s+/)).slice(0, 4).join(" ");
}

// ---------------------------------------------------------------------------
// Transliteration engine.
//
// Users spell Arabic terms in Latin letters many ways — jihad, jehad,
// jihaad, jehaad are one word — while Tafheem's search only understands
// the English words its translation uses ("charity", "kindness"...).
// Three layers bridge the gap, tried only after the direct search has
// found nothing, so a spelling that matches directly keeps its results:
//
//  1. NORMALIZE every spelling to a canonical key: long vowels collapse
//     (aa->a, ee->i, oo->u), sound variants fold (th->s, dh->z, q->k,
//     ph->f, gh->g, ai->ay), doubled letters collapse, and the feminine
//     endings -ah / -at unify (salah = salat = sala). Under these rules
//     sadaqah, sadaqa and sadaqat share one key, as do ummah and umma.
//  2. A DICTIONARY of concepts: each concept lists the spellings users
//     type (including the Urdu forms namaz, roza, sood, rehmat, jannat,
//     dozakh, gunah, sajda, gheebat, ramzan, miras) and the English word
//     the translation uses. Counts for the commonest English words were
//     verified against the live search on 2026-12-04 (charity 16 ayahs,
//     prayer 18, fasting 6, pilgrimage 9, alms 10, kindness 5,
//     repentance 19, disbelief 9, hypocrisy 8, forgiveness 18, mercy 20,
//     resurrection 19, grateful 10); the rest are the standard
//     renderings — a word that matches nothing simply falls through to
//     the notes search, so an imperfect entry costs nothing.
//  3. NEAR-MATCH: if the normalized word is not in the dictionary,
//     accept the closest key within edit distance 1 (2 for longer
//     words), unless two different concepts tie. This catches spellings
//     nobody listed, e.g. jehaad, hadees-type vowel swaps, eman (iman).
// ---------------------------------------------------------------------------

function normalizeTerm(w: string): string {
  let s = w.toLowerCase().replace(/[^a-z]/g, "");
  s = s.replace(/ph/g, "f");
  s = s
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/ii/g, "i")
    .replace(/oo/g, "u")
    .replace(/uu/g, "u");
  s = s.replace(/ai/g, "ay");
  s = s.replace(/dh/g, "z").replace(/th/g, "s");
  s = s.replace(/gh/g, "g");
  s = s.replace(/q/g, "k");
  s = s.replace(/(.)\1+/g, "$1"); // doubled letters collapse
  s = s.replace(/ah$/, "a").replace(/at$/, "a"); // ta-marbuta endings
  return s;
}

const TERM_CONCEPTS: [string, string[]][] = [
  ["charity", ["sadaqah", "sadaqa", "sadaka", "sadqa", "sadaqat", "sadqat"]],
  ["false witness", ["perjury"]],
  ["bridal gifts", ["mahr", "mehr", "mahar", "mehrieh", "dowry", "dower", "dowries"]],
  ["alms", ["zakat", "zakah", "zakaat", "zakkat"]],
  ["prayer", ["salah", "salat", "salaat", "sala", "namaz", "namaaz", "dua", "duaa"]],
  ["fasting", ["sawm", "saum", "siyam", "roza", "ramadan", "ramadhan", "ramzan", "ramzaan"]],
  ["pilgrimage", ["hajj", "haj", "umrah", "umra"]],
  ["patience", ["sabr", "sabar"]],
  ["faith", ["iman", "eeman", "imaan"]],
  ["grateful", ["shukr", "shukar"]],
  ["striving", ["jihad", "jehad", "jihaad", "jehaad", "jihadh"]],
  ["usury", ["riba", "ribaa", "sood"]],
  ["paradise", ["jannah", "jannat", "janna"]],
  ["hell", ["jahannam", "jahannum", "jahanam", "dozakh"]],
  ["piety", ["taqwa", "takwa"]],
  ["remembrance", ["dhikr", "zikr", "dhikir"]],
  ["repentance", ["tawbah", "tawba", "taubah", "tauba", "toba", "istighfar", "istigfar"]],
  ["kindness", ["ihsan", "ehsan", "ihsaan", "ehsaan"]],
  ["disbelief", ["kufr", "kufar", "kafir", "kaafir"]],
  ["hypocrisy", ["nifaq", "nifaaq", "munafiq", "munafik"]],
  ["forgiveness", ["maghfirah", "maghfira", "maghfirat", "magfirat"]],
  ["mercy", ["rahmah", "rahma", "rahmat", "rehmat"]],
  ["resurrection", ["qiyamah", "qiyamat", "qiyaamat", "qayamat"]],
  ["ablution", ["wudu", "wudhu", "wuzu", "wudoo"]],
  ["polytheism", ["shirk", "shirik"]],
  ["hereafter", ["akhirah", "akhira", "aakhirah", "akhiraat"]],
  ["world", ["dunya", "dunia", "duniya"]],
  ["satan", ["shaytan", "shaitan", "shaitaan", "shetan", "iblis", "iblees"]],
  ["angels", ["malaikah", "malaika"]],
  ["messenger", ["rasul", "rasool"]],
  ["prophet", ["nabi", "nabee"]],
  ["peace", ["salam", "salaam"]],
  ["reward", ["thawab", "sawab", "sawaab", "savaab"]],
  ["punishment", ["azab", "adhab", "azaab"]],
  ["sin", ["gunah", "gunaah"]],
  ["sacrifice", ["qurbani", "kurbani", "qurbaani"]],
  ["prostration", ["sujud", "sujood", "sajda", "sajdah"]],
  ["marriage", ["nikah", "nikaah"]],
  ["divorce", ["talaq", "talaaq", "talak"]],
  ["inheritance", ["miras", "meeras", "miraas"]],
  ["bequest", ["wasiyat", "wasiyyat", "waseeyat"]],
  ["trust", ["amanah", "amanat", "amaanat", "tawakkul", "tawakal"]],
  ["justice", ["adl", "adalat", "adaalat"]],
  ["righteousness", ["birr"]],
  ["envy", ["hasad"]],
  ["backbiting", ["ghibah", "gheebat", "gheebah"]],
  ["adultery", ["zina", "zinaa"]],
  ["wine", ["khamr", "khamar", "sharab", "sharaab"]],
  ["gambling", ["maysir", "maisir", "qimar"]],
  ["consultation", ["shura", "shoora"]],
  ["religion", ["deen", "din"]],
  ["path", ["sirat", "siraat"]],
  ["balance", ["mizan", "meezan", "meezaan"]],
  ["throne", ["arsh", "arash"]],
  ["pen", ["qalam"]],
  ["revelation", ["wahy", "wahee"]],
  ["spirit", ["ruh", "rooh"]],
  ["soul", ["nafs", "nafas"]],
  ["heart", ["qalb"]],
  ["nature", ["fitrah", "fitrat", "fitra"]],
  ["forbidden", ["haram", "haraam"]],
  ["lawful", ["halal", "halaal"]],
  ["friday", ["jumuah", "jummah", "jumma"]],
  ["decree", ["laylatulqadr", "shabqadr", "shabeqadr"]],
];

const TERM_KEYS = new Map<string, string>();
for (const [english, spellings] of TERM_CONCEPTS) {
  for (const sp of spellings) TERM_KEYS.set(normalizeTerm(sp), english);
}
// Prophet-name spellings get the same normalization ("eesa" -> "isa"
// -> jesus, "nooh" -> "nuh" -> noah, "ibraheem" -> "ibrahim").
for (const [variant, english] of Object.entries(NAME_MAP)) {
  const k = normalizeTerm(variant);
  if (!TERM_KEYS.has(k)) TERM_KEYS.set(k, english);
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

// Resolve one user-typed word to the English word the translation
// uses, or null when nothing is close enough.
function resolveTerm(w: string): string | null {
  const key = normalizeTerm(w);
  if (key.length < 3) return null;
  const exact = TERM_KEYS.get(key);
  if (exact) return exact;
  if (key.endsWith("s")) {
    const singular = TERM_KEYS.get(key.slice(0, -1));
    if (singular) return singular;
  }
  // Fuzzy matching is for long, variant-rich spellings only. Short
  // keys are dangerous: "haq" (right/truth) sits one edit away from
  // "haj" (hajj) — a completely different word — and once sent a
  // question about haq mehr (bridal-due) to the Hajj ayahs.
  if (key.length < 5) return null;
  let best: string | null = null;
  let bestDist = Infinity;
  let tie = false;
  for (const [k, english] of TERM_KEYS) {
    const maxDist = Math.min(key.length, k.length) >= 8 ? 2 : 1;
    if (Math.abs(key.length - k.length) > maxDist) continue;
    const d = editDistance(key, k);
    if (d > maxDist) continue;
    if (d < bestDist) {
      bestDist = d;
      best = english;
      tie = false;
    } else if (d === bestDist && english !== best) {
      tie = true;
    }
  }
  return tie ? null : best;
}

// Some words (e.g. "sadaqah", "shirk") appear in Maududi's explanatory
// notes but not in any ayah's translation text. The search returns
// those notes with the ayah each belongs to — fetch those ayahs so a
// notes-only match still gives the user the passage.
async function searchTafheemNotesAyahs(query: string, limit: number): Promise<TafheemAyah[]> {
  const data = (await callTafheemTool("search_quran", { query, limit })) as {
    notes?: Record<string, unknown>[];
  };
  const notes = Array.isArray(data?.notes) ? data.notes : [];
  const seen = new Set<string>();
  const refs: { surah: number; ayah: number }[] = [];
  for (const n of notes) {
    const surah = Number(n.surah);
    const ayah = Number(n.on_ayah);
    if (!surah || !ayah) continue;
    const key = `${surah}:${ayah}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({ surah, ayah });
    if (refs.length >= limit) break;
  }
  if (!refs.length) return [];
  const fetched = await Promise.all(
    refs.map((r) => getTafheemAyah(r.surah, r.ayah, "en").catch(() => null))
  );
  const out: TafheemAyah[] = [];
  for (let i = 0; i < refs.length; i++) {
    const f = fetched[i];
    if (!f) continue;
    const match = f.ayahs.find((a) => a.surah === refs[i].surah && a.ayah === refs[i].ayah);
    if (match) out.push(match);
  }
  return out;
}

// The Tafheem endpoint occasionally answers a whole burst of
// searches with empty results (seen repeatedly under test load), so
// a topic search that finds nothing is retried once on a fresh
// session before giving up, and successful results are cached for
// half an hour — a question answered once stays answered.
const topicCache = new Map<string, { at: number; ayahs: TafheemAyah[] }>();
const TOPIC_CACHE_MS = 30 * 60 * 1000;

export async function searchTafheemByTopic(raw: string, limit = 7): Promise<TafheemAyah[]> {
  const topic = topicPhrase(raw);
  const cacheKey = `${topic}|${limit}`;
  const hit = topicCache.get(cacheKey);
  if (hit && Date.now() - hit.at < TOPIC_CACHE_MS) return hit.ayahs;
  let ayahs = await searchTafheemByTopicOnce(raw, topic, limit);
  if (!ayahs.length) {
    resetTafheemSession();
    ayahs = await searchTafheemByTopicOnce(raw, topic, limit);
  }
  if (ayahs.length) topicCache.set(cacheKey, { at: Date.now(), ayahs });
  return ayahs;
}

// Simple stem for coverage checks: "kindness" -> "kind",
// "parents" -> "parent", "patience" -> "patien" (matches "patient").
function coverStem(w: string): string {
  const st = w.replace(/(ness|ings?|ed|ly|es|s|ce)$/, "");
  return st.length >= 4 ? st : w;
}

// Merge the result lists of several searches into one ranking. An ayah
// scores for being found by the whole topic, for each of the topic's
// words its translation contains (coverage — the ayah that speaks of
// "kindness" AND "parents" beats one that mentions only one), and a
// little for its position in each list. Comparative (non-Tafheem)
// translations rank below Tafheem's own.
function rankMerged(lists: { ayahs: TafheemAyah[]; whole: boolean }[], words: string[], limit: number): TafheemAyah[] {
  const stems = [...new Set(words.filter((w) => w.length >= 3).map(coverStem))];
  const byKey = new Map<string, { a: TafheemAyah; score: number }>();
  for (const { ayahs, whole } of lists) {
    ayahs.forEach((a, rank) => {
      const key = `${a.surah}:${a.ayah}`;
      let e = byKey.get(key);
      if (!e) {
        const text = a.translation.toLowerCase();
        const covered = stems.filter((st) => text.includes(st)).length;
        e = { a, score: covered * 4 - (a.comparative ? 6 : 0) };
        byKey.set(key, e);
      }
      if (whole) e.score += 8;
      e.score += Math.max(0, 1 - rank / 15);
    });
  }
  return [...byKey.values()].sort((x, y) => y.score - x.score).slice(0, limit).map((e) => e.a);
}

async function searchTafheemByTopicOnce(raw: string, topic: string, limit: number): Promise<TafheemAyah[]> {
  const words = topic.split(" ").filter(Boolean);
  const singles = words.length > 1 ? words.filter((w) => w.length >= 3).sort((a, b) => b.length - a.length).slice(0, 3) : [];

  // Wave 1, in parallel: the whole topic (their search needs EVERY word
  // to match, so "kindness parents" alone finds a single ayah) and each
  // of its words on its own, merged and ranked by coverage.
  const wave = await Promise.all([
    searchTafheem(topic, limit).then((ayahs) => ({ ayahs, whole: true })),
    ...singles.map((w) =>
      searchTafheem(w, 15)
        .then((ayahs) => ({ ayahs, whole: false }))
        .catch(() => ({ ayahs: [] as TafheemAyah[], whole: false }))
    ),
  ]);
  let ayahs = rankMerged(wave, words, limit);
  if (ayahs.length) return ayahs;

  // Transliterated terms in any spelling: try the English word the
  // translation uses (see the transliteration engine above).
  for (const w of words) {
    const eq = resolveTerm(w);
    if (!eq || eq === w) continue;
    ayahs = await searchTafheem(eq, limit);
    if (ayahs.length) return ayahs;
    // Their multi-word search sometimes returns nothing even when a
    // word of the phrase is plentiful ("bridal gifts" failed while
    // "bridal" matched) — try the phrase's words, longest first.
    if (eq.includes(" ")) {
      const eqWords = eq
        .split(" ")
        .filter((x) => x.length >= 3)
        .sort((a, b) => b.length - a.length);
      for (const ew of eqWords) {
        ayahs = await searchTafheem(ew, limit);
        if (ayahs.length) return ayahs;
      }
    }
  }
  // Terms discussed in Maududi's notes but absent from translation text.
  ayahs = await searchTafheemNotesAyahs(topic, limit);
  if (ayahs.length) return ayahs;
  for (const w of words) {
    if (w === topic) continue;
    ayahs = await searchTafheemNotesAyahs(w, limit);
    if (ayahs.length) return ayahs;
  }
  if (topic !== raw) {
    ayahs = await searchTafheem(raw, limit);
    if (ayahs.length) return ayahs;
  }
  return [];
}

// Ayah text and notes never change: keep recent ones in memory so a
// popular ayah is fetched once per server instance, not per visitor.
const ayahCache = new Map<string, { ayahs: TafheemAyah[]; notes: TafheemNote[] }>();
const AYAH_CACHE_MAX = 600;

export async function getTafheemAyah(
  surah: number,
  ayah: number,
  language: "en" | "ur"
): Promise<{ ayahs: TafheemAyah[]; notes: TafheemNote[] }> {
  const key = `${surah}:${ayah}:${language}`;
  const hit = ayahCache.get(key);
  if (hit) return hit;
  const fresh = await fetchTafheemAyah(surah, ayah, language);
  if (fresh.ayahs.length) {
    if (ayahCache.size >= AYAH_CACHE_MAX) ayahCache.delete(ayahCache.keys().next().value!);
    ayahCache.set(key, fresh);
  }
  return fresh;
}

async function fetchTafheemAyah(
  surah: number,
  ayah: number,
  language: "en" | "ur"
): Promise<{ ayahs: TafheemAyah[]; notes: TafheemNote[] }> {
  const data = (await callTafheemTool("get_ayahs", {
    surah,
    from_ayah: ayah,
    language,
    include_notes: true,
  })) as { ayahs?: Record<string, unknown>[]; notes?: Record<string, unknown>[] };
  const ayahs = (Array.isArray(data?.ayahs) ? data.ayahs : []).map((a) => ({
    surah: Number(a.surah),
    ayah: Number(a.ayah),
    surahName: String(a.surah_name ?? ""),
    arabic: String(a.arabic ?? ""),
    translation: String(a.translation ?? ""),
    comparative: false,
    url: String(a.url ?? ""),
  }));
  const notes = (Array.isArray(data?.notes) ? data.notes : []).map((n) => ({
    note: Number(n.note),
    text: String(n.text ?? ""),
    url: String(n.url ?? ""),
  }));
  return { ayahs, notes };
}

export async function getTafheemNotes(
  surah: number,
  ayah: number
): Promise<{ ayahs: TafheemAyah[]; notes: TafheemNote[] }> {
  return getTafheemAyah(surah, ayah, "en");
}

// The Urdu side of Tafheem is Maududi's original Urdu text (not a
// machine translation): get_ayahs with language "ur" returns the Urdu
// translation and his Urdu notes in the same shapes as the English.
export async function getTafheemUrdu(
  surah: number,
  ayah: number
): Promise<{ translation: string; notes: TafheemNote[] }> {
  const { ayahs, notes } = await getTafheemAyah(surah, ayah, "ur");
  const match = ayahs.find((a) => a.ayah === ayah) ?? ayahs[0];
  return { translation: match?.translation ?? "", notes };
}
