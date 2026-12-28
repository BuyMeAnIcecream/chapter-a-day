import type {
  AuthResponse,
  BookResponse,
  BookSummary,
  ChapterRef,
  ChapterResponse,
  TodayResponse,
  Comment,
  DiscussionPost,
  Notification,
  Translation,
} from "./types";
export type { AuthResponse, TodayResponse, Comment, Notification } from "./types";

const getApiBase = (): string => {
  // In production, use VITE_API_URL if set at build time
  if (import.meta.env.PROD && import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }
  // In dev, always use current host so it works from any device (e.g. iPhone on same network)
  const host = typeof window !== "undefined" ? window.location.hostname : "localhost";
  const protocol = typeof window !== "undefined" ? window.location.protocol : "http:";
  return `${protocol}//${host}:4000`;
};

const handleResponse = async <T>(response: Response): Promise<T> => {
  let data: unknown = {};
  try {
    const text = await response.text();
    if (text) {
      data = JSON.parse(text);
    }
  } catch {
    // If response isn't JSON, data stays as {}
  }
  
  if (!response.ok) {
    const error = (data as { error?: unknown } | null)?.error;
    const message =
      typeof error === "string"
        ? error
        : response.status === 0 
          ? "Unable to connect to server. Please check if the server is running."
          : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
};

export const registerUser = async (
  username: string,
  password: string
): Promise<AuthResponse> => {
  const response = await fetch(`${getApiBase()}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  return handleResponse<AuthResponse>(response);
};

export const loginUser = async (
  username: string,
  password: string
): Promise<AuthResponse> => {
  const response = await fetch(`${getApiBase()}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  return handleResponse<AuthResponse>(response);
};

export const fetchMe = async (token: string): Promise<{ user: { id: string; username: string; createdAt: string } }> => {
  const response = await fetch(`${getApiBase()}/api/me`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse<{ user: { id: string; username: string; createdAt: string } }>(response);
};

export const fetchToday = async (
  token?: string | null,
  translation: Translation = "NKJV"
) => {
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  // The site shows the NKJV notice API.Bible requires, so it can ask for the NKJV
  const response = await fetch(
    `${getApiBase()}/api/today?translation=${translation.toLowerCase()}`,
    { headers }
  );
  return handleResponse<TodayResponse>(response);
};

/** The 27 New Testament books in order, for /books */
export const fetchBooks = async () => {
  const response = await fetch(`${getApiBase()}/api/books`);
  return handleResponse<{ books: BookSummary[] }>(response);
};

/** A book and its chapters, by its page URL's slug ("1-corinthians") */
export const fetchBook = async (slug: string) => {
  const response = await fetch(`${getApiBase()}/api/books/${encodeURIComponent(slug)}`);
  return handleResponse<BookResponse>(response);
};

/** Any chapter, by its page URL. Doesn't change reading progress. */
export const fetchChapter = async (
  ref: ChapterRef,
  translation: Translation = "NKJV"
) => {
  const response = await fetch(
    `${getApiBase()}/api/books/${encodeURIComponent(ref.book)}/chapters/${ref.chapterNumber}?translation=${translation.toLowerCase()}`
  );
  return handleResponse<ChapterResponse>(response);
};

export const fetchProgress = async (token: string) => {
  const response = await fetch(`${getApiBase()}/api/progress`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse<{
    progress: { currentChapterIndex: number; lastDeliveredDate: string | null };
    totalChapters: number;
  }>(response);
};

export const createComment = async (
  chapterId: string,
  content: string,
  token: string,
  parentId?: string,
  /** The Regulars post this answers, to quote it above the comment */
  quotedPostId?: string
): Promise<Comment> => {
  const response = await fetch(`${getApiBase()}/api/chapters/${chapterId}/comments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ content, parentId, quotedPostId })
  });
  return handleResponse<Comment>(response);
};

export const fetchComments = async (
  chapterId: string,
  token?: string | null
): Promise<{ comments: Comment[] }> => {
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${getApiBase()}/api/chapters/${chapterId}/comments`, {
    headers
  });
  return handleResponse<{ comments: Comment[] }>(response);
};

/** What The Regulars said about a chapter: no threads when there's nothing (or they're turned off) */
export const fetchDiscussion = async (chapterId: string): Promise<DiscussionPost[]> => {
  const response = await fetch(`${getApiBase()}/api/chapters/${chapterId}/discussion`);
  return (await handleResponse<{ threads: DiscussionPost[] }>(response)).threads;
};

export const deleteComment = async (
  commentId: string,
  token: string
): Promise<{ success: boolean }> => {
  const response = await fetch(`${getApiBase()}/api/comments/${commentId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse<{ success: boolean }>(response);
};

export const fetchVersion = async (): Promise<{ version: string }> => {
  const response = await fetch(`${getApiBase()}/api/version`);
  return handleResponse<{ version: string }>(response);
};

export const fetchNotifications = async (
  token: string
): Promise<{ notifications: Notification[]; unreadCount: number }> => {
  const response = await fetch(`${getApiBase()}/api/notifications`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse<{ notifications: Notification[]; unreadCount: number }>(response);
};

export const markNotificationRead = async (
  notificationId: string,
  token: string
): Promise<{ success: boolean }> => {
  const response = await fetch(`${getApiBase()}/api/notifications/${notificationId}/read`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse<{ success: boolean }>(response);
};

export const markAllNotificationsRead = async (
  token: string
): Promise<{ success: boolean }> => {
  const response = await fetch(`${getApiBase()}/api/notifications/read-all`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` }
  });
  return handleResponse<{ success: boolean }>(response);
};
