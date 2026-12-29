import { useEffect, useState } from "react";
import { fetchDiscussion } from "../api";
import type { DiscussionPost } from "../types";

const NONE: DiscussionPost[] = [];

/** What The Regulars said about a chapter, or [] while loading and when there's nothing */
export function useDiscussion(chapterId: string | null): DiscussionPost[] {
  // Kept with the chapter it belongs to, so one chapter's posts never show on another
  const [loaded, setLoaded] = useState<{ chapterId: string; threads: DiscussionPost[] } | null>(null);

  useEffect(() => {
    if (!chapterId) return;
    let cancelled = false;
    fetchDiscussion(chapterId)
      .then((threads) => !cancelled && setLoaded({ chapterId, threads }))
      .catch(() => {}); // It's an extra: if it can't load, the page just goes without
    return () => {
      cancelled = true;
    };
  }, [chapterId]);

  return loaded && loaded.chapterId === chapterId ? loaded.threads : NONE;
}
