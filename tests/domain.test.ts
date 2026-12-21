import { describe, it, expect } from 'vitest';
import {
  getRegistrableDomain,
  getDomainVariants,
  domainMatchesTarget,
  normalizeDomainInput,
  stripWww,
} from '@/utils/domain';

describe('getRegistrableDomain', () => {
  it('reduces subdomains to the registrable root', () => {
    expect(getRegistrableDomain('music.youtube.com')).toBe('youtube.com');
    expect(getRegistrableDomain('www.youtube.com')).toBe('youtube.com');
    expect(getRegistrableDomain('a.b.c.example.co.uk')).toBe('example.co.uk');
  });

  it('handles already-root domains, localhost, and IPs', () => {
    expect(getRegistrableDomain('youtube.com')).toBe('youtube.com');
    expect(getRegistrableDomain('localhost')).toBe('localhost');
    expect(getRegistrableDomain('127.0.0.1')).toBe('127.0.0.1');
  });
});

describe('getDomainVariants', () => {
  it('returns hostname then root, deduplicated', () => {
    expect(getDomainVariants('music.youtube.com')).toEqual(['music.youtube.com', 'youtube.com']);
    expect(getDomainVariants('youtube.com')).toEqual(['youtube.com']);
  });
});

describe('domainMatchesTarget', () => {
  it('matches exact hostnames', () => {
    expect(domainMatchesTarget('www.youtube.com', 'www.youtube.com')).toBe(true);
  });

  it('lets a root-domain target cover subdomains', () => {
    expect(domainMatchesTarget('music.youtube.com', 'youtube.com')).toBe(true);
    expect(domainMatchesTarget('www.youtube.com', 'youtube.com')).toBe(true);
  });

  it('matches a www target against the bare domain', () => {
    expect(domainMatchesTarget('youtube.com', 'www.youtube.com')).toBe(true);
  });

  it('does not let a subdomain-specific target match the root', () => {
    expect(domainMatchesTarget('google.com', 'mail.google.com')).toBe(false);
    expect(domainMatchesTarget('docs.google.com', 'mail.google.com')).toBe(false);
  });

  it('does not match unrelated lookalike domains', () => {
    expect(domainMatchesTarget('notyoutube.com', 'youtube.com')).toBe(false);
    expect(domainMatchesTarget('youtube.com.evil.example', 'youtube.com')).toBe(false);
  });

  it('returns false for empty inputs', () => {
    expect(domainMatchesTarget('', 'youtube.com')).toBe(false);
    expect(domainMatchesTarget('youtube.com', '')).toBe(false);
  });
});

describe('normalizeDomainInput', () => {
  it('extracts hostnames from URLs or bare domains', () => {
    expect(normalizeDomainInput('https://www.YouTube.com/watch?v=1')).toBe('www.youtube.com');
    expect(normalizeDomainInput('  reddit.com  ')).toBe('reddit.com');
    expect(normalizeDomainInput('mail.google.com/inbox')).toBe('mail.google.com');
  });

  it('returns null for empty or invalid input', () => {
    expect(normalizeDomainInput('')).toBeNull();
    expect(normalizeDomainInput('   ')).toBeNull();
  });
});

describe('stripWww', () => {
  it('removes only a leading www.', () => {
    expect(stripWww('www.youtube.com')).toBe('youtube.com');
    expect(stripWww('www2.youtube.com')).toBe('www2.youtube.com');
  });
});
