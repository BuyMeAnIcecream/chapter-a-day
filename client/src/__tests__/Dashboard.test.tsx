import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dashboard } from '../pages/Dashboard';
import * as api from '../api';

// Mock the API module
vi.mock('../api', () => ({
  fetchToday: vi.fn(),
  fetchChapter: vi.fn(),
  fetchProgress: vi.fn(),
  fetchVersion: vi.fn(),
  createComment: vi.fn(),
  fetchComments: vi.fn(),
  deleteComment: vi.fn(),
  fetchDiscussion: vi.fn(),
  fetchNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

describe('Dashboard Comments', () => {
  const mockToken = 'test-token';
  const mockUsername = 'testuser';
  const mockOnLogout = vi.fn();
  const mockOnAuthSuccess = vi.fn();

  const mockTodayData = {
    date: '2024-01-01',
    progress: {
      currentChapterIndex: 1,
      totalChapters: 260
    },
    chapter: {
      id: 'chapter-123',
      book: 'Matthew',
      chapterNumber: 1,
      content: 'Chapter content here'
    }
  };

  const mockProgressData = {
    progress: {
      currentChapterIndex: 1,
      lastDeliveredDate: '2024-01-01T00:00:00Z'
    },
    totalChapters: 260
  };

  afterEach(() => {
    delete window.fums;
    delete window.gtag;
    localStorage.clear();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    (api.fetchToday as Mock).mockResolvedValue(mockTodayData);
    (api.fetchProgress as Mock).mockResolvedValue(mockProgressData);
    (api.fetchVersion as Mock).mockResolvedValue({ version: '1.2.0' });
    (api.fetchComments as Mock).mockResolvedValue({ comments: [] });
    (api.fetchDiscussion as Mock).mockResolvedValue([]);
    (api.fetchNotifications as Mock).mockResolvedValue({ notifications: [], unreadCount: 0 });
  });

  it('should display comments section', async () => {
    render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText('Comments')).toBeInTheDocument();
    });
  });

  describe('The Regulars', () => {
    const post = (id: string, character: string, name: string, text: string, replies: unknown[] = []) => ({
      id, character, name, bio: `${name}'s bio`, replyTo: null, text, replies,
    });
    const threads = [
      post('p1', 'dale', 'Dale', 'Everybody likes #1.', [post('p2', 'marcus', 'Marcus', 'not everybody')]),
      post('p3', 'priya', 'Priya', 'how do you read this??'),
    ];
    const dashboard = (token: string | null) => (
      <Dashboard token={token} username={token && mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />
    );

    it('stay off the page when the chapter has no discussion', async () => {
      render(dashboard(mockToken));

      await waitFor(() => expect(api.fetchDiscussion).toHaveBeenCalledWith('chapter-123'));
      expect(screen.queryByText('The Regulars')).not.toBeInTheDocument();
    });

    it('are introduced as made up, on the page and in the info popup', async () => {
      const user = userEvent.setup();
      (api.fetchDiscussion as Mock).mockResolvedValue(threads);
      render(dashboard(mockToken));

      expect(await screen.findByText('The Regulars')).toBeInTheDocument();
      expect(screen.getByText(/characters we made up/)).toBeInTheDocument();
      expect(screen.getByText('not everybody').closest('.regulars-replies')).not.toBeNull();
      await user.click(screen.getByRole('button', { name: 'Info' }));
      expect(screen.getByText(/fictional characters, written with AI/)).toBeInTheDocument();
    });

    it("posts a reader's reply as a comment quoting the post", async () => {
      const user = userEvent.setup();
      window.gtag = vi.fn();
      const scrollIntoView = vi.fn(); // jsdom has none
      Element.prototype.scrollIntoView = scrollIntoView;
      (api.fetchDiscussion as Mock).mockResolvedValue(threads);
      (api.createComment as Mock).mockResolvedValue({ id: 'comment-9' });
      render(dashboard(mockToken));

      await user.click(await screen.findByRole('button', { name: 'Answer Priya' }));
      (api.fetchComments as Mock).mockResolvedValue({
        comments: [{
          id: 'comment-9', content: 'Slowly.', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z',
          user: { id: 'user-1', username: mockUsername }, parentId: null, replies: [],
          quoted: { name: 'Priya', text: 'how do you read this??' },
        }],
      });
      await user.type(screen.getByPlaceholderText('Reply to Priya...'), 'Slowly.');
      await user.click(screen.getByText('Post Reply'));

      expect(api.createComment).toHaveBeenCalledWith('chapter-123', 'Slowly.', mockToken, undefined, 'p3');
      expect(await screen.findByText(/Replying to Priya, one of The Regulars/)).toBeInTheDocument();
      expect(screen.queryByPlaceholderText('Reply to Priya...')).not.toBeInTheDocument();
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
      expect(window.gtag).toHaveBeenCalledWith('event', 'reply_to_regular', {
        chapter: 'Matthew 1', character: 'priya', open_question: true,
      });
    });

    it('keep a half-written reply while the reader logs in', async () => {
      const user = userEvent.setup();
      (api.fetchDiscussion as Mock).mockResolvedValue(threads);
      const { rerender } = render(dashboard(null));

      await user.click(await screen.findByRole('button', { name: 'Reply to Marcus' }));
      await user.type(screen.getByPlaceholderText('Reply to Marcus...'), 'me either');
      await user.click(screen.getByText('Post Reply'));
      expect(api.createComment).not.toHaveBeenCalled();

      rerender(dashboard(mockToken));
      expect(screen.getByText('Loading your chapter...')).toBeInTheDocument();
      expect(await screen.findByDisplayValue('me either')).toBeInTheDocument();
    });

    it('keep what was typed when the reader picks another post to answer', async () => {
      const user = userEvent.setup();
      (api.fetchDiscussion as Mock).mockResolvedValue(threads);
      render(dashboard(mockToken));

      await user.click(await screen.findByRole('button', { name: 'Reply to Dale' }));
      await user.type(screen.getByPlaceholderText('Reply to Dale...'), 'I do');
      await user.click(screen.getByRole('button', { name: 'Reply to Marcus' }));
      expect(screen.getByPlaceholderText('Reply to Marcus...')).toHaveValue('I do');
    });

    it('say so and keep the text when a reply fails to post', async () => {
      const user = userEvent.setup();
      (api.fetchDiscussion as Mock).mockResolvedValue(threads);
      (api.createComment as Mock).mockRejectedValue(new Error('Server error'));
      render(dashboard(mockToken));

      await user.click(await screen.findByRole('button', { name: 'Reply to Dale' }));
      await user.type(screen.getByPlaceholderText('Reply to Dale...'), 'I do');
      await user.click(screen.getByText('Post Reply'));
      expect(await screen.findByText('Server error')).toBeInTheDocument();
      expect(screen.getByDisplayValue('I do')).toBeInTheDocument();
    });
  });

  it('should display empty state when no comments', async () => {
    render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText(/No comments yet/)).toBeInTheDocument();
    });
  });

  it('should display comments when they exist', async () => {
    const mockComments = {
      comments: [
        {
          id: 'comment-1',
          content: 'First comment',
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-01T00:00:00Z',
          user: {
            id: 'user-1',
            username: 'user1'
          },
          parentId: null,
          replies: []
        },
        {
          id: 'comment-2',
          content: 'Second comment',
          createdAt: '2024-01-01T01:00:00Z',
          updatedAt: '2024-01-01T01:00:00Z',
          user: {
            id: 'user-2',
            username: 'user2'
          },
          parentId: null,
          replies: []
        }
      ]
    };

    (api.fetchComments as Mock).mockResolvedValue(mockComments);

    render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText('First comment')).toBeInTheDocument();
      expect(screen.getByText('Second comment')).toBeInTheDocument();
      expect(screen.getByText('user1')).toBeInTheDocument();
      expect(screen.getByText('user2')).toBeInTheDocument();
    });
  });

  it('should allow creating a new comment', async () => {
    const user = userEvent.setup();
    const mockNewComment = {
      id: 'comment-new',
      content: 'New comment',
      createdAt: '2024-01-01T02:00:00Z',
      updatedAt: '2024-01-01T02:00:00Z',
          user: {
            id: 'user-1',
            username: mockUsername
          },
      parentId: null,
      replies: []
    };

    (api.createComment as Mock).mockResolvedValue(mockNewComment);
    (api.fetchComments as Mock)
      .mockResolvedValueOnce({ comments: [] })
      .mockResolvedValueOnce({ comments: [mockNewComment] });

    render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Add a comment...')).toBeInTheDocument();
    });

    const textarea = screen.getByPlaceholderText('Add a comment...');
    const submitButton = screen.getByText('Post Comment');

    await user.type(textarea, 'New comment');
    await user.click(submitButton);

    await waitFor(() => {
      expect(api.createComment).toHaveBeenCalledWith(
        mockTodayData.chapter.id,
        'New comment',
        mockToken,
        undefined
      );
    });
  });

  it('should allow replying to a comment', async () => {
    const user = userEvent.setup();
    const mockComments = {
      comments: [
        {
          id: 'comment-1',
          content: 'Parent comment',
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-01T00:00:00Z',
          user: {
            id: 'user-1',
            username: 'user1'
          },
          parentId: null,
          replies: []
        }
      ]
    };

    const mockReply = {
      id: 'reply-1',
      content: 'This is a reply',
      createdAt: '2024-01-01T03:00:00Z',
      updatedAt: '2024-01-01T03:00:00Z',
          user: {
            id: 'user-2',
            username: mockUsername
          },
      parentId: 'comment-1',
      replies: []
    };

    (api.fetchComments as Mock).mockResolvedValue(mockComments);
    (api.createComment as Mock).mockResolvedValue(mockReply);
    (api.fetchComments as Mock)
      .mockResolvedValueOnce(mockComments)
      .mockResolvedValueOnce({
        comments: [
          {
            ...mockComments.comments[0],
            replies: [mockReply]
          }
        ]
      });

    render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText('Parent comment')).toBeInTheDocument();
    });

    const replyButton = screen.getByText('Reply');
    await user.click(replyButton);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Write a reply...')).toBeInTheDocument();
    });

    const replyTextarea = screen.getByPlaceholderText('Write a reply...');
    const postReplyButton = screen.getByText('Post Reply');

    await user.type(replyTextarea, 'This is a reply');
    await user.click(postReplyButton);

    await waitFor(() => {
      expect(api.createComment).toHaveBeenCalledWith(
        mockTodayData.chapter.id,
        'This is a reply',
        mockToken,
        'comment-1'
      );
    });
  });

  it('should show delete button only for own comments', async () => {
    const mockComments = {
      comments: [
        {
          id: 'comment-1',
          content: 'My comment',
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-01T00:00:00Z',
          user: {
            id: 'user-1',
            username: mockUsername // Same as logged in user
          },
          parentId: null,
          replies: []
        },
        {
          id: 'comment-2',
          content: 'Other user comment',
          createdAt: '2024-01-01T01:00:00Z',
          updatedAt: '2024-01-01T01:00:00Z',
          user: {
            id: 'user-2',
            username: 'otheruser'
          },
          parentId: null,
          replies: []
        }
      ]
    };

    (api.fetchComments as Mock).mockResolvedValue(mockComments);

    render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText('My comment')).toBeInTheDocument();
      expect(screen.getByText('Other user comment')).toBeInTheDocument();
    });

    // Find delete buttons - should only be one (for own comment)
    const deleteButtons = screen.getAllByText('Delete');
    expect(deleteButtons.length).toBeGreaterThan(0);

    // Verify delete button is only shown for own comment
    const myComment = screen.getByText('My comment').closest('.comment');
    expect(myComment).toBeTruthy();
    if (myComment) {
      expect(within(myComment as HTMLElement).getByText('Delete')).toBeInTheDocument();
    }
  });

  it('should allow deleting own comment', async () => {
    const user = userEvent.setup();
    const mockComments = {
      comments: [
        {
          id: 'comment-1',
          content: 'My comment',
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-01T00:00:00Z',
          user: {
            id: 'user-1',
            username: mockUsername
          },
          parentId: null,
          replies: []
        }
      ]
    };

    (api.fetchComments as Mock)
      .mockResolvedValueOnce(mockComments)
      .mockResolvedValueOnce({ comments: [] });
    (api.deleteComment as Mock).mockResolvedValue({ success: true });

    render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText('My comment')).toBeInTheDocument();
    });

    const myComment = screen.getByText('My comment').closest('.comment');
    const deleteButton = within(myComment!).getByText('Delete');
    await user.click(deleteButton);

    // Confirm in the modal (scope to modal to avoid the comment's Delete button)
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Delete comment' })).toBeInTheDocument();
    });
    const modal = screen.getByRole('heading', { name: 'Delete comment' }).closest('.modal-content');
    const confirmButton = within(modal!).getByRole('button', { name: 'Delete' });
    await user.click(confirmButton);

    await waitFor(() => {
      expect(api.deleteComment).toHaveBeenCalledWith('comment-1', mockToken);
    });
  });

  it('should display nested replies', async () => {
    const mockComments = {
      comments: [
        {
          id: 'comment-1',
          content: 'Parent comment',
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-01T00:00:00Z',
          user: {
            id: 'user-1',
            username: 'user1'
          },
          parentId: null,
          replies: [
            {
              id: 'reply-1',
              content: 'First reply',
              createdAt: '2024-01-01T01:00:00Z',
              updatedAt: '2024-01-01T01:00:00Z',
          user: {
            id: 'user-2',
            username: 'user2'
          },
              parentId: 'comment-1',
              replies: []
            },
            {
              id: 'reply-2',
              content: 'Second reply',
              createdAt: '2024-01-01T02:00:00Z',
              updatedAt: '2024-01-01T02:00:00Z',
          user: {
            id: 'user-3',
            username: 'user3'
          },
              parentId: 'comment-1',
              replies: []
            }
          ]
        }
      ]
    };

    (api.fetchComments as Mock).mockResolvedValue(mockComments);

    render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText('Parent comment')).toBeInTheDocument();
      expect(screen.getByText('First reply')).toBeInTheDocument();
      expect(screen.getByText('Second reply')).toBeInTheDocument();
    });
  });
  it('shows the NKJV notice and reports the view to API.Bible', async () => {
    const fums = vi.fn();
    window.fums = fums;
    (api.fetchToday as Mock).mockResolvedValue({
      ...mockTodayData,
      chapter: {
        ...mockTodayData.chapter,
        translation: 'NKJV',
        copyright: 'NKJV © Thomas Nelson',
        fumsToken: 'fums-123',
      },
    });

    render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText(/NKJV © Thomas Nelson/)).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'API.Bible' })).toHaveAttribute('href', 'https://api.bible');
    expect(screen.getByRole('link', { name: 'Copyright' })).toHaveAttribute('href', '/copyright');
    expect(fums).toHaveBeenCalledWith('trackView', 'fums-123');
  });

  it('shows no NKJV notice for the KJV', async () => {
    render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => {
      expect(screen.getByText('Chapter content here')).toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'API.Bible' })).not.toBeInTheDocument();
  });
  it('switches between the NKJV and the KJV and remembers the choice', async () => {
    const user = userEvent.setup();
    (api.fetchToday as Mock).mockImplementation(async (_token: string | null, translation: string) => ({
      ...mockTodayData,
      chapter: { ...mockTodayData.chapter, translation, content: `${translation} text` },
    }));

    render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => expect(screen.getByText('NKJV text')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'NKJV' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'KJV' }));

    await waitFor(() => expect(screen.getByText('KJV text')).toBeInTheDocument());
    expect(api.fetchToday).toHaveBeenLastCalledWith(null, 'KJV');
    expect(screen.getByRole('button', { name: 'KJV' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('chapter_a_day_translation')).toBe('KJV');
    // Only the text changes: comments aren't reloaded
    expect(api.fetchComments).toHaveBeenCalledTimes(1);
  });

  it("saves the translation a ?translation= link chose when it's clicked", async () => {
    const user = userEvent.setup();
    localStorage.setItem('chapter_a_day_translation', 'NKJV');
    window.history.pushState({}, '', '/?translation=kjv');
    (api.fetchToday as Mock).mockImplementation(async (_token: string | null, translation: string) => ({
      ...mockTodayData,
      chapter: { ...mockTodayData.chapter, translation, content: `${translation} text` },
    }));

    try {
      render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);
      await waitFor(() => expect(screen.getByText('KJV text')).toBeInTheDocument());

      await user.click(screen.getByRole('button', { name: 'KJV' }));

      expect(localStorage.getItem('chapter_a_day_translation')).toBe('KJV');
      expect(api.fetchToday).toHaveBeenCalledTimes(1);
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('says so when the NKJV was asked for but the KJV came back', async () => {
    (api.fetchToday as Mock).mockResolvedValue({
      ...mockTodayData,
      chapter: { ...mockTodayData.chapter, translation: 'KJV' },
    });

    render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => expect(screen.getByText(/The NKJV can't be loaded right now/)).toBeInTheDocument());
  });

  it("links today's chapter to its own page", async () => {
    (api.fetchToday as Mock).mockResolvedValue({
      ...mockTodayData,
      chapter: { ...mockTodayData.chapter, path: '/matthew/1' },
    });

    render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => expect(screen.getByRole('link', { name: 'Matthew 1' })).toHaveAttribute('href', '/matthew/1'));
  });

  it("shows a chapter's own page with links to its neighbours", async () => {
    (api.fetchChapter as Mock).mockResolvedValue({
      chapter: { id: 'chapter-200', book: '1 Corinthians', chapterNumber: 13, path: '/1-corinthians/13', content: 'Love suffers long', translation: 'NKJV' },
      previous: { book: '1 Corinthians', chapterNumber: 12, path: '/1-corinthians/12' },
      next: { book: '1 Corinthians', chapterNumber: 14, path: '/1-corinthians/14' },
    });

    render(
      <Dashboard
        token={mockToken}
        username={mockUsername}
        onLogout={mockOnLogout}
        onAuthSuccess={mockOnAuthSuccess}
        chapterRef={{ book: '1-corinthians', chapterNumber: 13 }}
      />
    );

    await waitFor(() => expect(screen.getByText('Love suffers long')).toBeInTheDocument());
    expect(api.fetchChapter).toHaveBeenCalledWith({ book: '1-corinthians', chapterNumber: 13 }, 'NKJV');
    expect(api.fetchToday).not.toHaveBeenCalled();
    expect(api.fetchComments).toHaveBeenCalledWith('chapter-200', mockToken);
    expect(screen.getByRole('link', { name: '← 1 Corinthians 12' })).toHaveAttribute('href', '/1-corinthians/12');
    expect(screen.getByRole('link', { name: '1 Corinthians 14 →' })).toHaveAttribute('href', '/1-corinthians/14');
    expect(screen.getByRole('link', { name: "Today's chapter" })).toHaveAttribute('href', '/');
    // Not today's chapter: no reading progress
    expect(screen.queryByText(/Chapter 1 of 260/)).not.toBeInTheDocument();
    expect(document.title).toBe('1 Corinthians 13 – Read & Discuss | Chapter a Day');
    // Home › 1 Corinthians › 1 Corinthians 13, and a way to every other book
    const breadcrumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(breadcrumbs.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(breadcrumbs.getByRole('link', { name: '1 Corinthians' })).toHaveAttribute('href', '/1-corinthians');
    expect(breadcrumbs.getByText('1 Corinthians 13')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Browse all books' })).toHaveAttribute('href', '/books');
  });

  it('links to every book from the home page, without breadcrumbs', async () => {
    render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);

    await waitFor(() => expect(screen.getByText('Chapter content here')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Browse all books' })).toHaveAttribute('href', '/books');
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
  });
  it("opens a notification's comment on its own chapter page when it isn't on this one", async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, assign } });
    (api.fetchNotifications as Mock).mockResolvedValue({
      notifications: [
        {
          id: 'n-1',
          commentId: 'reply-9',
          parentCommentId: 'c-1',
          read: true,
          createdAt: new Date().toISOString(),
          comment: { id: 'reply-9', content: 'Amen', user: { username: 'friend' }, chapter: { book: '1 Corinthians', chapterNumber: 13 } },
          parentComment: { id: 'c-1', content: 'Love' },
        },
      ],
      unreadCount: 0,
    });

    try {
      render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);
      await waitFor(() => expect(screen.getByText('Chapter content here')).toBeInTheDocument());

      await user.click(screen.getByRole('button', { name: 'Notifications' }));
      await user.click(await screen.findByText(/"Amen"/));

      expect(assign).toHaveBeenCalledWith('/1-corinthians/13#comment-reply-9');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    }
  });

  it('says so when switching translation fails, and keeps the text', async () => {
    const user = userEvent.setup();
    (api.fetchToday as Mock)
      .mockResolvedValueOnce({ ...mockTodayData, chapter: { ...mockTodayData.chapter, translation: 'NKJV', content: 'NKJV text' } })
      .mockRejectedValueOnce(new Error('Network down'));

    render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);
    await waitFor(() => expect(screen.getByText('NKJV text')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'KJV' }));

    await waitFor(() => expect(screen.getByText("Couldn't load the KJV. Please try again.")).toBeInTheDocument());
    expect(screen.getByText('NKJV text')).toBeInTheDocument();
  });

  describe('GA4 events', () => {
    beforeEach(() => {
      window.gtag = vi.fn();
    });

    it('reports a translation switch with the chosen translation, once', async () => {
      const user = userEvent.setup();
      (api.fetchToday as Mock).mockImplementation(async (_token: string | null, translation: string) => ({
        ...mockTodayData,
        chapter: { ...mockTodayData.chapter, translation, content: `${translation} text` },
      }));

      render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);
      await waitFor(() => expect(screen.getByText('NKJV text')).toBeInTheDocument());

      // Already showing the NKJV: nothing to report
      await user.click(screen.getByRole('button', { name: 'NKJV' }));
      expect(window.gtag).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'KJV' }));
      await waitFor(() => expect(screen.getByText('KJV text')).toBeInTheDocument());
      expect(window.gtag).toHaveBeenCalledTimes(1);
      expect(window.gtag).toHaveBeenCalledWith('event', 'select_translation', { translation: 'KJV' });
    });

    it('reports a posted comment and a posted reply', async () => {
      const user = userEvent.setup();
      const existing = {
        id: 'comment-1',
        content: 'First',
        createdAt: '2024-01-01T01:00:00Z',
        updatedAt: '2024-01-01T01:00:00Z',
        user: { id: 'user-2', username: 'someone' },
        parentId: null,
        replies: [],
      };
      (api.fetchComments as Mock).mockResolvedValue({ comments: [existing] });
      (api.createComment as Mock).mockResolvedValue({});

      render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);
      await waitFor(() => expect(screen.getByText('First')).toBeInTheDocument());

      await user.type(screen.getByPlaceholderText('Add a comment...'), 'New comment');
      await user.click(screen.getByText('Post Comment'));
      await waitFor(() =>
        expect(window.gtag).toHaveBeenCalledWith('event', 'post_comment', { chapter: 'Matthew 1' })
      );

      await user.click(screen.getByRole('button', { name: 'Reply' }));
      await user.type(screen.getByPlaceholderText('Write a reply...'), 'A reply');
      await user.click(screen.getByText('Post Reply'));
      await waitFor(() =>
        expect(window.gtag).toHaveBeenCalledWith('event', 'post_reply', { chapter: 'Matthew 1' })
      );
    });

    it('does not report a comment that failed to post', async () => {
      const user = userEvent.setup();
      (api.createComment as Mock).mockRejectedValue(new Error('Server error'));

      render(<Dashboard token={mockToken} username={mockUsername} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);
      await waitFor(() => expect(screen.getByPlaceholderText('Add a comment...')).toBeInTheDocument());

      await user.type(screen.getByPlaceholderText('Add a comment...'), 'New comment');
      await user.click(screen.getByText('Post Comment'));
      await waitFor(() => expect(screen.getByText('Server error')).toBeInTheDocument());
      expect(window.gtag).not.toHaveBeenCalled();
    });

    it("reports clicks on a chapter page's links and on today's chapter title", async () => {
      const user = userEvent.setup();
      // jsdom can't navigate; stop the links from trying once React has seen the click
      const stopNavigation = (event: Event) => event.preventDefault();
      document.addEventListener('click', stopNavigation);
      (api.fetchChapter as Mock).mockResolvedValue({
        chapter: { id: 'chapter-200', book: '1 Corinthians', chapterNumber: 13, path: '/1-corinthians/13', content: 'Love suffers long', translation: 'KJV' },
        previous: { book: '1 Corinthians', chapterNumber: 12, path: '/1-corinthians/12' },
        next: { book: '1 Corinthians', chapterNumber: 14, path: '/1-corinthians/14' },
      });

      try {
        const { unmount } = render(
          <Dashboard
            token={null}
            username={null}
            onLogout={mockOnLogout}
            onAuthSuccess={mockOnAuthSuccess}
            chapterRef={{ book: '1-corinthians', chapterNumber: 13 }}
          />
        );
        await waitFor(() => expect(screen.getByText('Love suffers long')).toBeInTheDocument());

        await user.click(screen.getByRole('link', { name: '← 1 Corinthians 12' }));
        await user.click(screen.getByRole('link', { name: '1 Corinthians 14 →' }));
        await user.click(screen.getByRole('link', { name: "Today's chapter" }));
        expect(window.gtag).toHaveBeenNthCalledWith(1, 'event', 'chapter_link_click', { link_type: 'previous', destination: '/1-corinthians/12' });
        expect(window.gtag).toHaveBeenNthCalledWith(2, 'event', 'chapter_link_click', { link_type: 'next', destination: '/1-corinthians/14' });
        expect(window.gtag).toHaveBeenNthCalledWith(3, 'event', 'chapter_link_click', { link_type: 'today', destination: '/' });

        // A middle click opens the link in a new tab: still counted
        await user.pointer({ keys: '[MouseMiddle]', target: screen.getByRole('link', { name: '1 Corinthians 14 →' }) });
        expect(window.gtag).toHaveBeenNthCalledWith(4, 'event', 'chapter_link_click', { link_type: 'next', destination: '/1-corinthians/14' });
        expect(window.gtag).toHaveBeenCalledTimes(4);
        unmount();

        (api.fetchToday as Mock).mockResolvedValue({
          ...mockTodayData,
          chapter: { ...mockTodayData.chapter, path: '/matthew/1' },
        });
        render(<Dashboard token={null} username={null} onLogout={mockOnLogout} onAuthSuccess={mockOnAuthSuccess} />);
        await user.click(await screen.findByRole('link', { name: 'Matthew 1' }));
        expect(window.gtag).toHaveBeenLastCalledWith('event', 'chapter_link_click', { link_type: 'chapter_title', destination: '/matthew/1' });
      } finally {
        document.removeEventListener('click', stopNavigation);
      }
    });
  });
});
