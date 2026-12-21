// ============================================================
// Domain Categories
// Ported from web backend for synchronous access in extension
// ============================================================

import { getDomainVariants, stripWww } from './domain';

export type Category = 'Work' | 'Social' | 'Entertainment' | 'Shopping' | 'News' | 'Other';

export const ALL_CATEGORIES: Category[] = ['Work', 'Social', 'Entertainment', 'Shopping', 'News', 'Other'];

const staticMap: Record<string, Category> = {
  // Social
  'facebook.com': 'Social',
  'twitter.com': 'Social',
  'x.com': 'Social',
  'instagram.com': 'Social',
  'linkedin.com': 'Social',
  'reddit.com': 'Social',
  'tiktok.com': 'Social',
  'snapchat.com': 'Social',
  'pinterest.com': 'Social',
  'discord.com': 'Social',
  'whatsapp.com': 'Social',
  
  // Entertainment
  'youtube.com': 'Entertainment',
  'netflix.com': 'Entertainment',
  'hulu.com': 'Entertainment',
  'disneyplus.com': 'Entertainment',
  'primevideo.com': 'Entertainment',
  'twitch.tv': 'Entertainment',
  'spotify.com': 'Entertainment',
  'hbo.com': 'Entertainment',
  'max.com': 'Entertainment',
  
  // Work / Productivity
  'github.com': 'Work',
  'gitlab.com': 'Work',
  'bitbucket.org': 'Work',
  'stackoverflow.com': 'Work',
  'slack.com': 'Work',
  'notion.so': 'Work',
  'trello.com': 'Work',
  'asana.com': 'Work',
  'jira.com': 'Work',
  'linear.app': 'Work',
  'figma.com': 'Work',
  'mail.google.com': 'Work',
  'calendar.google.com': 'Work',
  'docs.google.com': 'Work',
  'drive.google.com': 'Work',
  'zoom.us': 'Work',
  'meet.google.com': 'Work',
  'teams.microsoft.com': 'Work',
  'chatgpt.com': 'Work',
  'claude.ai': 'Work',
  'vercel.com': 'Work',
  'supabase.com': 'Work',
  'aws.amazon.com': 'Work',
  'console.cloud.google.com': 'Work',
  'localhost': 'Work',
  'netlify.app': 'Work',
  'render.com': 'Work',
  
  // Shopping
  'amazon.com': 'Shopping',
  'ebay.com': 'Shopping',
  'walmart.com': 'Shopping',
  'target.com': 'Shopping',
  'bestbuy.com': 'Shopping',
  'etsy.com': 'Shopping',
  'aliexpress.com': 'Shopping',
  'shopify.com': 'Shopping',
  
  // News
  'nytimes.com': 'News',
  'cnn.com': 'News',
  'bbc.com': 'News',
  'bbc.co.uk': 'News',
  'foxnews.com': 'News',
  'news.google.com': 'News',
  'washingtonpost.com': 'News',
  'wsj.com': 'News',
  'theverge.com': 'News',
  'techcrunch.com': 'News',
  'wired.com': 'News',
  'bloomberg.com': 'News',
  'cnbc.com': 'News',
};

export const CATEGORY_COLORS: Record<Category, string> = {
  Work: '#6366f1',
  Social: '#ec4899',
  Entertainment: '#f59e0b',
  Shopping: '#10b981',
  News: '#06b6d4',
  Other: '#64748b',
};

/**
 * Maps a domain to a predefined category, checking user overrides first.
 * Overrides are checked against the hostname, its www-stripped form, and
 * its registrable domain so subdomain tracking still respects root overrides.
 */
export function getCategory(domain: string, overrides?: Record<string, string>): Category {
  if (!domain) return 'Other';

  // 1. User overrides (exact, www-stripped, or registrable domain)
  if (overrides) {
    for (const candidate of getDomainVariants(domain)) {
      if (overrides[candidate]) return overrides[candidate] as Category;
    }
  }

  // 2. Exact match in static map
  if (staticMap[domain]) {
    return staticMap[domain];
  }

  // 3. Strip www. and try again
  const noWww = stripWww(domain);
  if (staticMap[noWww]) {
    return staticMap[noWww];
  }

  // 4. Try root domain (e.g., mail.google.com -> google.com)
  const parts = noWww.split('.');
  if (parts.length > 2) {
    const root = parts.slice(-2).join('.');
    if (staticMap[root]) {
      return staticMap[root];
    }
  }

  return 'Other';
}
