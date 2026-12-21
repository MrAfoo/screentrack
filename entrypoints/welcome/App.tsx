import React from 'react';
import { browser } from 'wxt/browser';

const FEATURES = [
  {
    title: 'Private by default',
    body: 'Tracking data stays in your browser. No account is needed to see today\u2019s screen time, set daily limits, run focus sessions, or schedule blocks.',
  },
  {
    title: 'Focus & limits that actually help',
    body: 'Start a focus session to block distracting categories, set daily limits per site or category, and add schedule rules like \u201cno Social on weekdays 9\u20135\u201d.',
  },
  {
    title: 'Optional sync',
    body: 'Connect a ScreenTrack dashboard in Settings to back up sessions and sync across devices. When connected, visited domains and timestamps are sent to the API URL you configure.',
  },
];

export default function App() {
  const closeTab = async () => {
    try {
      const tab = await browser.tabs.getCurrent();
      if (tab?.id !== undefined) {
        await browser.tabs.remove(tab.id);
      } else {
        window.close();
      }
    } catch {
      window.close();
    }
  };

  const openSettings = async () => {
    await browser.runtime.openOptionsPage();
    await closeTab();
  };

  return (
    <div className="max-w-2xl mx-auto py-14 px-6">
      <div className="flex items-center gap-3 mb-6">
        <img src="/icon/icon-128.png" alt="ScreenTrack" className="w-14 h-14 drop-shadow-md" />
        <div>
          <h1 className="text-2xl font-bold text-surface-50">Welcome to ScreenTrack</h1>
          <p className="text-sm text-surface-400 mt-0.5">Understand where your browsing time goes.</p>
        </div>
      </div>

      <p className="text-sm text-surface-300 leading-relaxed mb-8">
        ScreenTrack is installed and already tracking in the background. Click the ScreenTrack icon in
        your toolbar to see today&apos;s usage, pause tracking, or start a focus session.
      </p>

      <div className="space-y-3 mb-8">
        {FEATURES.map((feature) => (
          <div
            key={feature.title}
            className="rounded-xl bg-surface-900/60 border border-surface-800/60 p-4"
          >
            <h2 className="text-sm font-semibold text-surface-100 mb-1">{feature.title}</h2>
            <p className="text-xs text-surface-400 leading-relaxed">{feature.body}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-4 mb-8">
        <p className="text-xs font-medium text-amber-300 mb-1">Tracking incognito windows (optional)</p>
        <p className="text-[11px] text-amber-200/70 leading-relaxed">
          Incognito tracking is off by default. If you want it, enable &ldquo;Allow in Incognito&rdquo; on
          the extension&apos;s details page and turn on &ldquo;Track incognito usage&rdquo; in Settings.
        </p>
      </div>

      <div className="flex gap-3">
        <button
          onClick={closeTab}
          className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold bg-white text-surface-950 hover:bg-surface-200 transition-colors"
        >
          Start browsing
        </button>
        <button
          onClick={openSettings}
          className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold bg-surface-800 text-surface-100 border border-surface-700/60 hover:bg-surface-700 transition-colors"
        >
          Open Settings
        </button>
      </div>
    </div>
  );
}
