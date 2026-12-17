import { describe, it, expect, vi, afterEach } from 'vitest';
import { trackChapterLinkClick, trackEvent } from '../utils/analytics';

describe('trackEvent', () => {
  afterEach(() => {
    delete window.gtag;
  });

  it('sends a GA4 event with its parameters', () => {
    window.gtag = vi.fn();

    trackEvent('select_translation', { translation: 'KJV' });

    expect(window.gtag).toHaveBeenCalledWith('event', 'select_translation', { translation: 'KJV' });
  });

  it('sends an empty parameter object when given none', () => {
    window.gtag = vi.fn();

    trackEvent('post_comment');

    expect(window.gtag).toHaveBeenCalledWith('event', 'post_comment', {});
  });

  it('does nothing when GA is not loaded', () => {
    expect(window.gtag).toBeUndefined();
    expect(() => trackEvent('post_comment')).not.toThrow();
  });
});

describe('trackChapterLinkClick', () => {
  afterEach(() => {
    delete window.gtag;
  });

  it('reports which chapter link was clicked and where it goes', () => {
    window.gtag = vi.fn();

    trackChapterLinkClick('next', '/john/4');

    expect(window.gtag).toHaveBeenCalledWith('event', 'chapter_link_click', {
      link_type: 'next',
      destination: '/john/4',
    });
  });
});
