// Smart question analysis — converting a question into its INTENT.
//
// The search backends understand only the plain vocabulary of the
// English translations. A question can be perfectly clear yet use a
// word the translations never use: جھوٹی گواہی translates literally to
// "perjury", a word that appears in NO ayah and NO hadith (they say
// "false witness", "false testimony", "false oath"), so a literal
// search finds nothing and the user is told — wrongly — that the
// sources have nothing on the topic.
//
// This module produces alternative search phrases in the sources' own
// vocabulary, in two layers, cheapest first:
//
//  1. A small built-in phrase map for known hard words (instant, free).
//  2. Gemini intent analysis: the model reads the question in ANY
//     language, works out what it is really asking, and returns
//     alternative search phrases for that intent. The Ask routes run
//     it for every question, in parallel with the literal search, and
//     search its phrases too — the literal words of a question are
//     often not the translations' words even when results come back.
//     The search routes run it only as a rescue when the literal
//     search comes back thin. Results are cached per question for the
//     life of the server instance.
//
// Every failure here degrades silently to the caller's previous
// behaviour — this layer can only add results, never remove them.

import { geminiGenerate, hasGeminiKey } from "./gemini";

const PHRASE_MAP: Record<string, string[]> = {
  perjury: ["false witness", "false testimony", "false oath"],
};

export function phraseMapPhrases(searchQuestion: string): string[] {
  const out: string[] = [];
  for (const w of searchQuestion.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/)) {
    const p = PHRASE_MAP[w];
    if (p) out.push(...p);
  }
  return out;
}

const intentCache = new Map<string, string[]>();

export async function intentPhrases(question: string): Promise<string[]> {
  const cacheKey = question.trim().toLowerCase();
  const cached = intentCache.get(cacheKey);
  if (cached) return cached;
  if (!hasGeminiKey()) return [];
  const prompt = [
    "A searcher asked the question below. Two English-translated collections are searched by keywords: the Qur'an (Tafheem-ul-Quran translation) and a hadith collection (Al-Jami' al-Kamil). The question's own words often miss, because they are abstract, legal or modern terms, or phrased differently from the translations.",
    "Reply with ONLY a JSON array of exactly 3 short search phrases (1-3 simple English words each) that express the question's topic in the plain vocabulary of Qur'an and hadith translations, approaching the topic from different angles. Prefer the words the translations themselves would use.",
    'Example — question "perjury" → ["false witness", "false testimony", "false oath"]',
    'Example — question "what happens after death" → ["life after death", "the grave", "day of resurrection"]',
    'Example — question "how should I treat my mother" → ["kindness to parents", "mother", "honour parents"]',
    "",
    `Question: ${question}`,
  ].join("\n");
  try {
    // Short timeout: this is a rescue step in front of the answer.
    const text = await geminiGenerate(prompt, { temperature: 0.1, maxOutputTokens: 200, timeoutMs: 8000, deadlineMs: 10_000 });
    const m = text.match(/\[[\s\S]*\]/);
    if (!m) return [];
    const parsed: unknown = JSON.parse(m[0]);
    if (!Array.isArray(parsed)) return [];
    const phrases = parsed
      .filter((x): x is string => typeof x === "string")
      .map((x) => x.trim())
      .filter((x) => x.length >= 3 && x.length <= 60)
      .slice(0, 3);
    if (phrases.length) intentCache.set(cacheKey, phrases);
    return phrases;
  } catch {
    // every model failed or timed out — the caller keeps its results
    return [];
  }
}

// Alternative search phrases for a question: the built-in map first
// (free), then AI intent analysis of the ORIGINAL question, which the
// model reads in whatever language the user asked in. The Ask routes
// run this for every question (when a Gemini key is set), alongside
// the literal search; the search routes use it as a rescue when the
// literal words find little.
export async function smartPhrases(question: string, searchQuestion: string): Promise<string[]> {
  const out: string[] = [...phraseMapPhrases(searchQuestion)];
  try {
    out.push(...(await intentPhrases(question)));
  } catch {
    // intent is a rescue aid only; its failure changes nothing
  }
  return [...new Set(out.map((p) => p.trim()).filter(Boolean))].slice(0, 4);
}
