import React from 'react';
import { formatDuration } from '@/utils/tracker';

interface TimeDisplayProps {
  totalSeconds: number;
  label?: string;
}

/**
 * Large hero-style time display for the popup header.
 */
export const TimeDisplay: React.FC<TimeDisplayProps> = ({
  totalSeconds,
  label = "Today's Screen Time",
}) => {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return (
    <div className="text-center py-2 animate-fade-in">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-surface-400 mb-1.5">
        {label}
      </p>
      <div className="flex items-baseline justify-center gap-1">
        {totalSeconds === 0 ? (
          <span className="text-2xl font-semibold text-surface-400">None yet</span>
        ) : (
          <>
            {hours > 0 && (
              <>
                <span className="text-3xl font-bold text-surface-50 tabular-nums">{hours}</span>
                <span className="text-sm font-medium text-surface-400 mr-1.5">h</span>
              </>
            )}
            <span className="text-3xl font-bold text-surface-50 tabular-nums">
              {hours > 0 ? minutes.toString().padStart(2, '0') : minutes}
            </span>
            <span className="text-sm font-medium text-surface-400 mr-1.5">m</span>
            <span className="text-xl font-semibold text-surface-300 tabular-nums">
              {seconds.toString().padStart(2, '0')}
            </span>
            <span className="text-xs font-medium text-surface-500">s</span>
          </>
        )}
      </div>
    </div>
  );
};
