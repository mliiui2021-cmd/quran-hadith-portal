// Relevance by meaning: from a wide pool of keyword-search results,
// Gemini picks the passages that actually help answer the question,
// most relevant first.
//
// Keyword search finds passages that share the question's WORDS; it
// cannot tell a hadith about "the rights of the neighbour" from one
// about the neighbour's right of pre-emption in a land sale. The model
// reads short excerpts of every candidate and judges by meaning. One
// call covers both sources, with a short timeout: on any failure the
// keyword order stands, so this step can only improve the selection,
// never break it.

import { geminiGenerate, hasGeminiKey } from "./gemini";
import type { TafheemAyah } from "./tafheem";
import type { HadithCard } from "./source";

function excerpt(text: string, max: number): string {
  const t = text
    .replace(/^\s*\d+\s+—\s+/, "") // leading "123 — " numbering
    .replace(/\[\d+\]/g, "") // Tafheem note markers
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? t.slice(0, max) + "…" : t;
}

// Ids the model returned, in order, mapped back to candidates. Then,
// so a set never ends up nearly empty because the model was strict,
// fill up to `min` from the keyword order.
function pick<T>(ids: unknown, prefix: string, pool: T[], max: number, min: number): T[] {
  const out: T[] = [];
  const used = new Set<number>();
  if (Array.isArray(ids)) {
    for (const id of ids) {
      const m = String(id).match(new RegExp(`^${prefix}(\\d+)$`));
      if (!m) continue;
      const i = Number(m[1]) - 1;
      if (i < 0 || i >= pool.length || used.has(i)) continue;
      used.add(i);
      out.push(pool[i]);
      if (out.length >= max) return out;
    }
  }
  for (let i = 0; i < pool.length && out.length < Math.min(min, max); i++) {
    if (!used.has(i)) {
      used.add(i);
      out.push(pool[i]);
    }
  }
  return out;
}

export interface Reranked<A, H> {
  quran: A[];
  hadith: H[];
  reranked: boolean; // false when the keyword order was kept
}

export async function rerankSources<A extends TafheemAyah, H extends HadithCard>(
  question: string,
  quranPool: A[],
  hadithPool: H[],
  maxQuran: number,
  maxHadith: number
): Promise<Reranked<A, H>> {
  const keep: Reranked<A, H> = {
    quran: quranPool.slice(0, maxQuran),
    hadith: hadithPool.slice(0, maxHadith),
    reranked: false,
  };
  if (!hasGeminiKey() || quranPool.length + hadithPool.length <= 1) return keep;

  const lines: string[] = [
    "A visitor asked the question below. Choose the passages that genuinely help answer it, judging by MEANING, not by shared words.",
    "Leave out passages that only share a word with the question but are about something else.",
    `Reply with ONLY a JSON object: {"quran": [ids], "hadith": [ids]} — ids most relevant first, at most ${maxQuran} Qur'an ids and ${maxHadith} hadith ids. Use an empty list when none of a set is relevant.`,
    "",
    `Question: ${question}`,
  ];
  if (quranPool.length) {
    lines.push("", "QUR'AN CANDIDATES (Tafheem-ul-Quran translation):");
    quranPool.forEach((a, i) => lines.push(`Q${i + 1} [${a.surah}:${a.ayah}] ${excerpt(a.translation, 320)}`));
  }
  if (hadithPool.length) {
    lines.push("", "HADITH CANDIDATES (Al-Jami' al-Kamil):");
    hadithPool.forEach((h, i) => lines.push(`H${i + 1} [${h.chapterTitleEn}] ${excerpt(h.english, 380)}`));
  }

  try {
    const text = await geminiGenerate(lines.join("\n"), {
      temperature: 0,
      maxOutputTokens: 200,
      timeoutMs: 7000,
      deadlineMs: 9000,
    });
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return keep;
    const parsed = JSON.parse(m[0]) as { quran?: unknown; hadith?: unknown };
    return {
      quran: pick(parsed.quran, "Q", quranPool, maxQuran, 2),
      hadith: pick(parsed.hadith, "H", hadithPool, maxHadith, 2),
      reranked: true,
    };
  } catch {
    return keep; // timeout, quota or a malformed reply — keyword order stands
  }
}
