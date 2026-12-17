import type { Chapter } from "@prisma/client";
import { prisma } from "./db";
import { BOOK_IDS, getNkjvChapter, isNkjvEnabled } from "./nkjv";

export type Translation = "NKJV" | "KJV";

export type ChapterText = {
  content: string;
  translation: Translation;
  copyright: string | null;
  fumsToken: string | null;
};

/** "1 Corinthians" -> "1-corinthians", for chapter page URLs like /1-corinthians/13 */
export const bookSlug = (book: string): string => book.toLowerCase().replace(/\s+/g, "-");

const BOOKS_BY_SLUG = new Map(Object.keys(BOOK_IDS).map((book) => [bookSlug(book), book]));

/** "1-corinthians" -> "1 Corinthians", or null for a slug that isn't a New Testament book */
export const bookFromSlug = (slug: string): string | null =>
  BOOKS_BY_SLUG.get(slug.toLowerCase()) ?? null;

export const chapterPath = (chapter: { book: string; chapterNumber: number }): string =>
  `/${bookSlug(chapter.book)}/${chapter.chapterNumber}`;

/** ?translation=kjv asks for the KJV; anything else gets the NKJV */
export const parseTranslation = (value: unknown): Translation =>
  String(value ?? "").toLowerCase() === "kjv" ? "KJV" : "NKJV";

/**
 * The chapter text in the requested translation. The NKJV comes from API.Bible;
 * the KJV (public domain) comes from our database, and is also the fallback when
 * API.Bible isn't configured or reachable.
 */
export async function getChapterText(chapter: Chapter, translation: Translation): Promise<ChapterText> {
  if (translation === "NKJV" && isNkjvEnabled()) {
    try {
      const nkjv = await getNkjvChapter(chapter.book, chapter.chapterNumber);
      return { translation: "NKJV", ...nkjv };
    } catch (error) {
      console.error("NKJV fetch failed, serving KJV:", error);
    }
  }
  return { content: chapter.content, translation: "KJV", copyright: null, fumsToken: null };
}

/** The chapter at a page URL's book slug and number, or null */
export async function findChapterBySlug(slug: string, chapterNumber: string): Promise<Chapter | null> {
  const book = bookFromSlug(slug);
  const number = Number(chapterNumber);
  if (!book || !Number.isInteger(number) || number < 1) return null;
  return prisma.chapter.findFirst({ where: { book, chapterNumber: number } });
}

export type ChapterLink = { book: string; chapterNumber: number; path: string };

const toLink = (chapter: Chapter | null): ChapterLink | null =>
  chapter
    ? { book: chapter.book, chapterNumber: chapter.chapterNumber, path: chapterPath(chapter) }
    : null;

/** The chapters before and after this one in reading order (none before Matthew 1 or after Revelation 22) */
export async function getNeighbours(chapter: Chapter) {
  const [previous, next] = await Promise.all([
    prisma.chapter.findUnique({ where: { sequence: chapter.sequence - 1 } }),
    prisma.chapter.findUnique({ where: { sequence: chapter.sequence + 1 } }),
  ]);
  return { previous: toLink(previous), next: toLink(next) };
}

/** The 27 New Testament books in reading order */
export const BOOKS: readonly string[] = Object.keys(BOOK_IDS);

/** The name a book goes by in titles: "John" -> "Gospel of John" */
const LONG_TITLES: Record<string, string> = {
  Matthew: "Gospel of Matthew",
  Mark: "Gospel of Mark",
  Luke: "Gospel of Luke",
  John: "Gospel of John",
  Acts: "Acts of the Apostles",
  Revelation: "Book of Revelation",
};
export const bookTitle = (book: string): string => LONG_TITLES[book] ?? book;

/** "1 Corinthians" -> "/1-corinthians", the page listing its chapters */
export const bookPath = (book: string): string => `/${bookSlug(book)}`;

export type BookSummary = {
  book: string;
  title: string;
  slug: string;
  path: string;
  chapterCount: number;
};

const toSummary = (book: string, chapterCount: number): BookSummary => ({
  book,
  title: bookTitle(book),
  slug: bookSlug(book),
  path: bookPath(book),
  chapterCount,
});

/** Every book in order, with how many of its chapters the site has */
export async function getBookSummaries(): Promise<BookSummary[]> {
  const counts = await prisma.chapter.groupBy({ by: ["book"], _count: { _all: true } });
  const countByBook = new Map(counts.map((row) => [row.book, row._count._all]));
  return BOOKS.map((book) => toSummary(book, countByBook.get(book) ?? 0));
}

export type BookChapter = { chapterNumber: number; path: string; commentCount: number };

/** A book's page by its URL slug: the book and its chapters with their comment counts, or null */
export async function getBookBySlug(
  slug: string,
): Promise<{ book: BookSummary; chapters: BookChapter[] } | null> {
  const book = bookFromSlug(slug);
  if (!book) return null;
  const rows = await prisma.chapter.findMany({
    where: { book },
    select: { book: true, chapterNumber: true, _count: { select: { comments: true } } },
    orderBy: { chapterNumber: "asc" },
  });
  return {
    book: toSummary(book, rows.length),
    chapters: rows.map((row) => ({
      chapterNumber: row.chapterNumber,
      path: chapterPath(row),
      commentCount: row._count.comments,
    })),
  };
}
