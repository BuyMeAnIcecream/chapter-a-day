import { PrismaClient, type Chapter } from "@prisma/client";
import { BOOK_IDS, getNkjvChapter, isNkjvEnabled } from "./nkjv";

const prisma = new PrismaClient();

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
