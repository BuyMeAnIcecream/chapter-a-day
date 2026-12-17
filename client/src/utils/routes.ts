import type { ChapterRef } from "../types";

/** The 27 New Testament books in order (the server and nginx.conf list the same ones) */
export const BOOKS = [
  "Matthew", "Mark", "Luke", "John", "Acts", "Romans",
  "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians",
  "1 Thessalonians", "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon",
  "Hebrews", "James", "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation",
];

/** "1 Corinthians" -> "1-corinthians" (the server builds the same slugs) */
export const bookSlug = (book: string): string => book.toLowerCase().replace(/\s+/g, "-");

const BOOK_SLUGS = new Set(BOOKS.map(bookSlug));

/** Which page a URL path is */
export type Route =
  | { page: "copyright" }
  | { page: "books" }
  | { page: "book"; book: string }
  | { page: "chapter"; chapterRef: ChapterRef }
  | { page: "home" };

export function parseRoute(pathname: string): Route {
  if (pathname === "/copyright") return { page: "copyright" };

  // A chapter page like /john/3 or /1-corinthians/13 (the server 404s unknown books)
  const chapter = pathname.match(/^\/([a-z0-9-]+)\/(\d{1,3})\/?$/i);
  if (chapter) {
    return { page: "chapter", chapterRef: { book: chapter[1].toLowerCase(), chapterNumber: Number(chapter[2]) } };
  }

  // /books, or a book's page like /john (/John too: nginx serves both)
  const single = pathname.match(/^\/([a-z0-9-]+)\/?$/i)?.[1].toLowerCase();
  if (single === "books") return { page: "books" };
  if (single && BOOK_SLUGS.has(single)) return { page: "book", book: single };

  return { page: "home" };
}
