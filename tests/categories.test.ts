import { describe, it, expect } from 'vitest';
import { getCategory } from '@/utils/categories';

describe('getCategory', () => {
  it('maps exact known domains', () => {
    expect(getCategory('youtube.com')).toBe('Entertainment');
    expect(getCategory('github.com')).toBe('Work');
    expect(getCategory('reddit.com')).toBe('Social');
  });

  it('maps www and subdomain variants through the root fallback', () => {
    expect(getCategory('www.youtube.com')).toBe('Entertainment');
    expect(getCategory('music.youtube.com')).toBe('Entertainment');
    expect(getCategory('news.ycombinator.com')).toBe('Other');
  });

  it('prefers exact subdomain entries over the root', () => {
    expect(getCategory('mail.google.com')).toBe('Work');
    expect(getCategory('docs.google.com')).toBe('Work');
  });

  it('applies overrides for exact and root domains', () => {
    expect(getCategory('reddit.com', { 'reddit.com': 'Work' })).toBe('Work');
    expect(getCategory('old.reddit.com', { 'reddit.com': 'Work' })).toBe('Work');
    expect(getCategory('unknown.example', { 'unknown.example': 'News' })).toBe('News');
  });

  it('returns Other for unknown or empty domains', () => {
    expect(getCategory('some-random-site.dev')).toBe('Other');
    expect(getCategory('')).toBe('Other');
  });
});
