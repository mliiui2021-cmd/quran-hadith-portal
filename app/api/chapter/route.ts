import { NextRequest, NextResponse } from "next/server";
import { getChapterHadiths } from "@/lib/source";

export const dynamic = "force-dynamic";

// GET /api/chapter?book=12&chapterId=<uuid> -> all ahadith of that chapter
export async function GET(req: NextRequest) {
  const book = parseInt(req.nextUrl.searchParams.get("book") ?? "", 10);
  const chapterId = req.nextUrl.searchParams.get("chapterId") ?? "";
  if (!book || !chapterId) {
    return NextResponse.json({ error: "book and chapterId are required" }, { status: 400 });
  }
  if (book < 1 || book > 66) {
    return NextResponse.json({ error: "Book number must be 1-66" }, { status: 400 });
  }
  try {
    const hadiths = await getChapterHadiths(book, chapterId);
    return NextResponse.json({ hadiths });
  } catch {
    return NextResponse.json({ error: "This chapter could not be loaded just now. Please try again." }, { status: 502 });
  }
}
