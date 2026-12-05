import { NextResponse } from "next/server";
import { getBooks } from "@/lib/source";

export const dynamic = "force-dynamic";

// GET /api/books -> the 66 books
export async function GET() {
  let books;
  try {
    books = await getBooks();
  } catch {
    return NextResponse.json({ error: "The list of books could not be loaded just now. Please try again." }, { status: 502 });
  }
  return NextResponse.json({
    books: books.map((b) => ({
      number: b.book_number,
      titleEn: b.title_en,
      titleAr: b.title_ar,
    })),
  });
}
