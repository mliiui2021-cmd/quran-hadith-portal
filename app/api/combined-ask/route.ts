import { NextRequest, NextResponse } from "next/server";
import { searchTafheem, searchTafheemByTopic, getTafheemNotes, getTafheemUrdu, type TafheemAyah, type TafheemNote } from "@/lib/tafheem";
import { rerankSources } from "@/lib/rerank";
import { toSearchQuestion } from "@/lib/query";
import { smartPhrases } from "@/lib/intent";
import { topCardsForQuestion } from "@/lib/search";
import { geminiStream, hasGeminiKey } from "@/lib/gemini";
import { ndjsonResponse } from "@/lib/stream";
import type { HadithCard } from "@/lib/source";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/combined-ask  { question, answerLang?, urdu? }
//
// One question, two sources:
//  1. Tafheem ul Quran, through the public MCP server of
//     tafheemulquran.net (search, plus Maududi's notes on the top ayah).
//  2. Jami ul Kamil, through this portal's full-text search.
//
// The reply is a STREAM of NDJSON events (see lib/stream.ts):
//   {type:"sources", tafheem, hadiths, note}  — as soon as both searches finish
//   {type:"urdu", items}                     — Maududi's Urdu text, when asked for
//   {type:"answer", text}                    — the AI answer, piece by piece
//   {type:"done", note}                      — end; note explains a missing answer
// If no Gemini key is set, or the AI call fails, the passages from both
// sources still stand on their own.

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

async function attachTopNotes(items: TafheemItem[]): Promise<void> {
  const top = items.find((a) => !a.comparative) ?? items[0];
  if (!top || top.notes.length) return;
  try {
    const withNotes = await getTafheemNotes(top.surah, top.ayah);
    top.notes = withNotes.notes.slice(0, 2);
  } catch {
    // notes are an enrichment; the ayah list still stands
  }
}

export async function POST(req: NextRequest) {
  let question = "";
  let answerLang: AnswerLang = "en";
  let wantUrdu = false;
  try {
    const body = (await req.json()) as { question?: string; answerLang?: string; urdu?: boolean };
    question = (body.question ?? "").trim().slice(0, 500);
    if (body.answerLang === "ur" || body.answerLang === "ar") answerLang = body.answerLang;
    wantUrdu = body.urdu === true;
  } catch {
    // fall through
  }
  if (question.length < 4) {
    return NextResponse.json({ error: "Type a question first." }, { status: 400 });
  }

  return ndjsonResponse(async (send) => {
    const notes: string[] = [];

    // Both search backends are indexed in English (see lib/query.ts).
    const sq = await toSearchQuestion(question);
    if (sq.translateFailed) {
      notes.push("The question could not be translated into English for searching, so results may be off target — English keywords search best.");
    }
    const searchQuestion = sq.text;

    // --- Retrieval: a wide pool from both sources, in parallel ---
    // 1. The literal question, searched at once in both sources.
    // 2. Intent analysis (lib/intent.ts) — runs alongside step 1 for
    //    every question when AI is on: the question's own words are
    //    often not the translations' words. Its phrases are searched too.
    //    Without AI it is only a rescue when the literal search is thin.
    // 3. With AI on, the model picks the passages that answer the
    //    question by meaning from the merged pool (lib/rerank.ts).
    const ai = hasGeminiKey();
    const phrasesP = ai ? smartPhrases(question, searchQuestion) : null;
    const [tafheemResult, jamiResult] = await Promise.all([
      searchTafheemByTopic(searchQuestion, 10)
        .then((items) => ({ items, failed: false }))
        .catch(() => ({ items: [] as TafheemAyah[], failed: true })),
      topCardsForQuestion(searchQuestion, 10)
        .then((items) => ({ items, failed: false }))
        .catch(() => ({ items: [] as HadithCard[], failed: true })),
    ]);
    const tafheemPool: TafheemAyah[] = [...tafheemResult.items];
    const hadithPool: HadithCard[] = [...jamiResult.items];

    const phrases = phrasesP
      ? await phrasesP
      : tafheemPool.length < 3 || hadithPool.length < 3
        ? await smartPhrases(question, searchQuestion)
        : [];
    if (phrases.length) {
      // Each phrase is searched once in each source, all in parallel.
      // (One Tafheem call per phrase, not the full topic search, to keep
      // the burst on their server small.)
      const more = await Promise.all(
        phrases.map((phrase) =>
          Promise.all([
            searchTafheem(phrase, 8).catch(() => [] as TafheemAyah[]),
            topCardsForQuestion(phrase, 6).catch(() => [] as HadithCard[]),
          ])
        )
      );
      // Interleave the phrases' finds so every angle is represented.
      for (let r = 0; r < 8; r++) {
        for (const [t2, j2] of more) {
          const a = t2[r];
          if (a && !tafheemPool.some((x) => x.surah === a.surah && x.ayah === a.ayah)) tafheemPool.push(a);
          const h = j2[r];
          if (h && !hadithPool.some((x) => x.number === h.number)) hadithPool.push(h);
        }
      }
    }

    const picked = await rerankSources(question, tafheemPool.slice(0, 16), hadithPool.slice(0, 18), 7, 6);
    const tafheem: TafheemItem[] = picked.quran.map((a) => ({ ...a, notes: [] as TafheemNote[] }));
    const hadiths: HadithCard[] = picked.hadith;
    await attachTopNotes(tafheem);

    if (tafheemResult.failed && tafheem.length === 0) notes.push("Tafheem ul Quran could not be reached this time.");
    if (jamiResult.failed && hadiths.length === 0) notes.push("The Jami ul Kamil search could not be completed this time.");

    const nothing = tafheem.length === 0 && hadiths.length === 0;
    send({
      type: "sources",
      tafheem,
      hadiths,
      note: notes.join(" ") || null,
      aiComing: !nothing && hasGeminiKey(),
    });
    if (nothing) {
      send({
        type: "done",
        note: notes.length
          ? null
          : "Neither source returned material for this question. Try simpler topic words, e.g. 'patience', 'parents', 'charity'.",
      });
      return;
    }

    // Urdu Tafheem (Maududi's original Urdu text) for each ayah, when the
    // client asked for it — fetched alongside the AI answer.
    const urduDone =
      wantUrdu && tafheem.length > 0
        ? Promise.all(
            tafheem.map(async (item) => {
              try {
                const u = await getTafheemUrdu(item.surah, item.ayah);
                return { surah: item.surah, ayah: item.ayah, urduText: u.translation, urduNotes: u.notes.slice(0, 2) };
              } catch {
                return null; // the English side of the card still stands
              }
            })
          ).then((items) => {
            const got = items.filter(Boolean);
            if (got.length) send({ type: "urdu", items: got });
          })
        : Promise.resolve();

    // --- AI synthesis, streamed ---
    let doneNote: string | null = null;
    if (!hasGeminiKey()) {
      doneNote = "AI answers are not switched on yet — here are the passages from both sources.";
    } else {
      try {
        for await (const piece of geminiStream(buildPrompt(question, tafheem, hadiths, answerLang), {
          temperature: 0.2,
          maxOutputTokens: 1200,
        })) {
          send({ type: "answer", text: piece });
        }
      } catch (e) {
        const why = e instanceof Error ? e.message : "unknown error";
        doneNote = `The AI answer could not be generated this time (${why}) — the passages from both sources are below.`;
        send({ type: "answer-failed" });
      }
    }
    await urduDone;
    send({ type: "done", note: doneNote });
  });
}
