import { NextRequest, NextResponse } from "next/server";
import { getHadithByNumber } from "@/lib/source";
import { getSavedUrdu, storageKind, translateToUrdu } from "@/lib/translate";

export const dynamic = "force-dynamic";

// GET /api/urdu?n=25 -> Urdu machine translation of hadith 25.
// Translated once, then served from the saved store.
export async function GET(req: NextRequest) {
  const n = parseInt(req.nextUrl.searchParams.get("n") ?? "", 10);
  if (!n) return NextResponse.json({ error: "n is required" }, { status: 400 });

  const saved = await getSavedUrdu(n);
  if (saved) {
    return NextResponse.json({ number: n, urdu: saved.urdu, cached: true, storage: storageKind() });
  }
  const card = await getHadithByNumber(n);
  if (!card) return NextResponse.json({ error: "Hadith not found" }, { status: 404 });
  try {
    const entry = await translateToUrdu(n, card.english);
    return NextResponse.json({ number: n, urdu: entry.urdu, cached: false, storage: storageKind() });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Translation failed" },
      { status: 502 }
    );
  }
}
