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
      expect(res.text).toMatch(/<ul class="comment-replies"><li class="comment">.*Agreed &amp; amen/);
      expect(res.text).not.toContain('<b>first</b>');
    });

    it('renders a not-found message for a chapter that does not exist', async () => {
      const res = await request(app).get('/__ssr/body/acts/99');
      expect(res.status).toBe(200);
      expect(res.text).toContain('Chapter not found');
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
      expect(locs).toEqual([
        'https://example.test/',
        'https://example.test/romans/16',
        'https://example.test/1-corinthians/1',
        'https://example.test/1-corinthians/2',
      ]);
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
