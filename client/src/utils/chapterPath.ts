/** A chapter's own page: "1 Corinthians", 13 -> "/1-corinthians/13" (the server builds the same URLs) */
export const chapterPath = (book: string, chapterNumber: number): string =>
  `/${book.toLowerCase().replace(/\s+/g, "-")}/${chapterNumber}`;
