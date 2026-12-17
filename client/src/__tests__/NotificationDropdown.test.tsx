import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NotificationDropdown } from '../components/NotificationDropdown';
import type { Notification } from '../api';

const readNotification: Notification = {
  id: 'n1',
  commentId: 'c1',
  parentCommentId: 'p1',
  read: true,
  createdAt: new Date().toISOString(),
  comment: {
    id: 'c1',
    content: 'A reply',
    user: { username: 'replier' },
    chapter: { book: 'John', chapterNumber: 3 },
  },
  parentComment: { id: 'p1', content: 'Parent' },
};

const renderDropdown = (unreadCount: number) =>
  render(
    <NotificationDropdown
      notifications={[readNotification]}
      unreadCount={unreadCount}
      loading={false}
      onMarkAsRead={vi.fn()}
      onMarkAllAsRead={vi.fn()}
    />
  );

describe('NotificationDropdown', () => {
  it('offers "Mark all as read" from the server count, even when the loaded list is all read', () => {
    // Unread notifications can sit beyond the 50 the server returns
    renderDropdown(5);

    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeInTheDocument();
  });

  it('hides "Mark all as read" when nothing is unread', () => {
    renderDropdown(0);

    expect(screen.queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument();
  });
});
