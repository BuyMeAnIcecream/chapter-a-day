import request from 'supertest';
import { app } from '../index';
import { prisma } from './setup';
import { resetNkjvCache, toVerseLines } from '../nkjv';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('toVerseLines', () => {
  it('puts each [n] verse on its own line', () => {
    const text =
      '     [1] The book of the genealogy of Jesus Christ,\n the Son of David. [2] Abraham begot Isaac. \n';
    expect(toVerseLines(text)).toBe(
      '1 The book of the genealogy of Jesus Christ, the Son of David.\n2 Abraham begot Isaac.',
    );
  });

  it('returns nothing when there are no verse markers', () => {
    expect(toVerseLines('just a title')).toBe('');
  });
});

describe('GET /api/today with NKJV', () => {
  const originalFetch = global.fetch;
  // index.ts loads server/.env, which may hold a real key: keep it out of these tests
  const originalEnv = {
    API_BIBLE_KEY: process.env.API_BIBLE_KEY,
    NKJV_BIBLE_ID: process.env.NKJV_BIBLE_ID,
  };
  let fetchMock: jest.Mock;

  afterAll(() => {
    for (const [name, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  beforeEach(async () => {
    delete process.env.API_BIBLE_KEY;
    delete process.env.NKJV_BIBLE_ID;
    resetNkjvCache();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    // With a single chapter in the database, every day is that chapter
    await prisma.chapter.create({
      data: { sequence: 1, book: '1 John', chapterNumber: 4, content: '1 Beloved, believe not every spirit' },
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.API_BIBLE_KEY;
  });

  it('serves the KJV from the database when no key is set', async () => {
    const res = await request(app).get('/api/today?translation=nkjv');

    expect(res.status).toBe(200);
    expect(res.body.chapter).toMatchObject({
      translation: 'KJV',
      content: '1 Beloved, believe not every spirit',
      copyright: null,
      fumsToken: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves the NKJV from API.Bible and caches it', async () => {
    process.env.API_BIBLE_KEY = 'test-key';
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/bibles?')) {
        return jsonResponse({ data: [{ id: 'nkjv-id', abbreviation: 'NKJV' }] });
      }
      return jsonResponse({
        data: { content: '[1] Beloved, do not believe every spirit, ', copyright: ' NKJV © Thomas Nelson ' },
        meta: { fumsToken: 'fums-123' },
      });
    });

    const first = await request(app).get('/api/today?translation=nkjv');
    const second = await request(app).get('/api/today?translation=nkjv');

    expect(first.body.chapter).toMatchObject({
      translation: 'NKJV',
      content: '1 Beloved, do not believe every spirit,',
      copyright: 'NKJV © Thomas Nelson',
      fumsToken: 'fums-123',
    });
    expect(second.body.chapter.content).toBe(first.body.chapter.content);

    const chapterCalls = fetchMock.mock.calls.filter(([url]) => url.includes('/chapters/'));
    expect(chapterCalls).toHaveLength(1);
    expect(chapterCalls[0][0]).toContain('/bibles/nkjv-id/chapters/1JN.4?');
    expect(chapterCalls[0][1].headers['api-key']).toBe('test-key');
  });

  it('keeps serving the KJV to clients that do not ask for the NKJV (iOS)', async () => {
    process.env.API_BIBLE_KEY = 'test-key';

    const res = await request(app).get('/api/today');

    expect(res.body.chapter).toMatchObject({ translation: 'KJV', content: '1 Beloved, believe not every spirit' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the KJV when API.Bible fails', async () => {
    process.env.API_BIBLE_KEY = 'test-key';
    fetchMock.mockResolvedValue(jsonResponse({ error: 'nope' }, 401));
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(app).get('/api/today?translation=nkjv');

    expect(res.status).toBe(200);
    expect(res.body.chapter).toMatchObject({ translation: 'KJV', content: '1 Beloved, believe not every spirit' });
    errorSpy.mockRestore();
  });

  it('does not retry API.Bible on every request after a failure', async () => {
    process.env.API_BIBLE_KEY = 'test-key';
    fetchMock.mockResolvedValue(jsonResponse({ error: 'nope' }, 401));
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await request(app).get('/api/today?translation=nkjv');
    const callsAfterFirst = fetchMock.mock.calls.length;
    const second = await request(app).get('/api/today?translation=nkjv');

    expect(callsAfterFirst).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(callsAfterFirst);
    expect(second.body.chapter.translation).toBe('KJV');
    errorSpy.mockRestore();
  });

  describe('the stored copy', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const storeCopy = (daysOld: number) =>
      prisma.nkjvChapter.create({
        data: {
          id: '1JN.4',
          content: '1 Stored NKJV text',
          copyright: 'NKJV © Thomas Nelson',
          fumsToken: 'stored-token',
          fetchedAt: new Date(Date.now() - daysOld * DAY),
        },
      });

    beforeEach(() => {
      process.env.API_BIBLE_KEY = 'test-key';
      process.env.NKJV_BIBLE_ID = 'nkjv-id';
    });

    it('is served without calling API.Bible while under 28 days old', async () => {
      await storeCopy(27);

      const res = await request(app).get('/api/today?translation=nkjv');

      expect(res.body.chapter).toMatchObject({ translation: 'NKJV', content: '1 Stored NKJV text', fumsToken: 'stored-token' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('is refreshed from API.Bible after 28 days', async () => {
      await storeCopy(29);
      fetchMock.mockResolvedValue(jsonResponse({ data: { content: '[1] Fresh text', copyright: 'c' } }));

      const res = await request(app).get('/api/today?translation=nkjv');

      expect(res.body.chapter.content).toBe('1 Fresh text');
      const row = await prisma.nkjvChapter.findUnique({ where: { id: '1JN.4' } });
      expect(row?.content).toBe('1 Fresh text');
      expect(Date.now() - row!.fetchedAt.getTime()).toBeLessThan(60_000);
    });

    it('is still served when a refresh fails, up to 30 days old', async () => {
      await storeCopy(29);
      fetchMock.mockResolvedValue(jsonResponse({ error: 'down' }, 503));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const res = await request(app).get('/api/today?translation=nkjv');

      expect(res.body.chapter).toMatchObject({ translation: 'NKJV', content: '1 Stored NKJV text' });
      errorSpy.mockRestore();
    });

    it('is never served past 30 days: the KJV is, until API.Bible answers', async () => {
      await storeCopy(31);
      fetchMock.mockResolvedValue(jsonResponse({ error: 'down' }, 503));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const res = await request(app).get('/api/today?translation=nkjv');

      expect(res.body.chapter).toMatchObject({ translation: 'KJV', content: '1 Beloved, believe not every spirit' });
      errorSpy.mockRestore();
    });
  });

  it('fetches a chapter once when many pages ask for it at the same time', async () => {
    process.env.API_BIBLE_KEY = 'test-key';
    process.env.NKJV_BIBLE_ID = 'nkjv-id';
    fetchMock.mockResolvedValue(jsonResponse({ data: { content: '[1] Beloved', copyright: 'c' } }));

    await Promise.all([1, 2, 3].map(() => request(app).get('/api/today?translation=nkjv')));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('serves the NKJV only for ?translation=nkjv', async () => {
    process.env.API_BIBLE_KEY = 'test-key';

    const res = await request(app).get('/api/today?translation=esv');

    expect(res.body.chapter.translation).toBe('KJV');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves the KJV when the website asks for it', async () => {
    process.env.API_BIBLE_KEY = 'test-key';

    const res = await request(app).get('/api/today?translation=kjv');

    expect(res.body.chapter).toMatchObject({ translation: 'KJV', path: '/1-john/4' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the NKJV when API.Bible sends no copyright string', async () => {
    process.env.API_BIBLE_KEY = 'test-key';
    process.env.NKJV_BIBLE_ID = 'nkjv-id';
    fetchMock.mockResolvedValue(jsonResponse({ data: { content: '[1] Beloved, do not believe' } }));

    const res = await request(app).get('/api/today?translation=nkjv');

    expect(res.body.chapter).toMatchObject({ translation: 'NKJV', copyright: '', fumsToken: null });
  });
});
