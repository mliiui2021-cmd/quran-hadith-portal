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
  const hadiths = [];
  const missing: number[] = [];
  for (const n of numbers) {
    const card = await getHadithByNumber(n);
    if (card) hadiths.push(card);
    else missing.push(n);
  }
  return NextResponse.json({ hadiths, missing });
}
