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
    // The delivery start date is in the past, so today is clamped to the last chapter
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

  it('keeps the NKJV when API.Bible sends no copyright string', async () => {
    process.env.API_BIBLE_KEY = 'test-key';
    process.env.NKJV_BIBLE_ID = 'nkjv-id';
    fetchMock.mockResolvedValue(jsonResponse({ data: { content: '[1] Beloved, do not believe' } }));

    const res = await request(app).get('/api/today?translation=nkjv');

    expect(res.body.chapter).toMatchObject({ translation: 'NKJV', copyright: '', fumsToken: null });
  });
});
