import { NextRequest, NextResponse } from "next/server";
import { topCardsForQuestion } from "@/lib/search";
import { questionToEnglish, looksRomanUrdu, romanUrduToEnglish } from "@/lib/translate";
import { smartPhrases } from "@/lib/intent";
import type { HadithCard } from "@/lib/source";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/ask  { question: "..." }
//
// Retrieval first: the most relevant ahadith are found by full-text
// search over the whole collection. If a free Gemini API key is set
// (GEMINI_API_KEY), an AI answer is written using ONLY those ahadith,
// with [Hadith N] citations. Without a key (or if the AI call fails)
// the matching ahadith are still returned on their own.

// Google retires free-tier model IDs regularly (gemini-2.0-flash was
// shut down in June 2026) — try the current free models in order.
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite"];

function buildPrompt(question: string, cards: HadithCard[], answerLang: "en" | "ur" | "ar" = "en"): string {
  const texts = cards
    .map((c) => `[Hadith ${c.number}] (${c.bookTitleEn} — ${c.chapterTitleEn})\n${c.english}`)
    .join("\n\n");
  return [
    "You answer questions about Islam using ONLY the ahadith provided below, which are from Al-Jami' al-Kamil.",
    "Rules:",
    "- Use only the provided ahadith. Do not add information from outside them.",
    "- After each point, cite the hadith like this: [Hadith 123].",
    "- If the provided ahadith do not answer the question, say so plainly and briefly.",
    "- Keep the answer short (at most about 200 words), clear and respectful.",
    "- Do not issue fatwas or rulings; summarise what the ahadith say.",
    ...(answerLang === "ur"
      ? ["- Write the entire answer in Urdu (Urdu script). Keep the citations in the form [Hadith 123]."]
      : answerLang === "ar"
        ? ["- Write the entire answer in Arabic. Keep the citations in the form [Hadith 123]."]
        : ["- Write the entire answer in English, even if the question is written in another language."]),
    "",
    `Question: ${question}`,
    "",
    "Ahadith:",
    texts,
  ].join("\n");
}

async function geminiAnswer(question: string, cards: HadithCard[], answerLang: "en" | "ur" | "ar" = "en"): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("no-key");
  let lastError: Error | null = null;
  for (const model of GEMINI_MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: buildPrompt(question, cards, answerLang) }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 800 },
        }),
      }
    );
    if (!res.ok) {
      lastError = new Error(`Gemini returned ${res.status} (${model})`);
      if (res.status === 404 || res.status === 429) continue;
      throw lastError;
    }
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
    if (!text) {
      lastError = new Error(`Gemini returned an empty answer (${model})`);
      continue;
    }
    return text;
  }
  throw lastError ?? new Error("Gemini failed");
}

export async function POST(req: NextRequest) {
  let question = "";
  let answerLang: "en" | "ur" | "ar" = "en";
  try {
    const body = (await req.json()) as { question?: string; answerLang?: string };
    question = (body.question ?? "").trim();
    if (body.answerLang === "ur" || body.answerLang === "ar") answerLang = body.answerLang;
  } catch {
    // fall through to the length check
  }
  if (question.length < 4) {
    return NextResponse.json({ error: "Type a question first." }, { status: 400 });
  }
  // The corpus is indexed in English: translate Urdu/Arabic-script
  // questions before searching (the answer still uses the original).
  let searchQuestion = question;
  const latinWords = (question.match(/[a-zA-Z]{2,}/g) ?? []).length;
  if (/[\u0600-\u06FF]/.test(question) && latinWords < 3) {
    try {
      const en = (await questionToEnglish(question)).trim();
      if (en.length >= 3) searchQuestion = en;
    } catch {
      // search with the raw question rather than failing
    }
  } else if (looksRomanUrdu(question)) {
    // Roman Urdu: convert with the dictionary in lib/translate.ts
    // (the free translators cannot read Roman Urdu).
    const en = romanUrduToEnglish(question);
    if (en) searchQuestion = en;
  }
  try {
    let hadiths = await topCardsForQuestion(searchQuestion, 8);
    if (hadiths.length < 5) {
      // Intent analysis: the literal search came back thin, so
      // re-analyse what the question is really about and search its
      // intent phrases too, merging the finds (see lib/intent.ts).
      const phrases = await smartPhrases(question, searchQuestion);
      for (const phrase of phrases) {
        if (hadiths.length >= 8) break;
        const more = await topCardsForQuestion(phrase, 8).catch(() => []);
        for (const h of more) if (!hadiths.some((x) => x.number === h.number)) hadiths.push(h);
      }
      hadiths = hadiths.slice(0, 8);
    }
    if (hadiths.length === 0) {
      return NextResponse.json({
        answer: null,
        note: "No ahadith matched the words in this question. Try simpler words, e.g. 'patience', 'parents', 'charity'.",
        hadiths: [],
      });
    }
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({
        answer: null,
        note: "AI answers are not switched on yet — here are the most relevant ahadith for your question.",
        hadiths,
      });
    }
    try {
      const answer = await geminiAnswer(question, hadiths, answerLang);
      return NextResponse.json({ answer, note: null, hadiths });
    } catch (e) {
      const why = e instanceof Error ? e.message : "unknown error";
      return NextResponse.json({
        answer: null,
        note: `The AI answer could not be generated this time (${why}) — here are the most relevant ahadith.`,
        hadiths,
      });
    }
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Ask failed" },
      { status: 500 }
    );
  }
}
