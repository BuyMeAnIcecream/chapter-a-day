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
    content: string;
    /** "NKJV" (from API.Bible) or "KJV" (from our database) */
    translation?: string;
    /** Copyright notice to show with the text, when there is one */
    copyright?: string | null;
    /** API.Bible fair-use token, reported with fums("trackView", …) */
    fumsToken?: string | null;
  };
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
