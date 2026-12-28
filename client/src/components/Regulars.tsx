import { useState, type FormEvent, type ReactNode } from "react";
import { createComment } from "../api";
import type { DiscussionPost } from "../types";
import { trackEvent } from "../utils/analytics";
import { CommentContent } from "./CommentContent";

/** A colour per character, so each one is easy to follow down a thread */
const COLOURS: Record<string, string> = {
  dale: "#b45309",
  marisol: "#be123c",
  theo: "#1d4ed8",
  denise: "#7c3aed",
  abby: "#4d7c0f",
  priya: "#db2777",
  jonah: "#0f766e",
  marcus: "#dc2626",
  ruth: "#0e7490",
  wen: "#475569",
};

/** Deeper replies than this continue in line, so long exchanges stay readable on a phone */
const MAX_INDENT = 3;

/** The post being answered and what's typed so far */
export type ReplyDraft = { postId: string; text: string };

type Props = {
  threads: DiscussionPost[];
  chapterId: string;
  chapterContent: string;
  book: string;
  chapterNumber: number;
  token: string | null;
  draft: ReplyDraft | null;
  onDraftChange: (draft: ReplyDraft | null) => void;
  onLoginRequired: () => void;
  /** Called with the new comment's id once a reader's reply is posted */
  onPosted: (commentId: string) => void;
};

/**
 * The Regulars: made-up characters talking about the chapter, and saying so. A
 * reader's reply to one becomes an ordinary comment that quotes the post. The last
 * thread is a question left open for readers. Shows nothing without posts.
 */
export const Regulars = ({
  threads,
  chapterId,
  chapterContent,
  book,
  chapterNumber,
  token,
  draft,
  onDraftChange,
  onLoginRequired,
  onPosted,
}: Props) => {
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!threads.length) return null;

  const openQuestion = threads[threads.length - 1];

  const startReply = (post: DiscussionPost) => {
    setError(null);
    // Anything already typed to another post comes along, so changing your mind loses nothing
    onDraftChange({ postId: post.id, text: draft?.text ?? "" });
  };

  const submit = async (event: FormEvent, post: DiscussionPost, text: string) => {
    event.preventDefault();
    if (!text.trim() || posting) return;
    if (!token) {
      onLoginRequired();
      return;
    }
    setPosting(true);
    setError(null);
    try {
      const comment = await createComment(chapterId, text.trim(), token, undefined, post.id);
      trackEvent("reply_to_regular", {
        chapter: `${book} ${chapterNumber}`,
        character: post.character,
        open_question: post.id === openQuestion.id,
      });
      onDraftChange(null);
      onPosted(comment.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post reply");
    } finally {
      setPosting(false);
    }
  };

  const renderReply = (post: DiscussionPost) => {
    if (draft?.postId !== post.id) {
      return post.id === openQuestion.id ? (
        <button type="button" className="regulars-answer" onClick={() => startReply(post)}>
          Answer {post.name}
        </button>
      ) : (
        <button
          type="button"
          className="text-button comment-action"
          aria-label={`Reply to ${post.name}`}
          onClick={() => startReply(post)}
        >
          Reply
        </button>
      );
    }
    return (
      <form className="comment-reply-form" onSubmit={(event) => submit(event, post, draft.text)}>
        <textarea
          value={draft.text}
          onChange={(event) => onDraftChange({ postId: post.id, text: event.target.value })}
          placeholder={`Reply to ${post.name}...`}
          aria-label={`Reply to ${post.name}`}
          rows={2}
          className="comment-input"
          autoFocus
        />
        {error && <div className="error">{error}</div>}
        <div className="comment-form-actions">
          <button type="submit" disabled={posting || !draft.text.trim()}>
            Post Reply
          </button>
          <button type="button" className="text-button" onClick={() => onDraftChange(null)}>
            Cancel
          </button>
        </div>
      </form>
    );
  };

  const renderPost = (post: DiscussionPost, depth: number): ReactNode[] => {
    const nested = depth < MAX_INDENT;
    const card = (
      <div
        key={post.id}
        className={`regulars-post${post.id === openQuestion.id ? " regulars-open" : ""}`}
      >
        <div className="regulars-name">
          <span
            className="regulars-dot"
            style={{ background: COLOURS[post.character] ?? "#6b7280" }}
            aria-hidden="true"
          />
          {post.name}
          <span className="regulars-bio">{post.bio}</span>
        </div>
        <div className="comment-content">
          <CommentContent
            content={post.text}
            chapterContent={chapterContent}
            book={book}
            chapterNumber={chapterNumber}
          />
        </div>
        {renderReply(post)}
        {nested && post.replies.length > 0 && (
          <div className="regulars-replies">
            {post.replies.flatMap((reply) => renderPost(reply, depth + 1))}
          </div>
        )}
      </div>
    );
    return nested ? [card] : [card, ...post.replies.flatMap((reply) => renderPost(reply, depth))];
  };

  return (
    <section className="regulars" aria-labelledby="regulars-title">
      <h3 id="regulars-title">The Regulars</h3>
      <p className="muted regulars-note">
        Ten characters we made up to get the conversation going. Jump in.
      </p>
      <div className="regulars-threads">{threads.flatMap((thread) => renderPost(thread, 0))}</div>
    </section>
  );
};
