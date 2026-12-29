/**
 * HTML for search engines, which index a page from its HTML without waiting for
 * JavaScript.
 *
 * Every chapter has a page (/john/3), every book a page listing its chapters
 * (/john), and /books lists the books. The website's nginx serves the app's
 * index.html for them, with two server-side includes filled in from here:
 *   /__ssr/head/john/3  title, description, canonical URL, link-preview tags, JSON-LD
 *   /__ssr/body/john/3  the page's content (for a chapter: its text and comments), inside #root
 * (and likewise /__ssr/head/john and /__ssr/head/books).
 * Once the app loads, React replaces the body with the same content, interactive.
 * The fragments always answer 200: nginx would drop a failed include.
 *
 * /sitemap.xml lists the home page, /books, every book page and every chapter page.
 */
import express from "express";
import type { Chapter } from "@prisma/client";
import { prisma } from "../db";
import {
  bookPath,
  chapterPath,
  findChapterBySlug,
  getBookBySlug,
  getBookSummaries,
  getChapterText,
  getNeighbours,
  parseTranslation,
  type BookChapter,
  type BookSummary,
  type ChapterText,
} from "../chapters";

const router = express.Router();

const SITE_NAME = "Chapter a Day";
const NKJV_NOTICE = "NKJV © 1982 Thomas Nelson. All rights reserved.";

/** Read on each call so tests and server/.env can set it */
const siteUrl = (): string => (process.env.SITE_URL || "https://chapteraday.io").replace(/\/+$/, "");

export const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** JSON for a <script> tag: "<" escaped so text can't close the tag */
const scriptJson = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");

const jsonLd = (value: unknown): string =>
  `<script type="application/ld+json">${scriptJson(value)}</script>`;

// Bing flags descriptions over 160 characters and Google cuts them near there,
// so the whole description, ending included, stays within DESCRIPTION_MAX
const DESCRIPTION_MAX = 155;
const DESCRIPTION_END = " Read and discuss.";

/** Ends a whole excerpt as a sentence, so it doesn't run into DESCRIPTION_END */
const endSentence = (text: string): string =>
  /[.!?…"'”’)]$/.test(text) ? text : `${text.replace(/[,;:]$/, "")}.`;

/**
 * "John 3 (NKJV): There was a man of the Pharisees… Read and discuss.": the
 * opening verses without verse numbers, cut on a word, within DESCRIPTION_MAX
 * characters in all
 */
export function describeChapter(title: string, text: ChapterText): string {
  const opening = text.content
    .split("\n")
    .map((line) => line.replace(/^\d+\s+/, ""))
    .join(" ")
    .trim();
  const prefix = `${title} (${text.translation}): `;
  // One character is kept for the closing "." or "…"
  const room = DESCRIPTION_MAX - prefix.length - DESCRIPTION_END.length - 1;
  if (opening.length <= room) return `${prefix}${endSentence(opening)}${DESCRIPTION_END}`;

  const cut = opening.slice(0, room);
  // Drop the last word only when the cut went through it
  const words = /\s/.test(opening[room]) ? cut : cut.replace(/\s+\S*$/, "");
  return `${prefix}${words.replace(/[\s,;:]+$/, "")}…${DESCRIPTION_END}`;
}

const sendHtml = (res: express.Response, html: string) =>
  res
    .status(200)
    .type("html")
    // Comments change; let nginx and browsers reuse a page for a few minutes at most
    .set("Cache-Control", "public, max-age=300")
    .send(html);

/** The title, description, canonical URL and link-preview tags every page has, then its JSON-LD */
function headTags(page: {
  title: string;
  description: string;
  path: string;
  ogType: "article" | "website";
  structuredData: unknown[];
  noindex?: boolean;
}): string {
  const url = `${siteUrl()}${page.path}`;
  const image = `${siteUrl()}/og-image.png`;
  return [
    `<title>${escapeHtml(page.title)}</title>`,
    ...(page.noindex ? [`<meta name="robots" content="noindex" />`] : []),
    `<meta name="description" content="${escapeHtml(page.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:title" content="${escapeHtml(page.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(page.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:type" content="${page.ogType}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(page.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(page.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    ...page.structuredData.map(jsonLd),
  ].join("\n");
}

const webSite = () => ({ "@type": "WebSite", name: SITE_NAME, url: `${siteUrl()}/` });

const notFoundHead = (kind: "Chapter" | "Book") =>
  `<title>${kind} not found | ${SITE_NAME}</title>\n<meta name="robots" content="noindex" />`;

const notFoundBody = (kind: "Chapter" | "Book") =>
  `<div class="app"><div class="panel"><h1>${kind} not found</h1>` +
  `<p><a href="/">Read today's chapter</a> · <a href="/books">Browse all books</a></p></div></div>`;

const siteHeader = () =>
  `<div class="header"><div><p class="site-name"><a href="/">${SITE_NAME}</a></p></div></div>`;

// Breadcrumbs: Home › John › John 3. The last one is the page itself.

type Crumb = { name: string; path: string };

const homeCrumb: Crumb = { name: "Home", path: "/" };
const bookCrumb = (book: string): Crumb => ({ name: book, path: bookPath(book) });

function renderBreadcrumbs(crumbs: Crumb[]): string {
  const items = crumbs.map((crumb, index) =>
    index === crumbs.length - 1
      ? `<li aria-current="page">${escapeHtml(crumb.name)}</li>`
      : `<li><a href="${escapeHtml(crumb.path)}">${escapeHtml(crumb.name)}</a></li>`,
  );
  return `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${items.join("")}</ol></nav>`;
}

const breadcrumbList = (crumbs: Crumb[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: crumbs.map((crumb, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: crumb.name,
    item: `${siteUrl()}${crumb.path}`,
  })),
});

// Comments

type CommentRow = {
  id: string;
  content: string;
  createdAt: Date;
  parentId: string | null;
  quotedName: string | null;
  quotedText: string | null;
  user: { username: string };
};

type CommentNode = CommentRow & { replies: CommentNode[] };

/** A chapter's comments, oldest first, the order the page shows them in */
const loadComments = (chapterId: string): Promise<CommentRow[]> =>
  prisma.comment.findMany({
    where: { chapterId },
    select: {
      id: true,
      content: true,
      createdAt: true,
      parentId: true,
      quotedName: true,
      quotedText: true,
      user: { select: { username: true } },
    },
    orderBy: { createdAt: "asc" },
  });

/** The top-level comments, each with its replies (and theirs), in page order */
function commentThreads(comments: CommentRow[]): CommentNode[] {
  const nodes = new Map(comments.map((comment) => [comment.id, { ...comment, replies: [] as CommentNode[] }]));
  const roots: CommentNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) parent.replies.push(node);
    else if (!node.parentId) roots.push(node);
  }
  return roots;
}

/** Each comment's own address on the page (the app scrolls to #comment-<id>) */
const commentUrl = (pageUrl: string, comment: CommentRow) =>
  `${pageUrl}#comment-${encodeURIComponent(comment.id)}`;

/**
 * Google's markup for comments on a page that isn't itself a forum post: a
 * Comment per comment, its replies nested in its own `comment`. Only what the
 * page shows: author, date and the whole text (no edit date, likes or profiles).
 * https://developers.google.com/search/docs/appearance/structured-data/discussion-forum
 */
function commentStructuredData(node: CommentNode, pageUrl: string): Record<string, unknown> {
  return {
    "@type": "Comment",
    url: commentUrl(pageUrl, node),
    author: { "@type": "Person", name: node.user.username },
    datePublished: node.createdAt.toISOString(),
    text: node.content,
    interactionStatistic: {
      "@type": "InteractionCounter",
      interactionType: "https://schema.org/ReplyAction",
      userInteractionCount: node.replies.length,
    },
    ...(node.replies.length
      ? { comment: node.replies.map((reply) => commentStructuredData(reply, pageUrl)) }
      : {}),
  };
}

function renderComments(threads: CommentNode[]): string {
  const render = (comment: CommentNode): string =>
    `<li class="comment" id="comment-${escapeHtml(comment.id)}"><div class="comment-header">` +
    `<span class="comment-author">${escapeHtml(comment.user.username)}</span> ` +
    `<time class="comment-date" datetime="${comment.createdAt.toISOString()}">` +
    `${comment.createdAt.toISOString().slice(0, 10)}</time></div>` +
    (comment.quotedName && comment.quotedText
      ? `<blockquote class="comment-quote">Replying to ${escapeHtml(comment.quotedName)}, one of The Regulars: ` +
        `${escapeHtml(comment.quotedText)}</blockquote>`
      : "") +
    `<div class="comment-content">${escapeHtml(comment.content)}</div>` +
    (comment.replies.length
      ? `<ul class="comment-replies">${comment.replies.map(render).join("")}</ul>`
      : "") +
    `</li>`;
  if (!threads.length) return `<p class="muted">No comments yet. Be the first to share a thought.</p>`;
  return `<ul class="comments-list">${threads.map(render).join("")}</ul>`;
}

// Chapter pages: /john/3

const chapterName = (chapter: { book: string; chapterNumber: number }) =>
  `${chapter.book} ${chapter.chapterNumber}`;

const chapterCrumbs = (chapter: Chapter): Crumb[] => [
  homeCrumb,
  bookCrumb(chapter.book),
  { name: chapterName(chapter), path: chapterPath(chapter) },
];

router.get("/__ssr/head/:book/:chapterNumber", async (req, res) => {
  const chapter = await findChapterBySlug(String(req.params.book), String(req.params.chapterNumber));
  if (!chapter) return sendHtml(res, notFoundHead("Chapter"));

  const [text, comments] = await Promise.all([getChapterText(chapter, "NKJV"), loadComments(chapter.id)]);
  const title = chapterName(chapter);
  const pageTitle = `${title} – Read & Discuss | ${SITE_NAME}`;
  const description = describeChapter(title, text);
  // The NKJV and KJV views (?translation=kjv) are one page to search engines
  const path = chapterPath(chapter);
  const url = `${siteUrl()}${path}`;
  const threads = commentThreads(comments);

  return sendHtml(
    res,
    headTags({
      title: pageTitle,
      description,
      path,
      ogType: "article",
      structuredData: [
        {
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: pageTitle,
          description,
          url,
          isPartOf: webSite(),
          about: { "@type": "Chapter", name: title },
          commentCount: comments.length,
          ...(threads.length
            ? { comment: threads.map((thread) => commentStructuredData(thread, url)) }
            : {}),
        },
        breadcrumbList(chapterCrumbs(chapter)),
      ],
    }),
  );
});

function renderAttribution(text: ChapterText): string {
  if (text.translation !== "NKJV") return "";
  return (
    `<p class="muted attribution">${escapeHtml(text.copyright || NKJV_NOTICE)} ` +
    `Text provided by <a href="https://api.bible">API.Bible</a>. <a href="/copyright">Copyright</a></p>`
  );
}

async function renderChapterBody(chapter: Chapter, text: ChapterText): Promise<string> {
  const [{ previous, next }, comments] = await Promise.all([getNeighbours(chapter), loadComments(chapter.id)]);

  const nav = [
    previous ? `<a href="${previous.path}" rel="prev">← ${escapeHtml(chapterName(previous))}</a>` : "",
    `<a href="/">Today's chapter</a>`,
    `<a href="/books">Browse all books</a>`,
    next ? `<a href="${next.path}" rel="next">${escapeHtml(chapterName(next))} →</a>` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    `<div class="app"><div class="panel">` +
    siteHeader() +
    renderBreadcrumbs(chapterCrumbs(chapter)) +
    `<article class="card">` +
    `<h1 class="chapter-title">${escapeHtml(chapterName(chapter))}</h1>` +
    `<p class="muted">${text.translation}</p>` +
    `<p class="content">${escapeHtml(text.content)}</p>` +
    renderAttribution(text) +
    `</article>` +
    `<nav class="chapter-nav" aria-label="Chapters">${nav}</nav>` +
    `<section class="comments-section"><h2>Discussion</h2>${renderComments(commentThreads(comments))}</section>` +
    `</div></div>`
  );
}

router.get("/__ssr/body/:book/:chapterNumber", async (req, res) => {
  const chapter = await findChapterBySlug(String(req.params.book), String(req.params.chapterNumber));
  if (!chapter) return sendHtml(res, notFoundBody("Chapter"));

  const text = await getChapterText(chapter, parseTranslation(req.query.translation));
  return sendHtml(res, await renderChapterBody(chapter, text));
});

// The books index: /books

const booksCrumbs: Crumb[] = [homeCrumb, { name: "Books", path: "/books" }];
const BOOKS_HEADING = "Books of the New Testament";

const pluralize = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

router.get("/__ssr/head/books", async (_req, res) => {
  const books = await getBookSummaries();
  const chapterTotal = books.reduce((sum, book) => sum + book.chapterCount, 0);
  const pageTitle = `${BOOKS_HEADING} – Matthew to Revelation | ${SITE_NAME}`;
  const description =
    `All ${books.length} books of the New Testament, from Matthew to Revelation. ` +
    `Pick a book, read any of the ${chapterTotal} chapters in the NKJV or KJV, and join the discussion.`;

  return sendHtml(
    res,
    headTags({
      title: pageTitle,
      description,
      path: "/books",
      ogType: "website",
      structuredData: [
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: pageTitle,
          description,
          url: `${siteUrl()}/books`,
          isPartOf: webSite(),
        },
        breadcrumbList(booksCrumbs),
      ],
    }),
  );
});

router.get("/__ssr/body/books", async (_req, res) => {
  const books = await getBookSummaries();
  const items = books.map(
    (book) =>
      `<li><a href="${book.path}">${escapeHtml(book.title)}</a> ` +
      `<span class="muted">${pluralize(book.chapterCount, "chapter")}</span></li>`,
  );
  return sendHtml(
    res,
    `<div class="app"><div class="panel">` +
      siteHeader() +
      renderBreadcrumbs(booksCrumbs) +
      `<section class="card"><h1>${BOOKS_HEADING}</h1>` +
      `<ol class="book-list">${items.join("")}</ol></section>` +
      `<nav class="chapter-nav" aria-label="More"><a href="/">Today's chapter</a></nav>` +
      `</div></div>`,
  );
});

// Book pages: /john

/** "Gospel of John – All 21 Chapters" */
const bookHeadline = (book: BookSummary) =>
  `${book.title} – ${book.chapterCount === 1 ? "1 Chapter" : `All ${book.chapterCount} Chapters`}`;

/** "Read the Gospel of John, all 21 chapters, …" ("Read Romans, …" when the title is just the name) */
const describeBook = (book: BookSummary) =>
  `Read ${book.title === book.book ? book.book : `the ${book.title}`}, ` +
  (book.chapterCount === 1
    ? `its one chapter, in the NKJV or KJV, and join the discussion on ${SITE_NAME}.`
    : `all ${book.chapterCount} chapters, in the NKJV or KJV, and join the discussion of each chapter on ${SITE_NAME}.`);

const bookCrumbs = (book: BookSummary): Crumb[] => [homeCrumb, bookCrumb(book.book)];

router.get("/__ssr/head/:book", async (req, res) => {
  const found = await getBookBySlug(String(req.params.book));
  if (!found) return sendHtml(res, notFoundHead("Book"));

  const { book } = found;
  const pageTitle = `${bookHeadline(book)} | ${SITE_NAME}`;
  const description = describeBook(book);
  return sendHtml(
    res,
    headTags({
      title: pageTitle,
      description,
      path: book.path,
      ogType: "website",
      // A book with no chapters on the site yet (a partly seeded database) is an empty page
      noindex: book.chapterCount === 0,
      structuredData: [
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: pageTitle,
          description,
          url: `${siteUrl()}${book.path}`,
          isPartOf: webSite(),
        },
        breadcrumbList(bookCrumbs(book)),
      ],
    }),
  );
});

function renderBookChapter(book: BookSummary, chapter: BookChapter): string {
  const comments = chapter.commentCount
    ? ` <span class="muted">${pluralize(chapter.commentCount, "comment")}</span>`
    : "";
  return `<li><a href="${chapter.path}">${escapeHtml(`${book.book} ${chapter.chapterNumber}`)}</a>${comments}</li>`;
}

router.get("/__ssr/body/:book", async (req, res) => {
  const found = await getBookBySlug(String(req.params.book));
  if (!found) return sendHtml(res, notFoundBody("Book"));

  const { book, chapters } = found;
  return sendHtml(
    res,
    `<div class="app"><div class="panel">` +
      siteHeader() +
      renderBreadcrumbs(bookCrumbs(book)) +
      `<section class="card"><h1>${escapeHtml(book.title)}</h1>` +
      `<p class="muted">${pluralize(book.chapterCount, "chapter")}</p>` +
      `<ol class="chapter-list">${chapters.map((chapter) => renderBookChapter(book, chapter)).join("")}</ol>` +
      `</section>` +
      `<nav class="chapter-nav" aria-label="More">` +
      `<a href="/">Today's chapter</a> · <a href="/books">Browse all books</a></nav>` +
      `</div></div>`,
  );
});

// The sitemap

const latest = (dates: Array<Date | null | undefined>): Date | null =>
  dates.reduce<Date | null>((max, date) => (date && (!max || date > max) ? date : max), null);

router.get("/sitemap.xml", async (_req, res) => {
  const [books, chapters, lastComments] = await Promise.all([
    getBookSummaries(),
    prisma.chapter.findMany({
      select: { id: true, book: true, chapterNumber: true },
      orderBy: { sequence: "asc" },
    }),
    prisma.comment.groupBy({ by: ["chapterId"], _max: { createdAt: true } }),
  ]);
  // A chapter page changes when someone comments on it, and so does its book's
  // page, which shows each chapter's comment count
  const lastModified = new Map(lastComments.map((row) => [row.chapterId, row._max.createdAt]));
  const chaptersOf = (book: string) => chapters.filter((chapter) => chapter.book === book);

  const entry = (path: string, lastmod?: Date | null) =>
    `  <url><loc>${escapeHtml(`${siteUrl()}${path}`)}</loc>` +
    (lastmod ? `<lastmod>${lastmod.toISOString().slice(0, 10)}</lastmod>` : "") +
    `</url>`;

  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    // The home page changes daily, but a lastmod that's always "today" teaches
    // search engines to ignore lastmod: date it by the latest comment instead
    entry("/", latest(lastComments.map((row) => row._max.createdAt))),
    entry("/books"),
    ...books.flatMap((book) => {
      const bookChapters = chaptersOf(book.book);
      if (!bookChapters.length) return [];
      return [
        entry(book.path, latest(bookChapters.map((chapter) => lastModified.get(chapter.id)))),
        ...bookChapters.map((chapter) => entry(chapterPath(chapter), lastModified.get(chapter.id))),
      ];
    }),
    `</urlset>`,
    ``,
  ].join("\n");

  res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(xml);
});

export default router;
