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
  const hadiths = await getChapterHadiths(book, chapterId);
  return NextResponse.json({ hadiths });
}
