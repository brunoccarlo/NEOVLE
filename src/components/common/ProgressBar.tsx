'use client';

import React from 'react';

interface ProgressBarProps {
  percentage: number;
  label?: string;
  eta?: string;
  framesInfo?: string;
}

export default function ProgressBar({ percentage, label, eta, framesInfo }: ProgressBarProps) {
  return (
    <div className="w-full animate-fade-in">
      <div className="progress-bar">
        <div
          className="progress-bar-fill"
          style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
        />
      </div>
      <div className="progress-info">
        <span>{label || `${percentage.toFixed(1)}%`}</span>
        <span>
          {framesInfo && <>{framesInfo} &middot; </>}
          {eta && <>ETA: {eta}</>}
        </span>
      </div>
    </div>
  );
}

/**
 * Formats milliseconds into human-readable time string.
 */
export function formatETA(ms: number): string {
  if (ms <= 0 || !isFinite(ms)) return '--:--';
  const totalSec = Math.ceil(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min > 60) {
    const hr = Math.floor(min / 60);
    const remainMin = min % 60;
    return `${hr}h ${remainMin}m`;
  }
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

/**
 * Formats seconds into timecode (MM:SS.mmm).
 */
export function formatTimecode(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '00:00.000';
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return `${min.toString().padStart(2, '0')}:${sec.toFixed(3).padStart(6, '0')}`;
}
