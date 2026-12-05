import { NextResponse } from "next/server";
import { getBooks } from "@/lib/source";

export const dynamic = "force-dynamic";

// GET /api/books -> the 66 books
export async function GET() {
  const books = await getBooks();
  return NextResponse.json({
    books: books.map((b) => ({
      number: b.book_number,
      titleEn: b.title_en,
      titleAr: b.title_ar,
    })),
  });
}
