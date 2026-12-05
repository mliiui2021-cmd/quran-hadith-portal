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
//     it whenever the literal search comes back missing or thin —
//     the same loop a human researcher follows: search, judge the
//     haul, re-analyse, search again with better phrases. A question
//     whose literal words already fill both sources skips it, so it
//     costs no extra quota there. Results are cached per question
//     for the life of the server instance.
//
// Every failure here degrades silently to the caller's previous
// behaviour — this layer can only add results, never remove them.

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite"];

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
  const key = process.env.GEMINI_API_KEY;
  if (!key) return [];
  const prompt = [
    "A searcher asked the question below. Two English-translated collections are searched by keywords: the Qur'an (Tafheem-ul-Quran translation) and a hadith collection (Al-Jami' al-Kamil). The question's literal words found nothing, usually because they are abstract, legal or modern terms the translations do not use.",
    "Reply with ONLY a JSON array of exactly 3 short search phrases (2-4 simple English words each) that express the question's topic in the plain vocabulary of Qur'an and hadith translations, approaching the topic from different angles.",
    'Example — question "perjury" → ["false witness", "false testimony", "false oath"]',
    'Example — question "what happens after death" → ["life after death", "the grave", "day of resurrection"]',
    "",
    `Question: ${question}`,
  ].join("\n");
  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 200 },
          }),
        }
      );
      if (!res.ok) continue; // model gone or quota hit — try the next
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
      const m = text.match(/\[[\s\S]*\]/);
      if (!m) continue;
      const parsed: unknown = JSON.parse(m[0]);
      if (!Array.isArray(parsed)) continue;
      const phrases = parsed
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim())
        .filter((x) => x.length >= 3 && x.length <= 60)
        .slice(0, 3);
      if (phrases.length) {
        intentCache.set(cacheKey, phrases);
        return phrases;
      }
    } catch {
      // a failed model changes nothing — try the next one
      continue;
    }
  }
  return [];
}

// All rescue phrases for a failed search: the built-in map first
// (free), then AI intent analysis of the ORIGINAL question, which the
// model reads in whatever language the user asked in.
export async function smartPhrases(question: string, searchQuestion: string): Promise<string[]> {
  const out: string[] = [...phraseMapPhrases(searchQuestion)];
  try {
    out.push(...(await intentPhrases(question)));
  } catch {
    // intent is a rescue aid only; its failure changes nothing
  }
  return [...new Set(out.map((p) => p.trim()).filter(Boolean))].slice(0, 4);
}
