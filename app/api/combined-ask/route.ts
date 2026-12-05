import { NextRequest, NextResponse } from "next/server";
import { searchTafheemByTopic, getTafheemNotes, getTafheemUrdu, type TafheemAyah, type TafheemNote } from "@/lib/tafheem";
import { questionToEnglish, looksRomanUrdu, romanUrduToEnglish } from "@/lib/translate";
import { smartPhrases } from "@/lib/intent";
import { topCardsForQuestion } from "@/lib/search";
import type { HadithCard } from "@/lib/source";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/combined-ask  { question: "..." }
//
// One question, two sources:
//  1. Tafheem ul Quran, through the public MCP server of
//     tafheemulquran.net (search, plus Maududi's notes on the top ayah).
//  2. Jami ul Kamil, through this portal's full-text search.
// If a Gemini key is set, an AI answer is written from ONLY those
// results, with citations. Otherwise (or on AI failure) both result
// sets are returned on their own.

export interface TafheemItem extends TafheemAyah {
  notes: TafheemNote[];
  // Maududi's original Urdu Tafheem text + Urdu notes, attached only
  // when the client asks for Urdu.
  urduText?: string;
  urduNotes?: TafheemNote[];
}

export type AnswerLang = "en" | "ur" | "ar";

function buildPrompt(
  question: string,
  tafheem: TafheemItem[],
  hadiths: HadithCard[],
  answerLang: AnswerLang = "en"
): string {
  const quranPart = tafheem
    .map((a) => {
      const notes = a.notes
        .map((n) => `  Maududi's note ${n.note}: ${n.text.slice(0, 1200)}`)
        .join("\n");
      return `[Quran ${a.surah}:${a.ayah}] (Tafheem-ul-Quran translation)\n${a.translation}${notes ? `\n${notes}` : ""}`;
    })
    .join("\n\n");
  const hadithPart = hadiths
    .map((h) => `[Hadith ${h.number}] (${h.bookTitleEn} — ${h.chapterTitleEn})\n${h.english.slice(0, 900)}`)
    .join("\n\n");
  return [
    "You answer a question using ONLY the two source sets provided below: Tafheem-ul-Quran (Maududi) and Al-Jami' al-Kamil ahadith.",
    "Rules:",
    "- Use only the provided material. Do not add information from outside it.",
    "- Structure the answer with these two headings, in this order: 'From the Qur'an (Tafheem ul Quran)' then 'From the Hadith (Jami ul Kamil)'. End with a short 'In short' paragraph.",
    "- Cite as you go: Quran points like [Quran 2:153], hadith points like [Hadith 4201].",
    "- Attribute explanations to Maududi only when they come from the notes marked as his.",
    "- If one source set is empty or off-topic, say so briefly under its heading instead of inventing content. Never stretch an off-topic passage to fit the question.",
    "- Do not issue fatwas or rulings. Summarise what the sources say. Keep the whole answer under about 350 words.",
    ...(answerLang === "ur"
      ? ["- Write the entire answer in Urdu (Urdu script), including the two headings and the 'In short' paragraph — translate the headings into Urdu. Keep the citations in the form [Quran 2:153] and [Hadith 4201]."]
      : answerLang === "ar"
        ? ["- Write the entire answer in Arabic, including the two headings and the 'In short' paragraph — translate the headings into Arabic. Keep the citations in the form [Quran 2:153] and [Hadith 4201]."]
        : ["- Write the entire answer in English, even if the question is written in another language."]),
    "",
    `Question: ${question}`,
    "",
    "TAFHEEM RESULTS:",
    quranPart || "(none)",
    "",
    "JAMI UL KAMIL RESULTS:",
    hadithPart || "(none)",
  ].join("\n");
}

// Google retires free-tier model IDs regularly — gemini-2.0-flash was
// shut down in June 2026, which silently broke AI answers here until
// the model list was updated. Try the current free models in order.
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite"];

async function geminiAnswer(prompt: string): Promise<string> {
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
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 1200 },
        }),
      }
    );
    if (!res.ok) {
      lastError = new Error(`Gemini returned ${res.status} (${model})`);
      if (res.status === 404 || res.status === 429) continue; // model gone or its quota hit — try the next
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
  let answerLang: AnswerLang = "en";
  let wantUrdu = false;
  try {
    const body = (await req.json()) as { question?: string; answerLang?: string; urdu?: boolean };
    question = (body.question ?? "").trim();
    if (body.answerLang === "ur" || body.answerLang === "ar") answerLang = body.answerLang;
    wantUrdu = body.urdu === true;
  } catch {
    // fall through
  }
  if (question.length < 4) {
    return NextResponse.json({ error: "Type a question first." }, { status: 400 });
  }

  const notes: string[] = [];

  // Both search backends are indexed in English. A question typed in
  // Urdu/Arabic script is translated to English for SEARCHING (the
  // answer is still written for the original question, in the chosen
  // answer language). Without this, an Urdu question retrieved
  // unrelated passages (e.g. Noah's ark for a question about ihsan).
  let searchQuestion = question;
  const latinWords = (question.match(/[a-zA-Z]{2,}/g) ?? []).length;
  if (/[\u0600-\u06FF]/.test(question) && latinWords < 3) {
    try {
      const en = (await questionToEnglish(question)).trim();
      if (en.length >= 3) searchQuestion = en;
    } catch {
      notes.push("The question could not be translated into English for searching, so results may be off target — English keywords search best.");
    }
  } else if (looksRomanUrdu(question)) {
    // Roman Urdu: the free translators cannot read it, so convert it
    // with the dictionary in lib/translate.ts.
    const en = romanUrduToEnglish(question);
    if (en) searchQuestion = en;
  }

  // --- Both sources in parallel (a cold Jami corpus load is slow;
  // running the two lookups side by side keeps the total wait down) ---
  const [tafheemResult, jamiResult] = await Promise.all([
    (async (): Promise<{ items: TafheemItem[]; failed: boolean }> => {
      try {
        const ayahs = await searchTafheemByTopic(searchQuestion, 7);
        const items = ayahs.map((a) => ({ ...a, notes: [] as TafheemNote[] }));
        const top = items.find((a) => !a.comparative) ?? items[0];
        if (top) {
          try {
            const withNotes = await getTafheemNotes(top.surah, top.ayah);
            top.notes = withNotes.notes.slice(0, 2);
          } catch {
            // notes are an enrichment; the ayah list still stands
          }
        }
        return { items, failed: false };
      } catch {
        return { items: [], failed: true };
      }
    })(),
    (async (): Promise<{ items: HadithCard[]; failed: boolean }> => {
      try {
        return { items: await topCardsForQuestion(searchQuestion, 6), failed: false };
      } catch {
        return { items: [], failed: true };
      }
    })(),
  ]);
  const tafheem = tafheemResult.items;
  const hadiths = jamiResult.items;

  // Intent analysis, the way a researcher works: if the first search
  // comes back thin, step back, re-analyse what the question is really
  // about, and search again with better phrases — the sources' own
  // vocabulary (see lib/intent.ts). A question whose literal words
  // already filled both sources needs no second pass.
  if (tafheem.length < 3 || hadiths.length < 3) {
    const phrases = await smartPhrases(question, searchQuestion);
    for (const phrase of phrases) {
      if (tafheem.length >= 5 && hadiths.length >= 4) break;
      const [t2, j2] = await Promise.all([
        searchTafheemByTopic(phrase, 7).catch(() => [] as TafheemAyah[]),
        topCardsForQuestion(phrase, 6).catch(() => [] as HadithCard[]),
      ]);
      for (const a of t2) {
        if (!tafheem.some((x) => x.surah === a.surah && x.ayah === a.ayah)) tafheem.push({ ...a, notes: [] });
      }
      for (const h of j2) {
        if (!hadiths.some((x) => x.number === h.number)) hadiths.push(h);
      }
    }
    tafheem.splice(7);
    hadiths.splice(6);
    if (tafheem.length && tafheem.every((a) => a.notes.length === 0)) {
      const top = tafheem.find((a) => !a.comparative) ?? tafheem[0];
      try {
        const withNotes = await getTafheemNotes(top.surah, top.ayah);
        top.notes = withNotes.notes.slice(0, 2);
      } catch {
        // notes are an enrichment; the ayah list still stands
      }
    }
  }
  if (tafheemResult.failed && tafheem.length === 0) notes.push("Tafheem ul Quran could not be reached this time.");
  if (jamiResult.failed && hadiths.length === 0) notes.push("The Jami ul Kamil search could not be completed this time.");

  // Urdu Tafheem (Maududi's original Urdu text) for each ayah, when the
  // client asked for it — fetched in parallel, best-effort per ayah.
  if (wantUrdu && tafheem.length > 0) {
    await Promise.all(
      tafheem.map(async (item) => {
        try {
          const u = await getTafheemUrdu(item.surah, item.ayah);
          item.urduText = u.translation;
          item.urduNotes = u.notes.slice(0, 2);
        } catch {
          // the English side of the card still stands
        }
      })
    );
  }

  if (tafheem.length === 0 && hadiths.length === 0) {
    return NextResponse.json({
      answer: null,
      note:
        notes.join(" ") ||
        "Neither source returned material for this question. Try simpler topic words, e.g. 'patience', 'parents', 'charity'.",
      tafheem,
      hadiths,
    });
  }

  // --- AI synthesis ---
  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json({
      answer: null,
      note: [...notes, "AI answers are not switched on yet — here are the passages from both sources."].join(" "),
      tafheem,
      hadiths,
    });
  }
  try {
    const answer = await geminiAnswer(buildPrompt(question, tafheem, hadiths, answerLang));
    return NextResponse.json({ answer, note: notes.join(" ") || null, tafheem, hadiths });
  } catch (e) {
    const why = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({
      answer: null,
      note: [...notes, `The AI answer could not be generated this time (${why}) — here are the passages from both sources.`].join(" "),
      tafheem,
      hadiths,
    });
  }
}
