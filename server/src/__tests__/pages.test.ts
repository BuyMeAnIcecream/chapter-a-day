import request from 'supertest';
import { app } from '../index';
import { prisma } from './setup';
import { resetNkjvCache } from '../nkjv';
import { describeChapter } from '../routes/pages';

describe('chapter pages', () => {
  const originalEnv = {
    API_BIBLE_KEY: process.env.API_BIBLE_KEY,
    NKJV_BIBLE_ID: process.env.NKJV_BIBLE_ID,
    SITE_URL: process.env.SITE_URL,
  };

  afterAll(() => {
    for (const [name, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  beforeEach(async () => {
    // KJV only: these tests don't call API.Bible
    delete process.env.API_BIBLE_KEY;
    delete process.env.SITE_URL;
    resetNkjvCache();
    await prisma.chapter.createMany({
      data: [
        { sequence: 1, book: 'Romans', chapterNumber: 16, content: '1 I commend unto you Phebe' },
        { sequence: 2, book: '1 Corinthians', chapterNumber: 1, content: '1 Paul, called <to be> an apostle\n2 Unto the church' },
        { sequence: 3, book: '1 Corinthians', chapterNumber: 2, content: '1 And I, brethren' },
      ],
    });
  });

  const addComment = async (chapterNumber: number, content: string, parentId?: string) => {
    const chapter = await prisma.chapter.findFirstOrThrow({ where: { book: '1 Corinthians', chapterNumber } });
    const user =
      (await prisma.user.findUnique({ where: { username: 'reader' } })) ??
      (await prisma.user.create({ data: { username: 'reader', passwordHash: 'x' } }));
    return prisma.comment.create({ data: { content, chapterId: chapter.id, userId: user.id, parentId } });
  };

  /** Every JSON-LD block in a head fragment, parsed */
  const structuredData = (html: string): any[] =>
    [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const ofType = (html: string, type: string) => structuredData(html).find((block) => block['@type'] === type);

  describe('GET /api/books', () => {
    it('lists the 27 books in order with how many chapters each has', async () => {
      const res = await request(app).get('/api/books');

      expect(res.status).toBe(200);
      expect(res.body.books).toHaveLength(27);
      expect(res.body.books[0]).toEqual({
        book: 'Matthew', title: 'Gospel of Matthew', slug: 'matthew', path: '/matthew', chapterCount: 0,
      });
      expect(res.body.books[26].book).toBe('Revelation');
      expect(res.body.books.find((b: any) => b.book === '1 Corinthians')).toMatchObject({
        title: '1 Corinthians', path: '/1-corinthians', chapterCount: 2,
      });
    });
  });

  describe('GET /api/books/:book', () => {
    it("returns the book's chapters with their comment counts", async () => {
      const comment = await addComment(2, 'A thought');
      await addComment(2, 'A reply', comment.id);

      const res = await request(app).get('/api/books/1-Corinthians');

      expect(res.status).toBe(200);
      expect(res.body.book).toMatchObject({ book: '1 Corinthians', chapterCount: 2 });
      expect(res.body.chapters).toEqual([
        { chapterNumber: 1, path: '/1-corinthians/1', commentCount: 0 },
        { chapterNumber: 2, path: '/1-corinthians/2', commentCount: 2 },
      ]);
    });

    it.each(['/api/books/genesis', '/api/books/books'])('404s for %s', async (url) => {
      const res = await request(app).get(url);
      expect(res.status).toBe(404);
    });
  });

  describe('GET /api/books/:book/chapters/:n', () => {
    it('returns the chapter with links to its neighbours', async () => {
      const res = await request(app).get('/api/books/1-corinthians/chapters/1?translation=kjv');

      expect(res.status).toBe(200);
      expect(res.body.chapter).toMatchObject({
        book: '1 Corinthians',
        chapterNumber: 1,
        path: '/1-corinthians/1',
        translation: 'KJV',
      });
      expect(res.body.previous).toEqual({ book: 'Romans', chapterNumber: 16, path: '/romans/16' });
      expect(res.body.next).toEqual({ book: '1 Corinthians', chapterNumber: 2, path: '/1-corinthians/2' });
    });

    it('has no previous chapter before the first', async () => {
      const res = await request(app).get('/api/books/romans/chapters/16');
      expect(res.body.previous).toBeNull();
    });

    it.each(['/api/books/genesis/chapters/1', '/api/books/romans/chapters/99', '/api/books/romans/chapters/abc'])(
      '404s for %s',
      async (url) => {
        const res = await request(app).get(url);
        expect(res.status).toBe(404);
      },
    );

    it('does not shadow the comments route', async () => {
      const chapter = await prisma.chapter.findFirstOrThrow({ where: { sequence: 1 } });
      const res = await request(app).get(`/api/chapters/${chapter.id}/comments`);
      expect(res.status).toBe(200);
      expect(res.body.comments).toEqual([]);
    });
  });

  describe('GET /__ssr/head', () => {
    it('gives the page its own title, description and canonical URL', async () => {
      process.env.SITE_URL = 'https://example.test/';
      const res = await request(app).get('/__ssr/head/1-corinthians/1');

      expect(res.status).toBe(200);
      expect(res.text).toContain('<title>1 Corinthians 1 – Read &amp; Discuss | Chapter a Day</title>');
      expect(res.text).toContain('<link rel="canonical" href="https://example.test/1-corinthians/1" />');
      expect(res.text).toContain('content="1 Corinthians 1 (KJV): Paul, called &lt;to be&gt; an apostle Unto the church');
      expect(res.text).toContain('<meta property="og:type" content="article" />');
      // JSON-LD can't close its own <script> tag
      expect(res.text).not.toMatch(/"[^"]*<to be>/);
    });

    it('answers 200 with noindex for a chapter that does not exist', async () => {
      const res = await request(app).get('/__ssr/head/1-corinthians/40');
      expect(res.status).toBe(200);
      expect(res.text).toContain('<meta name="robots" content="noindex" />');
    });

    it('marks up the comments and their replies, nested as on the page', async () => {
      process.env.SITE_URL = 'https://example.test';
      const first = await addComment(1, 'Grace </script><script>alert(1)</script>');
      const reply = await addComment(1, 'Agreed & amen', first.id);
      const replyToReply = await addComment(1, 'Me too', reply.id);
      const second = await addComment(1, 'Second thought');

      const res = await request(app).get('/__ssr/head/1-corinthians/1');
      const page = ofType(res.text, 'WebPage');

      expect(page.commentCount).toBe(4);
      expect(page.comment).toHaveLength(2);
      expect(page.comment[0]).toEqual({
        '@type': 'Comment',
        url: `https://example.test/1-corinthians/1#comment-${first.id}`,
        author: { '@type': 'Person', name: 'reader' },
        datePublished: first.createdAt.toISOString(),
        text: 'Grace </script><script>alert(1)</script>',
        interactionStatistic: {
          '@type': 'InteractionCounter',
          interactionType: 'https://schema.org/ReplyAction',
          userInteractionCount: 1,
        },
        comment: [expect.objectContaining({ text: 'Agreed & amen', url: expect.stringContaining(reply.id) })],
      });
      const nested = page.comment[0].comment[0];
      expect(nested.interactionStatistic.userInteractionCount).toBe(1);
      expect(nested.comment).toEqual([expect.objectContaining({ text: 'Me too', url: expect.stringContaining(replyToReply.id) })]);
      expect(nested.comment[0].comment).toBeUndefined();
      expect(page.comment[1]).toMatchObject({ text: 'Second thought', url: expect.stringContaining(second.id) });
      expect(page.comment[1].comment).toBeUndefined();
      expect(page.comment[1].interactionStatistic.userInteractionCount).toBe(0);
    });

    it("escapes comment text so it can't close the JSON-LD script tag", async () => {
      await addComment(1, 'Grace </script><script>alert(1)</script>');

      const res = await request(app).get('/__ssr/head/1-corinthians/1');

      expect(res.text).not.toContain('</script><script>alert(1)');
      expect(res.text).toContain('\\u003c/script>\\u003cscript>alert(1)\\u003c/script>');
      // One script tag per block, each closed once
      expect(res.text.match(/<script/g)).toHaveLength(2);
      expect(res.text.match(/<\/script>/g)).toHaveLength(2);
    });

    it('leaves a chapter without comments valid, with no comment property', async () => {
      const res = await request(app).get('/__ssr/head/1-corinthians/2');
      const page = ofType(res.text, 'WebPage');

      expect(page['@context']).toBe('https://schema.org');
      expect(page.commentCount).toBe(0);
      expect(page).not.toHaveProperty('comment');
    });

    it('adds the breadcrumb trail Home › book › chapter', async () => {
      process.env.SITE_URL = 'https://example.test';
      const res = await request(app).get('/__ssr/head/1-corinthians/2');

      expect(ofType(res.text, 'BreadcrumbList')).toEqual({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://example.test/' },
          { '@type': 'ListItem', position: 2, name: '1 Corinthians', item: 'https://example.test/1-corinthians' },
          { '@type': 'ListItem', position: 3, name: '1 Corinthians 2', item: 'https://example.test/1-corinthians/2' },
        ],
      });
    });
  });

  describe('GET /__ssr/head for books', () => {
    it('gives /books its own title, canonical URL and breadcrumbs', async () => {
      process.env.SITE_URL = 'https://example.test';
      const res = await request(app).get('/__ssr/head/books');

      expect(res.status).toBe(200);
      expect(res.text).toContain('<title>Books of the New Testament – Matthew to Revelation | Chapter a Day</title>');
      expect(res.text).toContain('<link rel="canonical" href="https://example.test/books" />');
      expect(res.text).toContain('All 27 books of the New Testament');
      expect(ofType(res.text, 'CollectionPage')).toMatchObject({ url: 'https://example.test/books' });
      expect(ofType(res.text, 'BreadcrumbList').itemListElement.map((i: any) => i.name)).toEqual(['Home', 'Books']);
    });

    it("gives a book's page its own title, description and canonical URL, whatever the case", async () => {
      process.env.SITE_URL = 'https://example.test';
      const res = await request(app).get('/__ssr/head/1-Corinthians');

      expect(res.text).toContain('<title>1 Corinthians – All 2 Chapters | Chapter a Day</title>');
      expect(res.text).toContain('content="Read 1 Corinthians, all 2 chapters, in the NKJV or KJV');
      expect(res.text).toContain('<link rel="canonical" href="https://example.test/1-corinthians" />');
      expect(res.text).not.toContain('noindex');
      expect(ofType(res.text, 'BreadcrumbList').itemListElement).toEqual([
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://example.test/' },
        { '@type': 'ListItem', position: 2, name: '1 Corinthians', item: 'https://example.test/1-corinthians' },
      ]);
    });

    it('uses the long name of a gospel', async () => {
      await prisma.chapter.create({ data: { sequence: 4, book: 'John', chapterNumber: 1, content: '1 In the beginning' } });
      const res = await request(app).get('/__ssr/head/john');

      expect(res.text).toContain('<title>Gospel of John – 1 Chapter | Chapter a Day</title>');
      expect(res.text).toContain(
        'content="Read the Gospel of John, its one chapter, in the NKJV or KJV, and join the discussion on Chapter a Day." />',
      );
    });

    it('keeps a book with no chapters here out of search results', async () => {
      const res = await request(app).get('/__ssr/head/matthew');
      expect(res.text).toContain('<meta name="robots" content="noindex" />');
    });

    it('answers 200 with noindex for a book that does not exist', async () => {
      const res = await request(app).get('/__ssr/head/genesis');
      expect(res.status).toBe(200);
      expect(res.text).toContain('<title>Book not found | Chapter a Day</title>');
      expect(res.text).toContain('<meta name="robots" content="noindex" />');
    });
  });

  describe('GET /__ssr/body', () => {
    it('renders the text, the neighbours and the comments, escaped', async () => {
      const comment = await addComment(1, 'Grace <b>first</b>');
      await addComment(1, 'Agreed & amen', comment.id);

      const res = await request(app).get('/__ssr/body/1-corinthians/1');

      expect(res.status).toBe(200);
      expect(res.text).toContain('<h1 class="chapter-title">1 Corinthians 1</h1>');
      expect(res.text).toContain('Paul, called &lt;to be&gt; an apostle');
      expect(res.text).toContain('<a href="/romans/16" rel="prev">');
      expect(res.text).toContain('<a href="/1-corinthians/2" rel="next">');
      expect(res.text).toContain('Grace &lt;b&gt;first&lt;/b&gt;');
      expect(res.text).toMatch(/<ul class="comment-replies"><li class="comment"[^>]*>.*Agreed &amp; amen/);
      expect(res.text).not.toContain('<b>first</b>');
      // Each comment has the address its markup gives it
      expect(res.text).toContain(`<li class="comment" id="comment-${comment.id}">`);
    });

    it('shows the breadcrumbs and links to every book', async () => {
      const res = await request(app).get('/__ssr/body/1-corinthians/2');

      expect(res.text).toContain(
        '<nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li>' +
          '<li><a href="/1-corinthians">1 Corinthians</a></li><li aria-current="page">1 Corinthians 2</li></ol></nav>',
      );
      expect(res.text).toContain('<a href="/books">Browse all books</a>');
    });

    it('renders a not-found message for a chapter that does not exist', async () => {
      const res = await request(app).get('/__ssr/body/acts/99');
      expect(res.status).toBe(200);
      expect(res.text).toContain('Chapter not found');
    });
  });

  describe('GET /__ssr/body for books', () => {
    it('lists every book in order, each linking to its page', async () => {
      const res = await request(app).get('/__ssr/body/books');

      expect(res.status).toBe(200);
      const list = res.text.match(/<ol class="book-list">(.*?)<\/ol>/)![1];
      const links = [...list.matchAll(/<li><a href="([^"]+)">/g)].map((m) => m[1]);
      expect(links).toHaveLength(27);
      expect(links.slice(0, 4)).toEqual(['/matthew', '/mark', '/luke', '/john']);
      expect(links[26]).toBe('/revelation');
      expect(res.text).toContain('<a href="/1-corinthians">1 Corinthians</a> <span class="muted">2 chapters</span>');
      expect(res.text).toContain('<li aria-current="page">Books</li>');
    });

    it("lists a book's chapters with their comment counts", async () => {
      await addComment(2, 'A thought');

      const res = await request(app).get('/__ssr/body/1-corinthians');

      expect(res.text).toContain('<h1>1 Corinthians</h1>');
      expect(res.text).toContain('<li><a href="/1-corinthians/1">1 Corinthians 1</a></li>');
      expect(res.text).toContain('<li><a href="/1-corinthians/2">1 Corinthians 2</a> <span class="muted">1 comment</span></li>');
      expect(res.text).toContain('<li><a href="/">Home</a></li><li aria-current="page">1 Corinthians</li>');
      expect(res.text).toContain('<a href="/books">Browse all books</a>');
    });

    it('renders a not-found message for a book that does not exist', async () => {
      const res = await request(app).get('/__ssr/body/genesis');
      expect(res.status).toBe(200);
      expect(res.text).toContain('Book not found');
    });
  });

  describe('GET /sitemap.xml', () => {
    it('leaves the home page undated when nobody has commented', async () => {
      process.env.SITE_URL = 'https://example.test';
      const res = await request(app).get('/sitemap.xml');
      expect(res.text).toContain('<url><loc>https://example.test/</loc></url>');
    });

    it('lists the home page and every chapter in reading order', async () => {
      process.env.SITE_URL = 'https://example.test';
      await addComment(2, 'A thought');

      const res = await request(app).get('/sitemap.xml');

      expect(res.status).toBe(200);
      expect(res.type).toBe('application/xml');
      const locs = [...res.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      // Home, the books index, then each book's page followed by its chapters,
      // leaving out the books that have no chapters here
      expect(locs).toEqual([
        'https://example.test/',
        'https://example.test/books',
        'https://example.test/romans',
        'https://example.test/romans/16',
        'https://example.test/1-corinthians',
        'https://example.test/1-corinthians/1',
        'https://example.test/1-corinthians/2',
      ]);
      // A book's page is dated by the latest comment on its chapters
      expect(res.text).toMatch(/1-corinthians<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
      expect(res.text).toMatch(/example\.test\/romans<\/loc><\/url>/);
      expect(res.text).toMatch(/example\.test\/books<\/loc><\/url>/);
      // Dated by its latest comment
      expect(res.text).toMatch(/1-corinthians\/2<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
      // The home page too, by the latest comment anywhere (not "now" on every request)
      expect(res.text).toMatch(/example\.test\/<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
      expect(res.text).toMatch(/1-corinthians\/1<\/loc><\/url>/);
    });
  });
});

describe('describeChapter', () => {
  const longText = (verse: string) =>
    Array.from({ length: 30 }, (_, i) => `${i + 1} ${verse}`).join('\n');

  it('cuts the excerpt on a word and ends with the call to read', () => {
    const description = describeChapter('John 1', {
      content: longText('And the word was with God'),
      translation: 'NKJV',
      copyright: null,
      fumsToken: null,
    });

    expect(description.startsWith('John 1 (NKJV): And the word was with God And')).toBe(true);
    expect(description).toMatch(/(God|with|And|word|was|the)… Read and discuss\.$/);
    expect(description).not.toMatch(/\d+ And/);
  });

  it('stays within 155 characters for the longest titles and unbroken text', () => {
    for (const verse of ['And the word was with God', 'x'.repeat(400)]) {
      const description = describeChapter('1 Thessalonians 5', {
        content: longText(verse),
        translation: 'NKJV',
        copyright: null,
        fumsToken: null,
      });
      expect(description.length).toBeLessThanOrEqual(155);
    }
  });

  it('keeps a short chapter whole', () => {
    const description = describeChapter('Jude 1', {
      content: '1 Jude, a bondservant of Jesus Christ',
      translation: 'KJV',
      copyright: null,
      fumsToken: null,
    });
    expect(description).toBe('Jude 1 (KJV): Jude, a bondservant of Jesus Christ. Read and discuss.');
  });

  // 'John 1 (NKJV): ' leaves 121 characters for the excerpt
  const describe121 = (content: string) =>
    describeChapter('John 1', { content, translation: 'NKJV', copyright: null, fumsToken: null });

  it('keeps a whole last word when the cut falls right after it', () => {
    const opening = `${'a'.repeat(115)} night`;
    expect(opening).toHaveLength(121);
    expect(describe121(`1 ${opening} and more words`)).toBe(`John 1 (NKJV): ${opening}… Read and discuss.`);
  });

  it('puts no ellipsis straight after a comma or colon', () => {
    const description = describe121(`1 ${'a'.repeat(110)} Jews: thereupon more`);
    expect(description).toBe(`John 1 (NKJV): ${'a'.repeat(110)} Jews… Read and discuss.`);
  });
});
