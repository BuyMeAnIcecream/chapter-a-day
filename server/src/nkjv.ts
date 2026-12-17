/**
 * NKJV chapter text from API.Bible (https://api.bible).
 *
 * It's fetched from API.Bible under their free Starter plan: 5,000 API calls a
 * month, and the NKJV only for non-commercial apps with up to 5,000 monthly users.
 * Their terms also require:
 *   - the API key stays on the server (never in the browser)
 *   - stored text is refreshed at least every 30 days, and deleted on request
 *     (it lives in the NkjvChapter table: empty it to remove it)
 *   - web pages report views with FUMS, using the fumsToken we pass to the client
 *   - the copyright notice and a link to api.bible are shown with the text
 *
 * Every chapter has its own page (/john/3), so search engines read all 260 of
 * them. Each chapter is kept in the database for 28 days, which makes that about
 * 260 API calls a month however much traffic the site gets.
 *
 * Set API_BIBLE_KEY to turn it on. Without it, the app keeps serving the KJV
 * text from the database.
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const API_BASE = "https://rest.api.bible/v1";
const DAY_MS = 24 * 60 * 60 * 1000;
/** Fetch a fresh copy after this long… */
const REFRESH_AFTER_MS = 28 * DAY_MS;
/** …and while API.Bible is down, keep serving the stored copy up to the terms' 30-day limit */
const MAX_AGE_MS = 30 * DAY_MS;
const REQUEST_TIMEOUT_MS = 8000;
/**
 * After a failure (outage, bad key, NKJV not enabled), skip API.Bible for a while
 * and serve the KJV right away. Without this, every page view would retry, wait
 * on the timeout, and burn the Starter plan's 5,000 calls a month.
 */
const RETRY_AFTER_FAILURE_MS = 5 * 60 * 1000;

/** App book names -> API.Bible book ids */
export const BOOK_IDS: Record<string, string> = {
  Matthew: "MAT",
  Mark: "MRK",
  Luke: "LUK",
  John: "JHN",
  Acts: "ACT",
  Romans: "ROM",
  "1 Corinthians": "1CO",
  "2 Corinthians": "2CO",
  Galatians: "GAL",
  Ephesians: "EPH",
  Philippians: "PHP",
  Colossians: "COL",
  "1 Thessalonians": "1TH",
  "2 Thessalonians": "2TH",
  "1 Timothy": "1TI",
  "2 Timothy": "2TI",
  Titus: "TIT",
  Philemon: "PHM",
  Hebrews: "HEB",
  James: "JAS",
  "1 Peter": "1PE",
  "2 Peter": "2PE",
  "1 John": "1JN",
  "2 John": "2JN",
  "3 John": "3JN",
  Jude: "JUD",
  Revelation: "REV",
};

export type NkjvChapter = {
  /** "1 Text\n2 Text…", the same format the database uses */
  content: string;
  copyright: string;
  fumsToken: string | null;
};

export const isNkjvEnabled = (): boolean => Boolean(process.env.API_BIBLE_KEY);

/**
 * API.Bible plain text marks verses as "[1] In the beginning… [2] …".
 * Turn that into one verse per line: "1 In the beginning…".
 */
export function toVerseLines(text: string): string {
  const parts = text.split(/\[(\d+)\]/);
  const lines: string[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const verseText = (parts[i + 1] ?? "").replace(/\s+/g, " ").trim();
    if (verseText) lines.push(`${parts[i]} ${verseText}`);
  }
  return lines.join("\n");
}

async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { "api-key": process.env.API_BIBLE_KEY ?? "" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`API.Bible ${path} returned ${response.status}`);
  }
  return (await response.json()) as T;
}

let bibleIdPromise: Promise<string> | null = null;

/** NKJV_BIBLE_ID if set, otherwise looked up once by abbreviation */
function getBibleId(): Promise<string> {
  if (process.env.NKJV_BIBLE_ID) return Promise.resolve(process.env.NKJV_BIBLE_ID);
  if (!bibleIdPromise) {
    bibleIdPromise = apiGet<{
      data: Array<{ id: string; abbreviation?: string; abbreviationLocal?: string }>;
    }>("/bibles?language=eng&abbreviation=NKJV")
      .then(({ data }) => {
        const nkjv = data.find(
          (b) =>
            b.abbreviation?.toUpperCase() === "NKJV" ||
            b.abbreviationLocal?.toUpperCase() === "NKJV",
        );
        if (!nkjv) {
          throw new Error(
            "NKJV isn't available to this API.Bible key. Add it to your app on api.bible, or set NKJV_BIBLE_ID.",
          );
        }
        return nkjv.id;
      })
      .catch((error) => {
        bibleIdPromise = null; // try again on the next request
        throw error;
      });
  }
  return bibleIdPromise;
}

const inFlight = new Map<string, Promise<NkjvChapter>>();
let failedUntil = 0;

async function fetchChapter(bookId: string, chapterNumber: number): Promise<NkjvChapter> {
  const bibleId = await getBibleId();
  const params = new URLSearchParams({
    "content-type": "text",
    "include-notes": "false",
    "include-titles": "false",
    "include-chapter-numbers": "false",
    "include-verse-numbers": "true",
  });
  const { data, meta } = await apiGet<{
    data: { content: string; copyright: string };
    meta?: { fumsToken?: string };
  }>(`/bibles/${bibleId}/chapters/${bookId}.${chapterNumber}?${params}`);

  const content = toVerseLines(data?.content ?? "");
  if (!content) throw new Error(`API.Bible returned no verses for ${bookId}.${chapterNumber}`);
  // The website shows its own short NKJV notice when this is empty
  return { content, copyright: (data.copyright ?? "").trim(), fumsToken: meta?.fumsToken ?? null };
}

const toChapter = (row: { content: string; copyright: string; fumsToken: string | null }): NkjvChapter => ({
  content: row.content,
  copyright: row.copyright,
  fumsToken: row.fumsToken,
});

/**
 * NKJV text for a chapter: from the database when it's under 28 days old,
 * otherwise from API.Bible (then stored for the next 28 days).
 */
export async function getNkjvChapter(book: string, chapterNumber: number): Promise<NkjvChapter> {
  const bookId = BOOK_IDS[book];
  if (!bookId) throw new Error(`No API.Bible book id for "${book}"`);

  const id = `${bookId}.${chapterNumber}`;
  const stored = await prisma.nkjvChapter.findUnique({ where: { id } });
  const age = stored ? Date.now() - stored.fetchedAt.getTime() : Infinity;
  if (stored && age < REFRESH_AFTER_MS) return toChapter(stored);
  const usableStored = stored && age < MAX_AGE_MS ? toChapter(stored) : null;

  if (Date.now() < failedUntil) {
    if (usableStored) return usableStored;
    throw new Error("API.Bible failed recently; skipping it for a few minutes");
  }

  // Many pages can ask for the same chapter at once: fetch it once
  let pending = inFlight.get(id);
  if (!pending) {
    pending = fetchChapter(bookId, chapterNumber)
      .then(async (chapter) => {
        const fetchedAt = new Date();
        await prisma.nkjvChapter.upsert({
          where: { id },
          create: { id, ...chapter, fetchedAt },
          update: { ...chapter, fetchedAt },
        });
        return chapter;
      })
      .catch((error) => {
        failedUntil = Date.now() + RETRY_AFTER_FAILURE_MS; // don't retry on every request
        throw error;
      })
      .finally(() => inFlight.delete(id));
    inFlight.set(id, pending);
  }

  try {
    return await pending;
  } catch (error) {
    if (usableStored) {
      console.error(`NKJV refresh for ${id} failed, serving the stored copy:`, error);
      return usableStored;
    }
    throw error;
  }
}

/** For tests */
export function resetNkjvCache() {
  inFlight.clear();
  bibleIdPromise = null;
  failedUntil = 0;
}
