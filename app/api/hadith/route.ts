import { NextRequest, NextResponse } from "next/server";
import { getHadithByNumber, parseNumbers } from "@/lib/source";

export const dynamic = "force-dynamic";

// GET /api/hadith?nums=1,25,100-105
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("nums") ?? "";
  const numbers = parseNumbers(raw);
  if (numbers.length === 0) {
    return NextResponse.json(
      { error: "Give at least one hadith number, e.g. ?nums=1,25,100-105" },
      { status: 400 }
    );
  }
  try {
    const cards = await Promise.all(numbers.map((n) => getHadithByNumber(n)));
    const hadiths = cards.filter((c) => c !== null);
    const missing = numbers.filter((_, i) => cards[i] === null);
    return NextResponse.json({ hadiths, missing });
  } catch {
    return NextResponse.json({ error: "The ahadith could not be loaded just now. Please try again." }, { status: 502 });
  }
}
