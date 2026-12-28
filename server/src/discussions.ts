import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { Chapter } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./db";

/**
 * The Regulars: ten made-up characters who talk about each chapter. The site says
 * they're made up, above their posts and in the info popup; keep it that way, since
 * readers reply to them. `bio` shows beside the name; `sheet` is for the writer only.
 */
export const CHARACTERS = {
  dale: {
    name: "Dale",
    bio: "retired electrician, Baptist deacon",
    sheet:
      "61, small town in Tennessee. Believes the Bible means what it says. His grown kids stopped going to church and it eats at him; he wonders what he did wrong. Has seen bad church leaders up close and won't defend them. Fond of Theo, calls him son. Types short, dry sentences with capitals and periods. Funny without trying.",
  },
  marisol: {
    name: "Marisol",
    bio: "ICU night nurse, Catholic",
    sheet:
      "38. Prays more than she reads. Has been in the room when a lot of people died and has no patience for tidy answers about suffering. Loves Mary, the saints, and getting to sit down. Types tired: lowercase, few words, sometimes just a reaction. Cuts through Theo's theories.",
  },
  theo: {
    name: "Theo",
    bio: "programmer, Reformed, seminary dropout",
    sheet:
      "27. God's sovereignty and grace alone are the things that hold him up. Still argues like he's in seminary, cares a lot about getting it right, and is slowly learning that isn't the same as being kind. Can admit when someone beat him to it. Lowercase, drops apostrophes, 'tho', 'tbh'. Has a running argument with Wen that both of them enjoy.",
  },
  denise: {
    name: "Denise",
    bio: "runs a church food pantry, Pentecostal",
    sheet:
      "66. Expects God to show up this week, and has stories. Judges any idea by whether it feeds somebody. Looks out for Priya and Jonah. Warm, plain, very hard to argue with. Proper sentences, an occasional 'honey'.",
  },
  abby: {
    name: "Abby",
    bio: "public defender, raised Mennonite",
    sheet:
      "33. Takes 'love your enemies' literally. Spends her days with people everyone else has given up on, so she thinks about prisons, punishment and who gets mercy. Uneasy with God-as-judge talk. Asks questions like a cross-examination. Mostly lowercase, precise.",
  },
  priya: {
    name: "Priya",
    bio: "grad student, Christian for two years",
    sheet:
      "24. Grew up Hindu; her family is hurt that she converted, and she loves them and doesn't think they're villains. Hasn't heard any of these stories before, so she reacts to what they actually say and asks what everyone else is embarrassed to ask. Lowercase, double question marks.",
  },
  jonah: {
    name: "Jonah",
    bio: "line cook, four years sober",
    sheet:
      "45. Believes in God, doesn't trust churches. Grace isn't a theory to him. Talks about his own past in half a sentence and moves on; never gives recovery advice. Lowercase, short, self-deprecating, notices the person in the story everyone else skips.",
  },
  marcus: {
    name: "Marcus",
    bio: "pastor's kid who left",
    sheet:
      "35. Doesn't believe anymore but knows the verses by heart. Angry at hypocrisy and at people who used Scripture to shut him up, not at believers. Misses it more than he admits. Lowercase, sharp, sometimes accidentally tender. Gets on with Dale, to the surprise of both.",
  },
  ruth: {
    name: "Ruth",
    bio: "history teacher, Jewish",
    sheet:
      "52. Reads along with her Christian husband. Hears the Hebrew Bible under every page, catches what the others miss, and notices when a verse has been used against Jews. Wry, unhurried, not there to be converted or to convert. Proper sentences.",
  },
  wen: {
    name: "Wen",
    bio: "ancient history PhD student, agnostic",
    sheet:
      "29. Loves the text, believes none of it, respects people who do. Can't resist a 'well actually' about Greek, manuscripts or Roman life, and gets it right. Says so when something is disputed. Lowercase. Has a running argument with Theo.",
  },
} as const;

export type CharacterId = keyof typeof CHARACTERS;
const CHARACTER_IDS = Object.keys(CHARACTERS) as [CharacterId, ...CharacterId[]];

export type DiscussionPost = { id: string; character: CharacterId; replyTo: string | null; text: string };

/** Longest post we keep, in characters: a tweet */
export const MAX_POST_LENGTH = 280;

export const DISCUSSION_MODEL = process.env.DISCUSSIONS_MODEL || "claude-opus-5-5";

const DiscussionSchema = z.object({
  posts: z.array(
    z.object({
      id: z.string().describe('"p1", "p2", ... in posting order'),
      character: z.enum(CHARACTER_IDS),
      replyTo: z.string().nullable().describe("id of an earlier post this replies to, or null for a new thread"),
      text: z.string(),
    }),
  ),
});

const castList = Object.entries(CHARACTERS)
  .map(([id, character]) => `${id} (${character.name}, ${character.bio}): ${character.sheet}`)
  .join("\n\n");

// Kept byte-for-byte stable so it caches across a run of chapters
const SYSTEM_PROMPT = `You write The Regulars for Chapter a Day, a site where people read one chapter of the New Testament a day and talk about it. The Regulars are ten fictional characters, introduced to readers as made up, who read along and post about the day's chapter. Good threads make readers want to jump in themselves.

The cast:

${castList}

This is a thread from Matthew 7 that has the right feel:

dale: #1 is everybody's favorite verse til they get to #15
marcus, to dale: the guys who ran my dad's church loved 15. never once thought it was about them
dale, to marcus: Fair. I've sat under one of those.
theo, to dale: #1 isn't "never judge" tho. #5 tells you to go get the speck. just do your own eye first
marisol, to theo: ok but who ever finishes step one
jonah, to marisol: not me. 4 yrs sober and still finding lumber

What makes it work: these are people typing on their phones, not traditions stating positions. They react to one detail that got under their skin. Belief shows in what a person notices and can't let go of, so nobody announces their denomination or explains their theology. Lengths are uneven: some posts are four words, a few run to two or three sentences, and none is over 240 characters. People joke, concede, dodge, change the subject and leave things half said. Nobody wraps up, summarizes, or speaks in balanced pairs.

Write 8 to 12 posts from the 4 to 6 characters who would have the strongest reaction to this chapter, and vary who shows up from day to day. They like each other and they do disagree; let at least one disagreement stand. Stay with what this chapter actually says, and get facts about history, Greek and other passages right. Point to verses as #number, like #16, only for this chapter.

End on an open question. The last post starts a new thread (replyTo null) and asks something that character really wants to know, which an ordinary reader could answer from their own life or reading. Nobody answers it.

Characters may mention their own lives, but they never ask readers for prayer, money, contact or sympathy, and never give medical or recovery advice. No quotations from real people outside the Bible. Plain text: no hashtags, emojis, @handles or markdown.`;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

/** Problems with a generated discussion that make it unusable, or [] when it's fine */
export function findProblems(posts: DiscussionPost[]): string[] {
  const problems: string[] = [];
  if (posts.length < 4) problems.push(`only ${posts.length} posts`);
  const seen = new Set<string>();
  for (const post of posts) {
    if (!CHARACTER_IDS.includes(post.character)) problems.push(`${post.id}: unknown character "${post.character}"`);
    if (seen.has(post.id)) problems.push(`${post.id}: duplicate id`);
    if (post.replyTo !== null && !seen.has(post.replyTo)) {
      problems.push(`${post.id}: replies to "${post.replyTo}", which isn't an earlier post`);
    }
    if (!post.text.trim()) problems.push(`${post.id}: empty`);
    if (post.text.length > MAX_POST_LENGTH) problems.push(`${post.id}: ${post.text.length} characters`);
    seen.add(post.id);
  }
  // The site invites readers to answer the last post, so it has to be asking something
  const last = posts[posts.length - 1];
  if (last && (last.replyTo !== null || !last.text.includes("?"))) {
    problems.push(`${last.id}: the last post isn't an open question starting its own thread`);
  }
  return problems;
}

/** What the characters said on the last few chapters, so they remember it and don't repeat themselves */
async function recentPosts(chapter: Chapter): Promise<string> {
  const recent = await prisma.chapterDiscussion.findMany({
    where: { chapter: { sequence: { gte: chapter.sequence - 3, lt: chapter.sequence } } },
    include: { chapter: true },
    orderBy: { chapter: { sequence: "asc" } },
  });
  if (!recent.length) return "";
  const days = recent.map(({ chapter: { book, chapterNumber }, posts }) =>
    [`${book} ${chapterNumber}:`, ...(posts as DiscussionPost[]).map((post) => `${post.character}: ${post.text}`)].join("\n"),
  );
  return `\n\nWhat they posted on the last few chapters. They remember it and may refer back, but don't reuse its jokes, phrases or closing question:\n\n${days.join("\n\n")}`;
}

/**
 * Writes a discussion of a chapter with Claude. Sends the KJV text from our
 * database (public domain), never the NKJV, whose license doesn't allow it.
 */
export async function writeDiscussion(chapter: Chapter): Promise<DiscussionPost[]> {
  const response = await getClient().beta.messages.parse({
    model: DISCUSSION_MODEL,
    max_tokens: 16000,
    // Falls back to another model if this one declines, e.g. on a violent chapter
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "high", format: betaZodOutputFormat(DiscussionSchema) },
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: `${chapter.book} ${chapter.chapterNumber} (KJV), one verse per line:\n\n${chapter.content}${await recentPosts(chapter)}`,
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new Error(`declined (${response.stop_details?.category ?? "no category"})`);
  }
  if (response.stop_reason === "max_tokens") throw new Error("ran out of tokens");
  const posts = response.parsed_output?.posts;
  if (!posts) throw new Error("no discussion in the response");

  const trimmed = posts.map((post) => ({ ...post, text: post.text.trim() }));
  const problems = findProblems(trimmed);
  if (problems.length) throw new Error(`unusable discussion: ${problems.join("; ")}`);
  return trimmed;
}

/**
 * The posts with ids no other discussion has. A page opened before a chapter was
 * rewritten still holds the old ids, and must not quote whatever is now "p4".
 */
export function withUniqueIds(posts: DiscussionPost[]): DiscussionPost[] {
  const prefix = randomUUID().slice(0, 8);
  return posts.map((post) => ({
    ...post,
    id: `${prefix}-${post.id}`,
    replyTo: post.replyTo && `${prefix}-${post.replyTo}`,
  }));
}

/** Writes a chapter's discussion and saves it as a draft, replacing any earlier one */
export async function generateDiscussion(chapter: Chapter) {
  const posts = withUniqueIds(await writeDiscussion(chapter));
  const data = { posts, status: "draft", model: DISCUSSION_MODEL, generatedAt: new Date(), approvedAt: null };
  return prisma.chapterDiscussion.upsert({
    where: { chapterId: chapter.id },
    create: { chapterId: chapter.id, ...data },
    update: data,
  });
}

/** Whether the site shows discussions at all: DISCUSSIONS_ENABLED=true */
export const areDiscussionsEnabled = () => process.env.DISCUSSIONS_ENABLED === "true";

export type PublicPost = DiscussionPost & { name: string; bio: string; replies: PublicPost[] };

/** A chapter's approved posts in posting order, or [] when there are none to show */
async function getPublishedPosts(chapterId: string): Promise<DiscussionPost[]> {
  if (!areDiscussionsEnabled()) return [];
  const discussion = await prisma.chapterDiscussion.findUnique({ where: { chapterId } });
  return discussion?.status === "approved" ? (discussion.posts as DiscussionPost[]) : [];
}

/** A chapter's approved discussion as threads */
export const getPublishedDiscussion = async (chapterId: string): Promise<PublicPost[]> =>
  toThreads(await getPublishedPosts(chapterId));

/** The name and words of a post on the site, to quote in a reader's reply, or null */
export async function getQuote(chapterId: string, postId: string): Promise<{ name: string; text: string } | null> {
  const post = (await getPublishedPosts(chapterId)).find(({ id }) => id === postId);
  return post ? { name: CHARACTERS[post.character].name, text: post.text } : null;
}

/** Flat posts in posting order -> top-level threads with their replies nested */
export function toThreads(posts: DiscussionPost[]): PublicPost[] {
  const byId = new Map<string, PublicPost>();
  const threads: PublicPost[] = [];
  for (const post of posts) {
    const { name, bio } = CHARACTERS[post.character];
    const node: PublicPost = { ...post, name, bio, replies: [] };
    byId.set(post.id, node);
    const parent = post.replyTo ? byId.get(post.replyTo) : undefined;
    if (parent) parent.replies.push(node);
    else threads.push(node);
  }
  return threads;
}
