import { NextResponse } from "next/server";
import { getBookChapters, getBookHadiths } from "@/lib/source";

export const dynamic = "force-dynamic";

// GET /api/book/12 -> chapters of book 12, each with its hadith count
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ n: string }> }
) {
  const { n } = await params;
  const bookNumber = parseInt(n, 10);
  if (!bookNumber || bookNumber < 1 || bookNumber > 66) {
    return NextResponse.json({ error: "Book number must be 1-66" }, { status: 400 });
  }
  let chapters, hadiths;
  try {
    [chapters, hadiths] = await Promise.all([getBookChapters(bookNumber), getBookHadiths(bookNumber)]);
  } catch {
    return NextResponse.json({ error: "This book could not be loaded just now. Please try again." }, { status: 502 });
  }
  const counts = new Map<string, number>();
  for (const h of hadiths) counts.set(h.chapter_id, (counts.get(h.chapter_id) ?? 0) + 1);
  return NextResponse.json({
    book: bookNumber,
    chapters: chapters.map((c) => ({
      id: c.id,
      number: c.chapter_number,
      titleEn: c.title_en,
      titleAr: c.title_ar,
      hadithCount: counts.get(c.id) ?? 0,
    })),
  });
}
