import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { BookPage, BooksIndex } from '../pages/Books';
import * as api from '../api';

vi.mock('../api', () => ({
  fetchBooks: vi.fn(),
  fetchBook: vi.fn(),
}));

const john = { book: 'John', title: 'Gospel of John', slug: 'john', path: '/john', chapterCount: 21 };

describe('BooksIndex', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists every book, each linking to its page', async () => {
    (api.fetchBooks as Mock).mockResolvedValue({
      books: [
        { book: 'Matthew', title: 'Gospel of Matthew', slug: 'matthew', path: '/matthew', chapterCount: 28 },
        john,
        { book: 'Philemon', title: 'Philemon', slug: 'philemon', path: '/philemon', chapterCount: 1 },
      ],
    });

    render(<BooksIndex />);

    expect(await screen.findByRole('heading', { name: 'Books of the New Testament' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Gospel of John' })).toHaveAttribute('href', '/john');
    expect(screen.getByText('21 chapters')).toBeInTheDocument();
    expect(screen.getByText('1 chapter')).toBeInTheDocument();
    const breadcrumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(breadcrumbs.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(breadcrumbs.getByText('Books')).toHaveAttribute('aria-current', 'page');
    expect(document.title).toBe('Books of the New Testament – Matthew to Revelation | Chapter a Day');
  });

  it('says so when the books cannot load', async () => {
    (api.fetchBooks as Mock).mockRejectedValue(new Error('Network down'));
    render(<BooksIndex />);
    expect(await screen.findByText('Network down')).toBeInTheDocument();
  });
});

describe('BookPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists the book's chapters with their comment counts", async () => {
    (api.fetchBook as Mock).mockResolvedValue({
      book: john,
      chapters: [
        { chapterNumber: 1, path: '/john/1', commentCount: 0 },
        { chapterNumber: 3, path: '/john/3', commentCount: 2 },
      ],
    });

    render(<BookPage slug="john" />);

    expect(await screen.findByRole('heading', { name: 'Gospel of John' })).toBeInTheDocument();
    expect(api.fetchBook).toHaveBeenCalledWith('john');
    expect(screen.getByRole('link', { name: 'John 1' })).toHaveAttribute('href', '/john/1');
    expect(screen.getByRole('link', { name: 'John 3' })).toHaveAttribute('href', '/john/3');
    expect(screen.getByText('2 comments')).toBeInTheDocument();
    const breadcrumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(breadcrumbs.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(breadcrumbs.getByText('John')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Browse all books' })).toHaveAttribute('href', '/books');
    expect(document.title).toBe('Gospel of John – All 21 Chapters | Chapter a Day');
  });

  it('says the book was not found when the server 404s', async () => {
    (api.fetchBook as Mock).mockRejectedValue(new Error('Book not found'));
    render(<BookPage slug="john" />);
    expect(await screen.findByRole('heading', { name: 'Book not found' })).toBeInTheDocument();
  });
});
