/**
 * /books (every New Testament book) and a book's page like /john (its chapters).
 * The server renders the same content into the page first (see server/src/routes/pages.ts).
 */
import { useEffect, useState } from "react";
import { fetchBook, fetchBooks } from "../api";
import { Breadcrumbs, type Crumb } from "../components/Breadcrumbs";
import type { BookResponse, BookSummary } from "../types";

const SITE_NAME = "Chapter a Day";
const BOOKS_HEADING = "Books of the New Testament";

const pluralize = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** "Gospel of John – All 21 Chapters", as in the server's page title */
const bookHeadline = (book: BookSummary) =>
  `${book.title} – ${book.chapterCount === 1 ? "1 Chapter" : `All ${book.chapterCount} Chapters`}`;

const SiteHeader = () => (
  <div className="header">
    <div>
      <p className="site-name">
        <a href="/">{SITE_NAME}</a>
      </p>
    </div>
  </div>
);

/** Loads once; `error` is set when it fails */
function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ key: string; data?: T; error?: string } | null>(null);
  useEffect(() => {
    let active = true;
    load().then(
      (data) => active && setState({ key, data }),
      (err: unknown) =>
        active && setState({ key, error: err instanceof Error ? err.message : "Failed to load" })
    );
    return () => {
      active = false;
    };
    // `key` names what `load` fetches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state : null;
}

const LoadError = ({ heading, message }: { heading: string; message: string }) => (
  <div className="panel">
    <SiteHeader />
    <h1>{heading}</h1>
    <p className="error">{message}</p>
    <p>
      <a href="/">Read today's chapter</a> · <a href="/books">Browse all books</a>
    </p>
  </div>
);

const booksCrumbs: Crumb[] = [
  { name: "Home", path: "/" },
  { name: "Books", path: "/books" },
];

export const BooksIndex = () => {
  const result = useLoad(fetchBooks, "books");

  useEffect(() => {
    document.title = `${BOOKS_HEADING} – Matthew to Revelation | ${SITE_NAME}`;
  }, []);

  if (!result) return <div className="panel">Loading the books...</div>;
  if (result.error || !result.data) {
    return <LoadError heading="Something went wrong" message={result.error ?? "Failed to load"} />;
  }

  return (
    <div className="panel">
      <SiteHeader />
      <Breadcrumbs crumbs={booksCrumbs} />
      <section className="card">
        <h1>{BOOKS_HEADING}</h1>
        <ol className="book-list">
          {result.data.books.map((book) => (
            <li key={book.slug}>
              <a href={book.path}>{book.title}</a>{" "}
              <span className="muted">{pluralize(book.chapterCount, "chapter")}</span>
            </li>
          ))}
        </ol>
      </section>
      <nav className="chapter-nav" aria-label="More">
        <a href="/">Today's chapter</a>
      </nav>
    </div>
  );
};

export const BookPage = ({ slug }: { slug: string }) => {
  const result = useLoad<BookResponse>(() => fetchBook(slug), slug);
  const book = result?.data?.book;

  // Book pages arrive with this title from the server; keep it once React takes over
  const title = book ? `${bookHeadline(book)} | ${SITE_NAME}` : null;
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  if (!result) return <div className="panel">Loading the book...</div>;
  if (result.error || !result.data || !book) {
    const notFound = result.error === "Book not found";
    return (
      <LoadError
        heading={notFound ? "Book not found" : "Something went wrong"}
        message={notFound ? "There's no New Testament book at this address." : result.error ?? "Failed to load"}
      />
    );
  }

  return (
    <div className="panel">
      <SiteHeader />
      <Breadcrumbs
        crumbs={[
          { name: "Home", path: "/" },
          { name: book.book, path: book.path },
        ]}
      />
      <section className="card">
        <h1>{book.title}</h1>
        <p className="muted">{pluralize(book.chapterCount, "chapter")}</p>
        <ol className="chapter-list">
          {result.data.chapters.map((chapter) => (
            <li key={chapter.chapterNumber}>
              <a href={chapter.path}>
                {book.book} {chapter.chapterNumber}
              </a>
              {chapter.commentCount > 0 && (
                <>
                  {" "}
                  <span className="muted">{pluralize(chapter.commentCount, "comment")}</span>
                </>
              )}
            </li>
          ))}
        </ol>
      </section>
      <nav className="chapter-nav" aria-label="More">
        <a href="/">Today's chapter</a>
        <a href="/books">Browse all books</a>
      </nav>
    </div>
  );
};
