/**
 * HTML for search engines, which index a page from its HTML without waiting for
 * JavaScript.
 *
 * Every chapter has a page (/john/3). The website's nginx serves the app's
 * index.html for it, with two server-side includes filled in from here:
 *   /__ssr/head/john/3  title, description, canonical URL and link-preview tags
 *   /__ssr/body/john/3  the chapter text and its comments, inside #root
 * Once the app loads, React replaces the body with the same chapter, interactive.
 * The fragments always answer 200: nginx would drop a failed include.
 *
 * /sitemap.xml lists the home page and every chapter page.
 */
import express from "express";
import type { Chapter } from "@prisma/client";
import { prisma } from "../db";
import {
  chapterPath,
  findChapterBySlug,
  getChapterText,
  getNeighbours,
  parseTranslation,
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

const notFoundHead = () =>
  `<title>Chapter not found | ${SITE_NAME}</title>\n<meta name="robots" content="noindex" />`;

const notFoundBody = () =>
  `<div class="app"><div class="panel"><h1>Chapter not found</h1>` +
  `<p><a href="/">Read today's chapter</a></p></div></div>`;

router.get("/__ssr/head/:book/:chapterNumber", async (req, res) => {
  const chapter = await findChapterBySlug(String(req.params.book), String(req.params.chapterNumber));
  if (!chapter) return sendHtml(res, notFoundHead());

  const text = await getChapterText(chapter, "NKJV");
  const title = `${chapter.book} ${chapter.chapterNumber}`;
  const pageTitle = `${title} – Read & Discuss | ${SITE_NAME}`;
  const description = describeChapter(title, text);
  // The NKJV and KJV views (?translation=kjv) are one page to search engines
  const url = `${siteUrl()}${chapterPath(chapter)}`;
  const image = `${siteUrl()}/og-image.png`;

  const tags = [
    `<title>${escapeHtml(pageTitle)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:title" content="${escapeHtml(pageTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(pageTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    `<script type="application/ld+json">${scriptJson({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: pageTitle,
      description,
      url,
      isPartOf: { "@type": "WebSite", name: SITE_NAME, url: `${siteUrl()}/` },
      about: { "@type": "Chapter", name: title },
    })}</script>`,
  ];
  return sendHtml(res, tags.join("\n"));
});

type CommentRow = {
  id: string;
  content: string;
  createdAt: Date;
  parentId: string | null;
  user: { username: string };
};

function renderComments(comments: CommentRow[]): string {
  const replies = new Map<string, CommentRow[]>();
  for (const comment of comments) {
    if (comment.parentId) {
      replies.set(comment.parentId, [...(replies.get(comment.parentId) ?? []), comment]);
    }
  }
  const render = (comment: CommentRow): string => {
    const children = replies.get(comment.id) ?? [];
    return (
      `<li class="comment"><div class="comment-header">` +
      `<span class="comment-author">${escapeHtml(comment.user.username)}</span> ` +
      `<time class="comment-date" datetime="${comment.createdAt.toISOString()}">` +
      `${comment.createdAt.toISOString().slice(0, 10)}</time></div>` +
      `<div class="comment-content">${escapeHtml(comment.content)}</div>` +
      (children.length ? `<ul class="comment-replies">${children.map(render).join("")}</ul>` : "") +
      `</li>`
    );
  };
  const roots = comments.filter((comment) => !comment.parentId);
  if (!roots.length) return `<p class="muted">No comments yet. Be the first to share a thought.</p>`;
  return `<ul class="comments-list">${roots.map(render).join("")}</ul>`;
}

function renderAttribution(text: ChapterText): string {
  if (text.translation !== "NKJV") return "";
  return (
    `<p class="muted attribution">${escapeHtml(text.copyright || NKJV_NOTICE)} ` +
    `Text provided by <a href="https://api.bible">API.Bible</a>. <a href="/copyright">Copyright</a></p>`
  );
}

async function renderChapterBody(chapter: Chapter, text: ChapterText): Promise<string> {
  const [{ previous, next }, comments] = await Promise.all([
    getNeighbours(chapter),
    prisma.comment.findMany({
      where: { chapterId: chapter.id },
      select: { id: true, content: true, createdAt: true, parentId: true, user: { select: { username: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const nav = [
    previous ? `<a href="${previous.path}" rel="prev">← ${escapeHtml(`${previous.book} ${previous.chapterNumber}`)}</a>` : "",
    `<a href="/">Today's chapter</a>`,
    next ? `<a href="${next.path}" rel="next">${escapeHtml(`${next.book} ${next.chapterNumber}`)} →</a>` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    `<div class="app"><div class="panel">` +
    `<div class="header"><div><p class="site-name"><a href="/">${SITE_NAME}</a></p></div></div>` +
    `<article class="card">` +
    `<h1 class="chapter-title">${escapeHtml(`${chapter.book} ${chapter.chapterNumber}`)}</h1>` +
    `<p class="muted">${text.translation}</p>` +
    `<p class="content">${escapeHtml(text.content)}</p>` +
    renderAttribution(text) +
    `</article>` +
    `<nav class="chapter-nav">${nav}</nav>` +
    `<section class="comments-section"><h2>Discussion</h2>${renderComments(comments)}</section>` +
    `</div></div>`
  );
}

router.get("/__ssr/body/:book/:chapterNumber", async (req, res) => {
  const chapter = await findChapterBySlug(String(req.params.book), String(req.params.chapterNumber));
  if (!chapter) return sendHtml(res, notFoundBody());

  const text = await getChapterText(chapter, parseTranslation(req.query.translation));
  return sendHtml(res, await renderChapterBody(chapter, text));
});

const latest = (dates: Array<Date | null>): Date | null =>
  dates.reduce<Date | null>((max, date) => (date && (!max || date > max) ? date : max), null);

router.get("/sitemap.xml", async (_req, res) => {
  const [chapters, lastComments] = await Promise.all([
    prisma.chapter.findMany({
      select: { id: true, book: true, chapterNumber: true },
      orderBy: { sequence: "asc" },
    }),
    prisma.comment.groupBy({ by: ["chapterId"], _max: { createdAt: true } }),
  ]);
  // A chapter page changes when someone comments on it
  const lastModified = new Map(lastComments.map((row) => [row.chapterId, row._max.createdAt]));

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
    ...chapters.map((chapter) => entry(chapterPath(chapter), lastModified.get(chapter.id))),
    `</urlset>`,
    ``,
  ].join("\n");

  res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(xml);
});

export default router;
