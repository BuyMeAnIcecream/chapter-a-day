export type AuthResponse = {
  token: string;
  user: { id: string; username: string };
};

export type TodayResponse = {
  date: string;
  progress: { currentChapterIndex: number; totalChapters: number };
  chapter: {
    id: string;
    book: string;
    chapterNumber: number;
    /** The chapter's own page, e.g. "/1-corinthians/13" */
    path?: string;
    content: string;
    /** "NKJV" (from API.Bible) or "KJV" (from our database) */
    translation?: string;
    /** Copyright notice to show with the text, when there is one */
    copyright?: string | null;
    /** API.Bible fair-use token, reported with fums("trackView", …) */
    fumsToken?: string | null;
  };
};

/** Which translation the reader picked. The server falls back to the KJV when the NKJV can't load. */
export type Translation = "NKJV" | "KJV";

/** A chapter page URL: /1-corinthians/13 is { book: "1-corinthians", chapterNumber: 13 } */
export type ChapterRef = { book: string; chapterNumber: number };

export type ChapterLink = { book: string; chapterNumber: number; path: string };

/** A New Testament book: "John", "Gospel of John", "john", "/john" */
export type BookSummary = {
  book: string;
  title: string;
  slug: string;
  path: string;
  chapterCount: number;
};

export type BookChapter = { chapterNumber: number; path: string; commentCount: number };

export type BookResponse = { book: BookSummary; chapters: BookChapter[] };

export type ChapterResponse = {
  chapter: TodayResponse["chapter"];
  previous: ChapterLink | null;
  next: ChapterLink | null;
};

/** What the dashboard shows: today's chapter (with date and progress) or any chapter's page (with neighbours) */
export type ChapterView = {
  chapter: TodayResponse["chapter"];
  date?: string;
  progress?: TodayResponse["progress"];
  previous?: ChapterLink | null;
  next?: ChapterLink | null;
};

export type Comment = {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    username: string;
  };
  parentId: string | null;
  /** The Regulars post this comment answers, when it answers one */
  quoted?: { name: string; text: string } | null;
  replies: Comment[];
};

export type Notification = {
  id: string;
  commentId: string;
  parentCommentId: string;
  read: boolean;
  createdAt: string;
  comment: {
    id: string;
    content: string;
    user: { username: string };
    chapter: { book: string; chapterNumber: number };
  };
  parentComment: {
    id: string;
    content: string;
  };
};

/** A post by one of The Regulars, the site's made-up characters, with its replies nested */
export type DiscussionPost = {
  id: string;
  /** Which character, e.g. "dale" */
  character: string;
  name: string;
  /** Shown beside the name, e.g. "retired electrician, Baptist deacon" */
  bio: string;
  replyTo: string | null;
  text: string;
  replies: DiscussionPost[];
};
