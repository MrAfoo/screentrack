// ============================================================
// Domain normalization helpers
//
// Tracking stores the full hostname (e.g. "music.youtube.com") for display,
// but limits, overrides, and category matching should work against the
// registrable domain ("youtube.com") so a goal for youtube.com covers all
// of its subdomains.
// ============================================================

import { getDomain } from 'tldts';

const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Strip a leading "www." prefix. */
export function stripWww(hostname: string): string {
  return hostname.replace(/^www\./i, '');
}

/**
 * Return the registrable domain (eTLD+1) for a hostname.
 * Falls back to the hostname itself for IP addresses, localhost, etc.
 */
export function getRegistrableDomain(hostname: string): string {
  if (!hostname) return hostname;
  if (IPV4_RE.test(hostname) || hostname.includes(':')) return hostname;

  const domain = getDomain(hostname, { allowPrivateDomains: true });
  return domain || hostname;
}

/**
 * All reasonable identifiers for a hostname, most-specific first:
 * ["music.youtube.com", "youtube.com"]
 */
export function getDomainVariants(hostname: string): string[] {
  if (!hostname) return [];
  const variants = [hostname.toLowerCase()];
  const root = getRegistrableDomain(hostname).toLowerCase();
  if (!variants.includes(root)) variants.push(root);
  return variants;
}

/**
 * Does a visited hostname fall under a configured target (goal/override/schedule)?
 *
 * Matches:
 *  - exact hostname:            visited "www.youtube.com", target "www.youtube.com"
 *  - target is a parent domain: visited "music.youtube.com", target "youtube.com"
 *  - target is a www variant:   visited "youtube.com", target "www.youtube.com"
 */
export function domainMatchesTarget(visited: string, target: string): boolean {
  if (!visited || !target) return false;
  const v = visited.toLowerCase();
  const t = target.toLowerCase();

  if (v === t) return true;
  if (getRegistrableDomain(v) === t) return true;

  const stripped = stripWww(t);
  if (stripped !== t && (v === stripped || getRegistrableDomain(v) === getRegistrableDomain(stripped))) {
    return true;
  }

  return false;
}

/**
 * Normalize user input (URL or hostname) into a bare lowercase hostname.
 * Returns null if it can't be interpreted as a host.
 */
export function normalizeDomainInput(input: string): string | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;

  try {
    const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    return parsed.hostname || null;
  } catch {
    return null;
  }
}
