import React, { useState, useEffect } from 'react';
import { browser } from 'wxt/browser';
import { getActiveFocusSession, setActiveFocusSession, saveFocusSession } from '@/utils/storage';
import { runAllSyncTasks } from '@/utils/sync';
import { type ActiveFocusSession } from '@/utils/types';
import { ALARM_NAMES } from '@/utils/types';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';

const MIN_DURATION = 5;
const MAX_DURATION = 180;
const PRESET_DURATIONS = [15, 25, 45, 60];

export function FocusPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [activeSession, setActiveSession] = useState<ActiveFocusSession | null>(null);
  const [timeLeft, setTimeLeft] = useState<string>('');
  const [duration, setDuration] = useState<number>(25);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(['Social', 'Entertainment']);

  const categories = ['Work', 'Social', 'Entertainment', 'Shopping', 'News', 'Other'];

  useEffect(() => {
    // Load initial state
    getActiveFocusSession().then((session) => {
      if (session && session.endsAt > Date.now()) {
        setActiveSession(session);
        setIsOpen(true);
      } else if (session && session.endsAt <= Date.now()) {
        // Session expired while popup closed
        setActiveFocusSession(null);
      }
    });

    // Listen for storage changes in case background script clears it
    const listener = (changes: any) => {
      if (changes.screentrack_active_focus_session) {
        setActiveSession(changes.screentrack_active_focus_session.newValue || null);
      }
    };
    browser.storage.local.onChanged.addListener(listener);
    return () => browser.storage.local.onChanged.removeListener(listener);
  }, []);

  useEffect(() => {
    if (!activeSession) return;

    const updateTimer = () => {
      const diff = activeSession.endsAt - Date.now();
      if (diff <= 0) {
        setTimeLeft('0:00');
        return;
      }
      const minutes = Math.floor(diff / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${minutes}:${seconds.toString().padStart(2, '0')}`);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [activeSession]);

  const containerRef = React.useRef<HTMLDivElement>(null);

  useGSAP(() => {
    // Only animate if there is an active session
    if (activeSession) {
      gsap.to('.gsap-timer', {
        opacity: 0.6,
        textShadow: '0 0 10px rgba(167, 139, 250, 0.5)',
        duration: 1,
        yoyo: true,
        repeat: -1,
        ease: 'power1.inOut'
      });
    }
  }, { scope: containerRef, dependencies: [activeSession] });

  const toggleCategory = (cat: string) => {
    setSelectedCategories(prev =>
      prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
    );
  };

  const isValidDuration = Number.isFinite(duration) && duration >= MIN_DURATION && duration <= MAX_DURATION;

  const startSession = async () => {
    if (!isValidDuration) return;

    const endsAt = Date.now() + duration * 60 * 1000;
    const session: ActiveFocusSession = {
      endsAt,
      blockedCategories: selectedCategories,
      blockedDomains: [],
      durationMinutes: duration,
    };

    // Replace any stale focus-end alarm before scheduling the new one
    await browser.alarms.clear(ALARM_NAMES.FOCUS_END);
    await setActiveFocusSession(session);
    await browser.alarms.create(ALARM_NAMES.FOCUS_END, { when: endsAt });
    setActiveSession(session);
  };

  const endEarly = async () => {
    if (!activeSession) return;

    // Save as partial completion
    const endedAt = Date.now();
    const startedAt = activeSession.endsAt - (activeSession.durationMinutes * 60 * 1000);

    await saveFocusSession({
      id: crypto.randomUUID(),
      startedAt,
      endedAt,
      plannedDurationMinutes: activeSession.durationMinutes,
      completedFully: false,
      synced: false,
    });

    await setActiveFocusSession(null);
    await browser.alarms.clear(ALARM_NAMES.FOCUS_END);
    setActiveSession(null);

    // Sync the partial focus session right away
    runAllSyncTasks().catch((err) => console.error('[ScreenTrack] Focus sync failed:', err));
  };

  return (
    <div ref={containerRef} className="mt-3 mb-4 bg-surface-900 border border-surface-700/50 rounded-xl overflow-hidden shadow-sm">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between p-3 hover:bg-surface-800/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${activeSession ? 'bg-accent-500 animate-pulse' : 'bg-surface-600'}`} />
          <span className="text-sm font-semibold text-white">Focus Mode</span>
        </div>
        <div className="flex items-center gap-3">
          {activeSession && !isOpen && (
            <span className="gsap-timer text-xs font-mono text-accent-400 font-medium bg-accent-500/10 px-2 py-0.5 rounded text-left min-w-[3.5rem] inline-block">
              {timeLeft}
            </span>
          )}
          <svg
            className={`w-4 h-4 text-surface-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </button>

      {isOpen && (
        <div className="p-4 border-t border-surface-800 bg-surface-900/50">
          {activeSession ? (
            <div className="flex flex-col items-center py-4">
              <div className="text-xs text-surface-400 uppercase tracking-wider mb-1">Time Remaining</div>
              <div className="gsap-timer text-4xl font-mono font-bold text-accent-400 mb-6">{timeLeft}</div>
              <button
                onClick={endEarly}
                className="px-4 py-2 text-sm font-medium text-red-400 hover:bg-red-400/10 rounded-lg transition-colors border border-red-400/20"
              >
                End Session Early
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="text-xs font-medium text-surface-400 block mb-2">Duration (minutes)</label>
                <div className="flex gap-2 mb-2">
                  {PRESET_DURATIONS.map(d => (
                    <button
                      key={d}
                      onClick={() => setDuration(d)}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                        duration === d
                          ? 'bg-accent-500 text-white shadow-md'
                          : 'bg-surface-800 text-surface-300 hover:bg-surface-700'
                      }`}
                    >
                      {d}m
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-surface-400">Custom</span>
                  <input
                    type="number"
                    min={MIN_DURATION}
                    max={MAX_DURATION}
                    step={1}
                    value={duration}
                    onChange={(e) => setDuration(Math.round(Number(e.target.value)))}
                    className="w-20 px-2 py-1 text-xs rounded-md bg-surface-800 border border-surface-700/60 text-surface-100
                               focus:outline-none focus:ring-2 focus:ring-accent-500/40"
                  />
                  <span className="text-[11px] text-surface-500">min ({MIN_DURATION}–{MAX_DURATION})</span>
                </div>
                {!isValidDuration && (
                  <p className="text-[11px] text-red-400 mt-1">Enter a duration between {MIN_DURATION} and {MAX_DURATION} minutes.</p>
                )}
              </div>

              <div>
                <label className="text-xs font-medium text-surface-400 block mb-2">Block Categories</label>
                <div className="flex flex-wrap gap-2">
                  {categories.map(cat => (
                    <button
                      key={cat}
                      onClick={() => toggleCategory(cat)}
                      className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                        selectedCategories.includes(cat)
                          ? 'bg-surface-200 text-surface-900 font-semibold'
                          : 'bg-surface-800 text-surface-400 hover:bg-surface-700'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={startSession}
                disabled={selectedCategories.length === 0 || !isValidDuration}
                className="w-full mt-2 py-2.5 bg-white text-surface-950 hover:bg-surface-200 disabled:opacity-50 disabled:cursor-not-allowed font-semibold rounded-lg shadow-sm transition-colors"
              >
                Start Focus Session
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
