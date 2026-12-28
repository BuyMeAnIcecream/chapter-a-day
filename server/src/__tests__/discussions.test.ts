import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../index';
import { prisma } from './setup';
import { JWT_SECRET_OR_DEV } from '../middleware/auth';
import { findProblems, toThreads, withUniqueIds, type DiscussionPost } from '../discussions';

const posts: DiscussionPost[] = [
  { id: 'p1', character: 'jonah', replyTo: null, text: 'he comes at night so nobody sees him (#2)' },
  { id: 'p2', character: 'dale', replyTo: 'p1', text: "Didn't send him home either." },
  { id: 'p3', character: 'wen', replyTo: 'p2', text: 'fun fact about #3' },
  { id: 'p4', character: 'priya', replyTo: null, text: 'how do you all read #18??' },
];

describe('chapter discussions', () => {
  const originalFlag = process.env.DISCUSSIONS_ENABLED;
  let chapterId: string;

  beforeEach(async () => {
    process.env.DISCUSSIONS_ENABLED = 'true';
    const chapter = await prisma.chapter.create({
      data: { sequence: 1, book: 'John', chapterNumber: 3, content: '1 There was a man of the Pharisees' },
    });
    chapterId = chapter.id;
  });

  afterAll(() => {
    if (originalFlag === undefined) delete process.env.DISCUSSIONS_ENABLED;
    else process.env.DISCUSSIONS_ENABLED = originalFlag;
  });

  const save = (status: string) =>
    prisma.chapterDiscussion.create({ data: { chapterId, posts, status, model: 'test' } });

  describe('GET /api/chapters/:chapterId/discussion', () => {
    it('serves an approved discussion as threads with nested replies', async () => {
      await save('approved');
      const res = await request(app).get(`/api/chapters/${chapterId}/discussion`);
      expect(res.status).toBe(200);
      expect(res.body.threads.map((t: any) => t.id)).toEqual(['p1', 'p4']);
      expect(res.body.threads[0]).toMatchObject({ name: 'Jonah', bio: 'line cook, four years sober' });
      expect(res.body.threads[0].replies[0].replies[0]).toMatchObject({ id: 'p3', name: 'Wen' });
    });

    const threadsOf = async () => {
      const res = await request(app).get(`/api/chapters/${chapterId}/discussion`);
      expect(res.status).toBe(200);
      return res.body.threads;
    };

    it('hides a draft', async () => {
      await save('draft');
      expect(await threadsOf()).toEqual([]);
    });

    it('hides everything while DISCUSSIONS_ENABLED is off', async () => {
      await save('approved');
      delete process.env.DISCUSSIONS_ENABLED;
      expect(await threadsOf()).toEqual([]);
    });

    it('has no threads for a chapter with no discussion', async () => {
      expect(await threadsOf()).toEqual([]);
    });
  });

  describe('findProblems', () => {
    it('accepts a well-formed discussion', () => {
      expect(findProblems(posts)).toEqual([]);
    });

    it('catches replies to missing or later posts, long posts and unknown characters', () => {
      const bad: DiscussionPost[] = [
        { id: 'p1', character: 'dale', replyTo: 'p2', text: 'x' },
        { id: 'p2', character: 'nobody' as any, replyTo: null, text: 'y'.repeat(281) },
        { id: 'p3', character: 'ruth', replyTo: null, text: ' ' },
        { id: 'p4', character: 'priya', replyTo: null, text: 'why??' },
      ];
      expect(findProblems(bad)).toEqual([
        'p1: replies to "p2", which isn\'t an earlier post',
        'p2: unknown character "nobody"',
        'p2: 281 characters',
        'p3: empty',
      ]);
    });

    it('needs the last post to be a question starting its own thread', () => {
      const problem = "p4: the last post isn't an open question starting its own thread";
      expect(findProblems([...posts.slice(0, 3), { ...posts[3], text: 'huh' }])).toEqual([problem]);
      expect(findProblems([...posts.slice(0, 3), { ...posts[3], replyTo: 'p1' }])).toEqual([problem]);
    });
  });

  describe("a reader's reply to one of The Regulars", () => {
    const reply = async (body: object) => {
      const user = await prisma.user.create({ data: { username: 'reader', passwordHash: 'x' } });
      const token = jwt.sign({ userId: user.id }, JWT_SECRET_OR_DEV);
      return request(app)
        .post(`/api/chapters/${chapterId}/comments`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);
    };
    const quoted = { name: 'Priya', text: 'how do you all read #18??' };

    it('becomes a comment that quotes the post, even after the discussion is gone', async () => {
      await save('approved');
      const res = await reply({ content: 'Slowly.', quotedPostId: 'p4', quoted: { name: 'x', text: 'made up' } });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ content: 'Slowly.', quoted });

      await prisma.chapterDiscussion.deleteMany();
      const list = await request(app).get(`/api/chapters/${chapterId}/comments`);
      expect(list.body.comments).toMatchObject([{ content: 'Slowly.', quoted }]);
      const page = await request(app).get('/__ssr/body/john/3');
      expect(page.text).toContain('Replying to Priya, one of The Regulars: how do you all read #18??');
    });

    it("can't quote a post the site isn't showing", async () => {
      await save('draft');
      expect((await reply({ content: 'Slowly.', quotedPostId: 'p4' })).status).toBe(404);
      expect(await prisma.comment.count()).toBe(0);
    });

    it("can't quote a post from before the discussion was rewritten", async () => {
      const [before, after] = [withUniqueIds(posts), withUniqueIds(posts)];
      expect(findProblems(after)).toEqual([]);
      await prisma.chapterDiscussion.create({ data: { chapterId, posts: after, status: 'approved', model: 'test' } });
      expect((await reply({ content: 'Slowly.', quotedPostId: before[3].id })).status).toBe(404);
      expect(await prisma.comment.count()).toBe(0);
    });

    it('leaves ordinary comments without a quote', async () => {
      expect((await reply({ content: 'Hello' })).body.quoted).toBeNull();
    });
  });

  it('toThreads keeps posting order within each thread', () => {
    const threads = toThreads([...posts, { id: 'p5', character: 'ruth', replyTo: 'p1', text: 'Poor man.' }]);
    expect(threads[0].replies.map((r) => r.id)).toEqual(['p2', 'p5']);
  });
});
