import { NextRequest, NextResponse } from "next/server";
import {
  searchTafheemByTopic,
  getTafheemAyah,
  getTafheemNotes,
  getTafheemUrdu,
  type TafheemAyah,
  type TafheemNote,
} from "@/lib/tafheem";
import { questionToEnglish, looksRomanUrdu, romanUrduToEnglish } from "@/lib/translate";
import { smartPhrases } from "@/lib/intent";

// The "Tafheem ul Quran" tab: search Maududi's Tafheem by topic, or
// open any ayah (or a short range) by its Surah:Ayah reference. Every
// ayah comes with Maududi's translation and his explanatory notes;
// with ur=1 the original Urdu Tafheem is attached as well.

export const maxDuration = 60;

interface Item extends TafheemAyah {
  notes: TafheemNote[];
  urduText?: string;
  urduNotes?: TafheemNote[];
}

async function attachUrdu(item: Item): Promise<void> {
  try {
    const u = await getTafheemUrdu(item.surah, item.ayah);
    if (u.translation) {
      item.urduText = u.translation;
      item.urduNotes = u.notes.slice(0, 2);
    }
  } catch {
    // Urdu is best-effort; the ayah still shows without it
  }
}

async function enrich(ayahs: TafheemAyah[], urdu: boolean): Promise<Item[]> {
  return Promise.all(
    ayahs.map(async (a) => {
      const item: Item = { ...a, notes: [] };
      try {
        const { notes } = await getTafheemNotes(a.surah, a.ayah);
        item.notes = notes.slice(0, 2);
      } catch {
        // notes are best-effort
      }
      if (urdu) await attachUrdu(item);
      return item;
    })
  );
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const urdu = sp.get("ur") === "1";
  const ref = (sp.get("ref") ?? "").trim();
  const q = (sp.get("q") ?? "").trim();

  try {
    if (ref) {
      const m = ref.match(/^(\d{1,3})\s*[:. ]\s*(\d{1,3})(?:\s*-\s*(\d{1,3}))?$/);
      if (!m) {
        return NextResponse.json(
          { error: "Use the form Surah:Ayah — e.g. 2:153 or 2:153-155." },
          { status: 400 }
        );
      }
      const surah = parseInt(m[1], 10);
      const from = parseInt(m[2], 10);
      const to = m[3] ? parseInt(m[3], 10) : from;
      if (surah < 1 || surah > 114 || from < 1 || to < from || to - from > 4) {
        return NextResponse.json(
          { error: "Check the reference: surah 1–114, ayah from 1, and at most 5 ayahs in a range." },
          { status: 400 }
        );
      }
      const items: Item[] = [];
      for (let ayah = from; ayah <= to; ayah++) {
        const { ayahs, notes } = await getTafheemAyah(surah, ayah, "en");
        const match = ayahs.find((x) => x.ayah === ayah) ?? ayahs[0];
        // get_ayahs omits the surah number in its reply (the request
        // already named it) — set both numbers from the reference.
        if (match) items.push({ ...match, surah, ayah, notes: notes.slice(0, 2) });
      }
      if (items.length === 0) {
        return NextResponse.json(
          { error: "That ayah could not be loaded from Tafheem-ul-Quran." },
          { status: 404 }
        );
      }
      if (urdu) for (const item of items) await attachUrdu(item);
      return NextResponse.json({ items });
    }

    if (q.length >= 2) {
      // Their search is English-keyword based: translate an
      // Urdu/Arabic-script topic first, as the Ask routes do.
      let searchQ = q;
      const latinWords = (q.match(/[a-zA-Z]{2,}/g) ?? []).length;
      if (/[\u0600-\u06FF]/.test(q) && latinWords < 3) {
        try {
          const en = (await questionToEnglish(q)).trim();
          if (en.length >= 3) searchQ = en;
        } catch {
          // search with the raw words rather than failing
        }
      } else if (looksRomanUrdu(q)) {
        // Roman Urdu: convert with the dictionary in lib/translate.ts.
        const en = romanUrduToEnglish(q);
        if (en) searchQ = en;
      }
      let found = await searchTafheemByTopic(searchQ, 10);
      if (found.length === 0) {
        // Smart rescue: analyse the topic's intent and retry with the
        // translations' own vocabulary (see lib/intent.ts).
        const phrases = await smartPhrases(q, searchQ);
        for (const phrase of phrases) {
          found = await searchTafheemByTopic(phrase, 10);
          if (found.length) break;
        }
      }
      const ayahs = found.filter((a) => !a.comparative);
      return NextResponse.json({ items: await enrich(ayahs, urdu) });
    }

    return NextResponse.json({ error: "Give a topic or a reference." }, { status: 400 });
  } catch {
    return NextResponse.json(
      { error: "Tafheem-ul-Quran could not be reached just now. Please try again in a moment." },
      { status: 502 }
    );
  }
}
