import React, { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';

/**
 * Banner shown when the user hasn't enabled "Allow in Incognito" in browser settings.
 * Provides instructions and a link to the extensions page.
 */
export const IncognitoBanner: React.FC = () => {
  const [isAllowed, setIsAllowed] = useState<boolean | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    browser.extension.isAllowedIncognitoAccess().then(setIsAllowed);
  }, []);

  // Don't show if allowed, loading, or dismissed
  if (isAllowed === null || isAllowed || dismissed) return null;

  const extensionId = browser.runtime.id;
  const extensionsUrl = `chrome://extensions/?id=${extensionId}`;

  return (
    <div className="relative rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 animate-fade-in">
      {/* Dismiss button */}
      <button
        onClick={() => setDismissed(true)}
        className="absolute top-2 right-2 text-amber-400/60 hover:text-amber-300 transition-colors"
        aria-label="Dismiss"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>

      <div className="flex items-start gap-2.5 pr-6">
        <div className="flex-shrink-0 mt-0.5">
          <svg className="w-4 h-4 text-amber-400" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
          </svg>
        </div>
        <div>
          <p className="text-xs font-medium text-amber-300">Incognito tracking unavailable</p>
          <p className="mt-1 text-[11px] text-amber-200/70 leading-relaxed">
            To track incognito usage, enable{' '}
            <span className="font-semibold text-amber-200">"Allow in Incognito"</span>{' '}
            in your browser's extension settings.
          </p>
          <button
            onClick={() => {
              // chrome://extensions URLs can't be opened via window.open in extensions,
              // but we can try chrome.tabs.create
              browser.tabs.create({ url: extensionsUrl }).catch(() => {
                // Fallback: copy the URL to prompt the user
                navigator.clipboard.writeText(extensionsUrl);
              });
            }}
            className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium
                       bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 transition-colors"
          >
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            Open Extension Settings
          </button>
        </div>
      </div>
    </div>
  );
};
