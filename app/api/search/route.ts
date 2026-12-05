import { NextRequest, NextResponse } from "next/server";
import { searchCards } from "@/lib/search";
import { toSearchQuestion } from "@/lib/query";
import { smartPhrases } from "@/lib/intent";
import type { HadithCard } from "@/lib/source";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/search?q=patience — full-text search over all 16,546 ahadith.
// The first call on a cold instance loads the whole corpus (a few seconds).
//
// Queries may be typed in English, Arabic, Urdu or Roman Urdu.
// Arabic is matched
// directly against the Arabic texts; an Urdu/Arabic-script query is
// ALSO translated to English and searched against the English texts,
// and the two result sets are merged — Urdu phrases in particular
// match almost nothing directly, because the corpus holds Arabic and
// English only.
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return NextResponse.json({ error: "Type at least 2 characters to search." }, { status: 400 });
  }
  try {
    // The raw query (Arabic matches the Arabic texts directly) and the
    // English conversion run side by side.
    const [direct, sq] = await Promise.all([searchCards(q, 20), toSearchQuestion(q)]);
    const isScript = sq.kind === "script";
    const isRoman = sq.kind === "roman";
    const en = sq.kind !== "english" && !sq.translateFailed && sq.text !== q ? sq.text.trim() : null;

    type CardSet = Awaited<ReturnType<typeof searchCards>>;
    const sets: CardSet[] = [];
    let viaEn: CardSet | null = null;
    if (en && en.length >= 2) {
      viaEn = await searchCards(en, 20);
    }
    // Intent analysis for the search box, as in the Ask tabs: when a
    // query had to be translated or converted, its literal words are
    // unreliable (an Urdu question about false testimony translates
    // to "perjury", a word no hadith contains). When the best literal
    // wording found little — or nothing at all in any language —
    // analyse the intent and search those phrases FIRST; they carry
    // the meaning (see lib/intent.ts).
    const bestTotal = Math.max(direct.total, viaEn?.total ?? 0);
    if (((isScript || isRoman) && bestTotal < 50) || bestTotal === 0) {
      const phrases = await smartPhrases(q, en ?? q);
      sets.push(...(await Promise.all(phrases.map((phrase) => searchCards(phrase, 20)))));
    }
    if (viaEn) sets.push(viaEn);
    sets.push(direct);

    const seen = new Set<number>();
    const merged: HadithCard[] = [];
    let total = 0;
    let dupes = 0;
    for (const set of sets) {
      total += set.total;
      for (const h of set.hadiths) {
        if (seen.has(h.number)) dupes++;
        else {
          seen.add(h.number);
          merged.push(h);
        }
      }
    }
    return NextResponse.json({
      hadiths: merged.slice(0, 20),
      total: Math.max(merged.length, total - dupes),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Search failed" },
      { status: 500 }
    );
  }
}
