import { useEffect, useRef, useState, useCallback } from "react";
import {
  fetchToday,
  fetchChapter,
  fetchProgress,
  fetchComments,
  fetchVersion,
  type Comment,
} from "../api";
import type { ChapterRef, ChapterView, Translation } from "../types";

/**
 * Today's chapter, or the chapter at `chapterRef` (a chapter page like /john/3),
 * in the reader's translation. Switching translation swaps the text in place.
 */
export function useDashboardData(
  token: string | null,
  chapterRef: ChapterRef | null = null,
  translation: Translation = "NKJV"
) {
  const [today, setToday] = useState<ChapterView | null>(null);
  const [lastDate, setLastDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  /** Set when switching translation failed: the text on screen is still the old one */
  const [translationError, setTranslationError] = useState<string | null>(null);
  /** What was last loaded, so a translation switch doesn't reload everything */
  const loadedKey = useRef<string | null>(null);

  const loadComments = useCallback(
    async (chapterId: string) => {
      setCommentsLoading(true);
      setCommentError(null);
      try {
        const data = await fetchComments(chapterId, token);
        setComments(data.comments);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to load comments";
        setCommentError(message);
      } finally {
        setCommentsLoading(false);
      }
    },
    [token]
  );

  const refBook = chapterRef?.book ?? null;
  const refNumber = chapterRef?.chapterNumber ?? null;

  useEffect(() => {
    let active = true;
    const key = `${token ?? ""}|${refBook ?? "today"}|${refNumber ?? ""}`;
    const onlyTranslationChanged = loadedKey.current === key;
    setTranslationError(null);
    if (!onlyTranslationChanged) {
      setLoading(true);
      setError(null);
    }

    const loadChapter = async (): Promise<ChapterView> =>
      refBook && refNumber
        ? fetchChapter({ book: refBook, chapterNumber: refNumber }, translation)
        : fetchToday(token, translation);

    const load = async () => {
      try {
        if (onlyTranslationChanged) {
          const view = await loadChapter();
          if (active) setToday(view);
          return;
        }

        const [view, versionData] = await Promise.all([
          loadChapter(),
          fetchVersion(),
        ]);
        if (!active) return;
        setToday(view);
        setVersion(versionData.version);
        loadedKey.current = key;

        if (view.chapter.id) {
          loadComments(view.chapter.id);
        }

        if (token) {
          try {
            const progressData = await fetchProgress(token);
            if (!active) return;
            setLastDate(progressData.progress?.lastDeliveredDate ?? null);
          } catch (err) {
            console.error("Failed to fetch user data:", err);
          }
        } else {
          setLastDate(null);
        }
      } catch (err) {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : "Failed to load data";
        console.error("Error loading data:", err);
        if (message.includes("Authorization") && !token) {
          console.log("Auth not required for public viewing");
        } else if (onlyTranslationChanged) {
          // Keep the text already on screen, and say it didn't switch
          setTranslationError(`Couldn't load the ${translation}. Please try again.`);
        } else {
          setError(message);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [token, refBook, refNumber, translation, loadComments]);

  return {
    today,
    version,
    lastDate,
    comments,
    commentsLoading,
    commentError,
    setCommentError,
    loading,
    error,
    loadComments,
    translationError,
  };
}
