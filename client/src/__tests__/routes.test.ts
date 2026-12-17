import { describe, it, expect } from 'vitest';
import { BOOKS, parseRoute } from '../utils/routes';

describe('parseRoute', () => {
  it.each([
    ['/', { page: 'home' }],
    ['/copyright', { page: 'copyright' }],
    ['/books', { page: 'books' }],
    ['/Books/', { page: 'books' }],
    ['/john', { page: 'book', book: 'john' }],
    ['/John', { page: 'book', book: 'john' }],
    ['/1-corinthians/', { page: 'book', book: '1-corinthians' }],
    ['/john/3', { page: 'chapter', chapterRef: { book: 'john', chapterNumber: 3 } }],
    ['/1-Corinthians/13/', { page: 'chapter', chapterRef: { book: '1-corinthians', chapterNumber: 13 } }],
    // Not a New Testament book: the home page, as before
    ['/genesis', { page: 'home' }],
    ['/some/other/path', { page: 'home' }],
  ])('%s', (pathname, route) => {
    expect(parseRoute(pathname)).toEqual(route);
  });

  it('knows the 27 New Testament books', () => {
    expect(BOOKS).toHaveLength(27);
    expect(BOOKS[0]).toBe('Matthew');
    expect(BOOKS[26]).toBe('Revelation');
  });
});
