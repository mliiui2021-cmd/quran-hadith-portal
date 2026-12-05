import { NextRequest, NextResponse } from "next/server";
import { topCardsForQuestion } from "@/lib/search";
import { toSearchQuestion } from "@/lib/query";
import { smartPhrases } from "@/lib/intent";
import { geminiStream, hasGeminiKey } from "@/lib/gemini";
import { ndjsonResponse } from "@/lib/stream";
import { rerankSources } from "@/lib/rerank";
import type { HadithCard } from "@/lib/source";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/ask  { question, answerLang? }
//
// Retrieval first: the most relevant ahadith are found by full-text
// search over the whole collection. If a free Gemini API key is set
// (GEMINI_API_KEY), an AI answer is written using ONLY those ahadith,
// with [Hadith N] citations. Without a key (or if the AI call fails)
// the matching ahadith are still returned on their own.
//
// The reply is a stream of NDJSON events, like /api/combined-ask:
//   {type:"sources", hadiths, note} · {type:"answer", text}… · {type:"done", note}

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

export async function POST(req: NextRequest) {
  let question = "";
  let answerLang: "en" | "ur" | "ar" = "en";
  try {
    const body = (await req.json()) as { question?: string; answerLang?: string };
    question = (body.question ?? "").trim().slice(0, 500);
    if (body.answerLang === "ur" || body.answerLang === "ar") answerLang = body.answerLang;
  } catch {
    // fall through to the length check
  }
  if (question.length < 4) {
    return NextResponse.json({ error: "Type a question first." }, { status: 400 });
  }

  return ndjsonResponse(async (send) => {
    // The corpus is indexed in English (see lib/query.ts); the answer
    // still uses the original question.
    const searchQuestion = (await toSearchQuestion(question)).text;

    // A wide pool: the literal question plus, when AI is on, intent
    // phrases searched alongside it (without AI, only as a rescue when
    // the literal search is thin); then the model picks the ahadith
    // that answer the question by meaning (lib/rerank.ts).
    const ai = hasGeminiKey();
    const phrasesP = ai ? smartPhrases(question, searchQuestion) : null;
    const pool = await topCardsForQuestion(searchQuestion, 12);
    const phrases = phrasesP ? await phrasesP : pool.length < 5 ? await smartPhrases(question, searchQuestion) : [];
    if (phrases.length) {
      const more = await Promise.all(phrases.map((p) => topCardsForQuestion(p, 8).catch(() => [] as HadithCard[])));
      for (let r = 0; r < 8; r++) {
        for (const list of more) {
          const h = list[r];
          if (h && !pool.some((x) => x.number === h.number)) pool.push(h);
        }
      }
    }
    const hadiths = (await rerankSources(question, [], pool.slice(0, 20), 0, 8)).hadith;

    if (hadiths.length === 0) {
      send({ type: "sources", hadiths: [], note: null, aiComing: false });
      send({
        type: "done",
        note: "No ahadith matched the words in this question. Try simpler words, e.g. 'patience', 'parents', 'charity'.",
      });
      return;
    }
    send({ type: "sources", hadiths, note: null, aiComing: hasGeminiKey() });

    if (!hasGeminiKey()) {
      send({ type: "done", note: "AI answers are not switched on yet — here are the most relevant ahadith for your question." });
      return;
    }
    try {
      for await (const piece of geminiStream(buildPrompt(question, hadiths, answerLang), {
        temperature: 0.2,
        maxOutputTokens: 800,
      })) {
        send({ type: "answer", text: piece });
      }
      send({ type: "done", note: null });
    } catch (e) {
      const why = e instanceof Error ? e.message : "unknown error";
      send({ type: "answer-failed" });
      send({ type: "done", note: `The AI answer could not be generated this time (${why}) — here are the most relevant ahadith.` });
    }
  });
}
