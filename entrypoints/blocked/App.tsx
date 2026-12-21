import React, { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { getSettings } from '@/utils/storage';

export default function App() {
  const [timeLeft, setTimeLeft] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [reason, setReason] = useState<string>('focus');
  const [domain, setDomain] = useState<string>('');
  const [limitMins, setLimitMins] = useState<number>(0);
  const [originalUrl, setOriginalUrl] = useState<string>('');
  const [isOverriding, setIsOverriding] = useState(false);
  const [strictMode, setStrictMode] = useState(false);
  const [overrideError, setOverrideError] = useState<string>('');

  useEffect(() => {
    const messages = [
      "You've got this! Stay focused.",
      "Close this tab and get back to being awesome.",
      "Don't let distractions win. Your goals are waiting.",
      "Stay on track! Future you will thank you.",
      "Just a little longer. Keep pushing!",
      "Focus is a muscle. You're building it right now."
    ];
    setMessage(messages[Math.floor(Math.random() * messages.length)]);

    const params = new URLSearchParams(window.location.search);
    const r = params.get('reason') || 'focus';
    setReason(r);

    if (r === 'limit') {
      setDomain(params.get('domain') || 'This site');
      setLimitMins(parseInt(params.get('limit') || '0', 10));
      setOriginalUrl(params.get('url') || '');
      getSettings()
        .then((settings) => setStrictMode(settings.strictMode))
        .catch(() => {});
      return; // No dynamic countdown for daily limits
    }

    if (r === 'schedule') {
      return; // No countdown for scheduled blocks
    }

    const endsAtParam = params.get('endsAt');
    const endsAt = endsAtParam ? parseInt(endsAtParam, 10) : 0;

    const updateTimer = () => {
      const now = Date.now();
      const diff = endsAt - now;

      if (diff <= 0) {
        setTimeLeft('Session complete!');
        return;
      }

      const minutes = Math.floor(diff / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${minutes}:${seconds.toString().padStart(2, '0')}`);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleOverride = async () => {
    if (isOverriding) return;
    setIsOverriding(true);
    setOverrideError('');

    try {
      const response = await browser.runtime.sendMessage({ type: 'GRANT_OVERRIDE', domain });
      if (response?.success) {
        if (originalUrl) {
          window.location.href = originalUrl;
        } else {
          window.history.back();
        }
      } else {
        setOverrideError(response?.error || 'Could not grant override.');
        setIsOverriding(false);
      }
    } catch (err: any) {
      setOverrideError(err?.message || 'Could not grant override.');
      setIsOverriding(false);
    }
  };

  const description =
    reason === 'focus'
      ? 'This site is blocked during your focus session.'
      : reason === 'schedule'
        ? 'This site is blocked by your schedule.'
        : `You have reached your daily limit of ${limitMins} minutes for this category/site.`;

  return (
    <div className="flex flex-col items-center justify-center p-8 max-w-md mx-auto text-center space-y-6">
      <div className="w-20 h-20 rounded-full bg-surface-800/80 flex items-center justify-center mb-4">
        <svg className="w-10 h-10 text-accent-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      </div>

      <h1 className="text-3xl font-bold text-white tracking-tight">Site Blocked</h1>

      <p className="text-surface-400 text-lg">{description}</p>

      <div className="bg-accent-500/10 border border-accent-500/20 text-accent-300 font-medium px-6 py-4 rounded-xl text-lg shadow-inner">
        "{message}"
      </div>

      {reason === 'focus' && (
        <div className="mt-8 p-6 rounded-2xl bg-surface-900 border border-surface-700 w-full shadow-xl">
          <div className="text-sm font-medium text-surface-500 mb-2 uppercase tracking-widest">Time Remaining</div>
          <div className="text-5xl font-mono font-bold text-accent-400">
            {timeLeft}
          </div>
        </div>
      )}

      {reason === 'schedule' && (
        <div className="mt-8 p-6 rounded-2xl bg-surface-900 border border-surface-700 w-full shadow-xl">
          <div className="text-sm font-medium text-surface-500 uppercase tracking-widest">Scheduled Block</div>
          <div className="text-sm text-surface-400 mt-2">
            This rule is active right now. Try again outside the scheduled hours.
          </div>
        </div>
      )}

      {reason === 'limit' && (
        <div className="mt-8 p-6 rounded-2xl bg-surface-900 border border-surface-700 w-full shadow-xl flex flex-col items-center">
          <div className="text-sm font-medium text-surface-500 mb-2 uppercase tracking-widest">Daily Limit Reached</div>
          <div className="text-xl font-bold text-accent-400 mt-2 mb-6">
            {domain}
          </div>

          {strictMode ? (
            <p className="text-xs text-surface-400 leading-relaxed">
              Strict mode is enabled, so extra time overrides are disabled. Come back tomorrow!
            </p>
          ) : (
            <>
              <button
                disabled={isOverriding}
                onClick={handleOverride}
                className="w-full py-3 px-4 bg-surface-800 hover:bg-surface-700 text-surface-200 border border-surface-600 rounded-xl font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isOverriding ? 'Granting...' : 'Give me 5 more minutes'}
              </button>
              {overrideError && (
                <p className="text-xs text-red-400 mt-3">{overrideError}</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
