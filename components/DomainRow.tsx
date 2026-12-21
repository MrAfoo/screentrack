import React from 'react';
import { formatDuration } from '@/utils/tracker';

interface DomainRowProps {
  domain: string;
  totalSeconds: number;
  isIncognito: boolean;
  maxSeconds: number; // The highest domain's seconds, for bar width calculation
  index: number;      // For staggered animation delay
}

/** Favicon URL via Google's S2 service */
function getFaviconUrl(domain: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`;
}

export const DomainRow: React.FC<DomainRowProps> = ({
  domain,
  totalSeconds,
  isIncognito,
  maxSeconds,
  index,
}) => {
  const percentage = maxSeconds > 0 ? (totalSeconds / maxSeconds) * 100 : 0;

  return (
    <div
      className="group relative overflow-hidden rounded-xl bg-surface-800/60 border border-surface-700/50 p-3 
                 hover:border-accent-400/30 hover:bg-surface-800/80 transition-all duration-200 animate-slide-up"
      style={{ animationDelay: `${index * 50}ms` }}
    >
      <div className="flex items-center gap-3">
        {/* Favicon */}
        <div className="flex-shrink-0 w-8 h-8 rounded-lg bg-surface-700/50 flex items-center justify-center overflow-hidden">
          <img
            src={getFaviconUrl(domain)}
            alt=""
            className="w-5 h-5"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
        </div>

        {/* Domain + badge */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-surface-100 truncate">
              {domain}
            </span>
            {isIncognito && (
              <span
                className="flex-shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md 
                           bg-purple-500/15 text-purple-300 text-[10px] font-semibold uppercase tracking-wider"
                title="Incognito session"
              >
                <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" />
                </svg>
                Private
              </span>
            )}
          </div>

          {/* Progress bar */}
          <div className="mt-1.5 h-1 rounded-full bg-surface-700/60 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700 ease-out"
              style={{
                width: `${percentage}%`,
                background: isIncognito
                  ? 'linear-gradient(90deg, #a855f7 0%, #7c3aed 100%)'
                  : 'linear-gradient(90deg, #818cf8 0%, #6366f1 100%)',
              }}
            />
          </div>
        </div>

        {/* Duration */}
        <div className="flex-shrink-0 text-right">
          <span className="text-sm font-semibold text-surface-200 font-mono tabular-nums">
            {formatDuration(totalSeconds)}
          </span>
        </div>
      </div>
    </div>
  );
};
