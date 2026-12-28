/**
 * Write, review and approve what The Regulars, the site's made-up characters, say about each chapter.
 *
 *   npm run discussions -- generate john 3        one chapter (book slug and number)
 *   npm run discussions -- generate --today       today's chapter, if it has none yet
 *   npm run discussions -- generate --next 7      the next 7 days' chapters that have none yet, today first
 *   npm run discussions -- generate --all         every chapter that has none yet
 *   npm run discussions -- show john 3            print a chapter's discussion
 *   npm run discussions -- approve john 3         let the site show it
 *   npm run discussions -- approve --all-drafts   approve every draft
 *   npm run discussions -- unapprove john 3       take it off the site again
 *   npm run discussions -- status                 how many drafts and approved
 *
 * Generating needs Claude API credentials: `ant auth login`, or ANTHROPIC_API_KEY.
 * Naming a chapter that already has a discussion replaces it with a new draft, which
 * takes it off the site until that's approved. The other forms never replace one.
 */
import "dotenv/config";
import type { Chapter } from "@prisma/client";
import { prisma } from "../src/db";
import { findChapterBySlug } from "../src/chapters";
import { getDaysSinceStart, getTodayChapterIndex } from "../src/utils";
import { generateDiscussion, toThreads, type DiscussionPost, type PublicPost } from "../src/discussions";

const label = (chapter: Chapter) => `${chapter.book} ${chapter.chapterNumber}`;

async function chapterFromArgs(args: string[]): Promise<Chapter> {
  const [slug, number] = args;
  const chapter = slug && number ? await findChapterBySlug(slug, number) : null;
  if (!chapter) throw new Error(`No chapter "${args.join(" ")}". Use a book slug and number, e.g. john 3`);
  return chapter;
}

/** The chapters delivered on the next `days` days, starting today, leaving out any that have a discussion */
async function upcomingChapters(days: number): Promise<Chapter[]> {
  const total = await prisma.chapter.count();
  const today = getDaysSinceStart(new Date());
  const sequences = Array.from({ length: days }, (_, i) => getTodayChapterIndex(today + i, total));
  const chapters = await prisma.chapter.findMany({ where: { sequence: { in: sequences }, discussion: null } });
  return sequences.flatMap((sequence) => chapters.find((c) => c.sequence === sequence) ?? []);
}

async function generate(args: string[]) {
  let chapters: Chapter[];
  if (args[0] === "--today") chapters = await upcomingChapters(1);
  else if (args[0] === "--next") chapters = await upcomingChapters(Number(args[1]) || 7);
  else if (args[0] === "--all") {
    chapters = await prisma.chapter.findMany({ where: { discussion: null }, orderBy: { sequence: "asc" } });
  } else chapters = [await chapterFromArgs(args)];

  let failed = 0;
  for (const chapter of chapters) {
    process.stdout.write(`${label(chapter)}... `);
    try {
      const discussion = await generateDiscussion(chapter);
      console.log(`draft, ${(discussion.posts as DiscussionPost[]).length} posts`);
    } catch (error) {
      failed++;
      console.log(`failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`\n${chapters.length - failed} written, ${failed} failed. Review with: npm run discussions -- show <book> <chapter>`);
}

const printThread = (post: PublicPost, depth = 0) => {
  const indent = "    ".repeat(depth);
  console.log(`${indent}${post.name}:`);
  console.log(`${indent}  ${post.text}\n`);
  post.replies.forEach((reply) => printThread(reply, depth + 1));
};

async function show(args: string[]) {
  const chapter = await chapterFromArgs(args);
  const discussion = await prisma.chapterDiscussion.findUnique({ where: { chapterId: chapter.id } });
  if (!discussion) return console.log(`${label(chapter)} has no discussion yet.`);
  console.log(`${label(chapter)} (${discussion.status}, ${discussion.model})\n`);
  toThreads(discussion.posts as DiscussionPost[]).forEach((thread) => printThread(thread));
}

async function setStatus(args: string[], status: "approved" | "draft") {
  const approvedAt = status === "approved" ? new Date() : null;
  if (status === "approved" && args[0] === "--all-drafts") {
    const { count } = await prisma.chapterDiscussion.updateMany({ where: { status: "draft" }, data: { status, approvedAt } });
    return console.log(`Approved ${count} drafts.`);
  }
  const chapter = await chapterFromArgs(args);
  await prisma.chapterDiscussion.update({ where: { chapterId: chapter.id }, data: { status, approvedAt } });
  console.log(`${label(chapter)}: ${status}`);
}

async function status() {
  const [total, counts] = await Promise.all([
    prisma.chapter.count(),
    prisma.chapterDiscussion.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const count = (s: string) => counts.find((row) => row.status === s)?._count._all ?? 0;
  console.log(`${total} chapters: ${count("approved")} approved, ${count("draft")} drafts, ${total - count("approved") - count("draft")} without a discussion`);
  console.log(`DISCUSSIONS_ENABLED is ${process.env.DISCUSSIONS_ENABLED === "true" ? "on" : "off"} here`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "generate") await generate(args);
  else if (command === "show") await show(args);
  else if (command === "approve") await setStatus(args, "approved");
  else if (command === "unapprove") await setStatus(args, "draft");
  else if (command === "status") await status();
  else console.log("Commands: generate, show, approve, unapprove, status. See scripts/discussions.ts.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
