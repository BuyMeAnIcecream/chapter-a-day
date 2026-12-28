import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useDashboardData } from "../hooks/useDashboardData";
import { useDiscussion } from "../hooks/useDiscussion";
import { CommentSection } from "../components/CommentSection";
import { Regulars, type ReplyDraft } from "../components/Regulars";
import { InfoButton } from "../components/InfoButton";
import { NotificationBell } from "../components/NotificationBell";
import { LoginModal } from "../components/LoginModal";
import { Breadcrumbs } from "../components/Breadcrumbs";
import type { ChapterRef, Translation } from "../types";
import { chapterPath } from "../utils/chapterPath";
import { trackChapterLinkClick, trackEvent, type ChapterLinkType } from "../utils/analytics";
import { bookSlug } from "../utils/routes";

const TRANSLATION_KEY = "chapter_a_day_translation";
const TRANSLATIONS: Translation[] = ["NKJV", "KJV"];

/** ?translation=kjv in the URL, else the reader's last choice, else the NKJV */
const initialTranslation = (): Translation => {
  const fromUrl = new URLSearchParams(window.location.search).get("translation");
  const choice = fromUrl ?? localStorage.getItem(TRANSLATION_KEY);
  return choice?.toUpperCase() === "KJV" ? "KJV" : "NKJV";
};

/**
 * Click handlers for a chapter link, reporting which link it was and where it goes.
 * onAuxClick catches a middle click, which opens the link in a new tab.
 */
const trackLink = (linkType: ChapterLinkType) => {
  const report = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.type === "auxclick" && event.button !== 1) return;
    trackChapterLinkClick(linkType, event.currentTarget.getAttribute("href") ?? "");
  };
  return { onClick: report, onAuxClick: report };
};

type Props = {
  token: string | null;
  username: string | null;
  onLogout: () => void;
  onAuthSuccess: (token: string, username: string) => void;
  /** Set on a chapter's own page (/john/3); otherwise today's chapter is shown */
  chapterRef?: ChapterRef | null;
};

export const Dashboard = ({
  token,
  username,
  onLogout,
  onAuthSuccess,
  chapterRef = null,
}: Props) => {
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [translation, setTranslation] = useState<Translation>(initialTranslation);

  const chooseTranslation = (choice: Translation) => {
    // Saved even when it's already showing, e.g. to keep a ?translation=kjv link's choice
    localStorage.setItem(TRANSLATION_KEY, choice);
    if (choice === translation) return;
    setTranslation(choice);
    trackEvent("select_translation", { translation: choice });
  };

  const {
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
  } = useDashboardData(token, chapterRef, translation);

  const regulars = useDiscussion(today?.chapter.id ?? null);
  /** A half-written reply to one of The Regulars. Kept here so it survives logging in, which reloads the chapter. */
  const [regularsDraft, setRegularsDraft] = useState<ReplyDraft | null>(null);
  /** The reader's comment to scroll to once it's in the list */
  const [postedCommentId, setPostedCommentId] = useState<string | null>(null);

  // API.Bible requires every NKJV view to be reported to its fair-use system
  const fumsToken = today?.chapter.fumsToken;
  useEffect(() => {
    if (fumsToken) window.fums?.("trackView", fumsToken);
  }, [fumsToken]);

  // Chapter pages arrive with this title from the server; keep it once React takes over
  const chapterTitle = chapterRef && today
    ? `${today.chapter.book} ${today.chapter.chapterNumber}`
    : null;
  useEffect(() => {
    if (chapterTitle) document.title = `${chapterTitle} – Read & Discuss | Chapter a Day`;
  }, [chapterTitle]);

  const handleLoginPrompt = () => {
    setShowLoginModal(true);
  };

  const highlightComment = (commentId: string): boolean => {
    const commentElement = document.querySelector(
      `[data-comment-id="${CSS.escape(commentId)}"]`
    );
    if (commentElement) {
      commentElement.scrollIntoView({ behavior: "smooth", block: "center" });
      commentElement.classList.add("comment-highlight");
      setTimeout(() => {
        commentElement.classList.remove("comment-highlight");
      }, 2000);
    }
    return Boolean(commentElement);
  };

  /** A notification's comment: here if it's on this page, otherwise on its chapter's page */
  const scrollToComment = (
    commentId: string,
    chapter: { book: string; chapterNumber: number }
  ) => {
    if (highlightComment(commentId)) return;
    window.location.assign(
      `${chapterPath(chapter.book, chapter.chapterNumber)}#comment-${encodeURIComponent(commentId)}`
    );
  };

  // Arriving from a notification on another page: /romans/8#comment-<id>
  const commentFromHash = window.location.hash.startsWith("#comment-")
    ? decodeURIComponent(window.location.hash.slice("#comment-".length))
    : null;
  const hashHandled = useRef(false);
  useEffect(() => {
    if (!commentFromHash || hashHandled.current || commentsLoading || comments.length === 0) return;
    hashHandled.current = true;
    highlightComment(commentFromHash);
  }, [commentFromHash, commentsLoading, comments]);

  useEffect(() => {
    if (postedCommentId) highlightComment(postedCommentId);
  }, [postedCommentId]);

  if (loading) {
    return <div className="panel">Loading your chapter...</div>;
  }

  if (error) {
    return (
      <div className="panel">
        <h2>Something went wrong</h2>
        <p className="error">{error}</p>
        {chapterRef && (
          <p style={{ marginTop: "1rem" }}>
            <a href="/">Read today's chapter</a>
          </p>
        )}
        <p style={{ marginTop: "1rem", fontSize: "0.875rem", color: "#666" }}>
          Please check your connection and try refreshing the page.
        </p>
        {token && (
          <button onClick={onLogout} style={{ marginTop: "1rem" }}>
            Log out
          </button>
        )}
      </div>
    );
  }

  if (!today) {
    return (
      <div className="panel">
        <h2>Loading...</h2>
        <p>Please wait while we load today's chapter.</p>
      </div>
    );
  }

  return (
    <>
      <LoginModal
        isOpen={showLoginModal}
        onClose={() => setShowLoginModal(false)}
        onAuthSuccess={(newToken, newUsername) => {
          onAuthSuccess(newToken, newUsername);
          setShowLoginModal(false);
        }}
      />
      <div className="panel">
        <div className="header">
          <div>
            <h1>{token ? "Welcome back" : "Chapter a Day"}</h1>
            {username && <p className="subtitle">{username}</p>}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
            <InfoButton version={version} showRegulars={regulars.length > 0} />
            {token ? (
              <>
                <NotificationBell
                  token={token}
                  onNavigateToComment={scrollToComment}
                />
                <button onClick={onLogout} className="text-button">
                  Log out
                </button>
              </>
            ) : (
              <button onClick={handleLoginPrompt} className="text-button">
                Log in
              </button>
            )}
          </div>
        </div>

        {chapterRef && (
          <Breadcrumbs
            crumbs={[
              { name: "Home", path: "/" },
              { name: today.chapter.book, path: `/${bookSlug(today.chapter.book)}` },
              {
                name: `${today.chapter.book} ${today.chapter.chapterNumber}`,
                path: chapterPath(today.chapter.book, today.chapter.chapterNumber),
              },
            ]}
          />
        )}

        <div className="card">
          <div className="chapter-heading">
            <h2>
              {/* Today's chapter links to its own page, for sharing */}
              {!chapterRef && today.chapter.path ? (
                <a
                  href={today.chapter.path}
                  className="chapter-link"
                  {...trackLink("chapter_title")}
                >
                  {today.chapter.book} {today.chapter.chapterNumber}
                </a>
              ) : (
                <>
                  {today.chapter.book} {today.chapter.chapterNumber}
                </>
              )}
            </h2>
            <div className="translation-switch" role="group" aria-label="Translation">
              {TRANSLATIONS.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={translation === choice}
                  onClick={() => chooseTranslation(choice)}
                >
                  {choice}
                </button>
              ))}
            </div>
          </div>
          {today.date && <p className="muted">Date: {today.date}</p>}
          {translationError && <p className="error">{translationError}</p>}
          {translation === "NKJV" && today.chapter.translation === "KJV" && (
            <p className="muted">
              The NKJV can't be loaded right now, so this is the KJV.
            </p>
          )}
          <p className="content">{today.chapter.content}</p>
          {today.chapter.translation === "NKJV" && (
            <p className="muted attribution">
              {today.chapter.copyright ||
                "NKJV © 1982 Thomas Nelson. All rights reserved."}{" "}
              Text provided by{" "}
              <a href="https://api.bible" target="_blank" rel="noopener noreferrer">
                API.Bible
              </a>
              . <a href="/copyright">Copyright</a>
            </p>
          )}
        </div>

        {chapterRef && (
          <nav className="chapter-nav" aria-label="Chapters">
            {today.previous && (
              <a
                href={today.previous.path}
                rel="prev"
                {...trackLink("previous")}
              >
                ← {today.previous.book} {today.previous.chapterNumber}
              </a>
            )}
            <a href="/" {...trackLink("today")}>
              Today's chapter
            </a>
            <a href="/books" {...trackLink("books")}>
              Browse all books
            </a>
            {today.next && (
              <a
                href={today.next.path}
                rel="next"
                {...trackLink("next")}
              >
                {today.next.book} {today.next.chapterNumber} →
              </a>
            )}
          </nav>
        )}
        {!chapterRef && (
          <nav className="chapter-nav" aria-label="More">
            <a href="/books" {...trackLink("books")}>
              Browse all books
            </a>
          </nav>
        )}

        {token && today.progress && (
          <div className="progress">
            <div>
              Chapter {today.progress.currentChapterIndex} of{" "}
              {today.progress.totalChapters}
            </div>
            <div className="muted">
              Last delivered:{" "}
              {lastDate
                ? new Date(lastDate).toISOString().slice(0, 10)
                : "Today"}
            </div>
          </div>
        )}

        <Regulars
          threads={regulars}
          chapterId={today.chapter.id}
          chapterContent={today.chapter.content}
          book={today.chapter.book}
          chapterNumber={today.chapter.chapterNumber}
          token={token}
          draft={regularsDraft}
          onDraftChange={setRegularsDraft}
          onLoginRequired={handleLoginPrompt}
          onPosted={async (commentId) => {
            await loadComments(today.chapter.id);
            setPostedCommentId(commentId);
          }}
        />

        <CommentSection
          chapterId={today.chapter.id}
          chapterContent={today.chapter.content}
          book={today.chapter.book}
          chapterNumber={today.chapter.chapterNumber}
          token={token}
          username={username}
          comments={comments}
          commentsLoading={commentsLoading}
          commentError={commentError}
          loadComments={loadComments}
          onLoginRequired={handleLoginPrompt}
          onCommentError={setCommentError}
        />
      </div>
    </>
  );
};
