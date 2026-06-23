'use client';

import React, { useRef, useCallback, useEffect, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, ChevronLeft, ChevronRight } from 'lucide-react';
import { useProject } from '@/store';
import { formatTimecode } from '@/components/common/ProgressBar';

export default function Timeline() {
  const { state, dispatch } = useProject();
  const { mode, views, syncStrategy, currentFrame, isPlaying } = state;
  const trackRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const frameRef = useRef(currentFrame);
  frameRef.current = currentFrame;

  const fps = syncStrategy?.targetFps || 30;
  const totalFrames = syncStrategy?.totalOutputFrames || (views.length > 0 ? Math.round(views[0].duration * fps) : 0);
  const duration = syncStrategy?.targetDuration || (views.length > 0 ? views[0].duration : 0);
  const currentTime = totalFrames > 0 ? (currentFrame / totalFrames) * duration : 0;
  const progress = totalFrames > 0 ? (currentFrame / totalFrames) * 100 : 0;

  const isVideoMode = mode === 'video';
  const hasContent = isVideoMode ? views.length >= 2 : false;

  // Seek by clicking/dragging on timeline track
  const seekToPosition = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track || totalFrames === 0) return;
      const rect = track.getBoundingClientRect();
      const fraction = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const frame = Math.round(fraction * totalFrames);
      dispatch({ type: 'SET_CURRENT_FRAME', payload: frame });
    },
    [totalFrames, dispatch]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      setIsDragging(true);
      seekToPosition(e.clientX);
    },
    [seekToPosition]
  );

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => seekToPosition(e.clientX);
    const handleMouseUp = () => setIsDragging(false);

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, seekToPosition]);

  // Auto-advance frames when playing
  useEffect(() => {
    if (!isPlaying || totalFrames === 0) return;

    const intervalMs = 1000 / fps;
    const interval = setInterval(() => {
      const next = frameRef.current + 1;
      dispatch({
        type: 'SET_CURRENT_FRAME',
        payload: next >= totalFrames ? 0 : next,
      });
    }, intervalMs);

    return () => clearInterval(interval);
  }, [isPlaying, fps, totalFrames, dispatch]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      switch (e.key) {
        case ' ':
          e.preventDefault();
          dispatch({ type: 'SET_PLAYING', payload: !isPlaying });
          break;
        case 'ArrowLeft':
          e.preventDefault();
          dispatch({
            type: 'SET_CURRENT_FRAME',
            payload: Math.max(0, currentFrame - (e.shiftKey ? 10 : 1)),
          });
          break;
        case 'ArrowRight':
          e.preventDefault();
          dispatch({
            type: 'SET_CURRENT_FRAME',
            payload: Math.min(totalFrames - 1, currentFrame + (e.shiftKey ? 10 : 1)),
          });
          break;
        case 'Home':
          e.preventDefault();
          dispatch({ type: 'SET_CURRENT_FRAME', payload: 0 });
          break;
        case 'End':
          e.preventDefault();
          dispatch({ type: 'SET_CURRENT_FRAME', payload: Math.max(0, totalFrames - 1) });
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlaying, currentFrame, totalFrames, dispatch]);

  if (!isVideoMode) return null;

  return (
    <div className="timeline-bar">
      {/* Scrubber */}
      <div
        ref={trackRef}
        className="timeline-scrubber"
        onMouseDown={handleMouseDown}
        style={{ opacity: hasContent ? 1 : 0.3, pointerEvents: hasContent ? 'auto' : 'none' }}
      >
        <div className="timeline-track">
          <div className="timeline-filled" style={{ width: `${progress}%` }} />
        </div>
        <div className="timeline-head" style={{ left: `${progress}%` }} />
      </div>

      {/* Controls */}
      <div className="timeline-controls">
        <button
          className="btn btn-ghost btn-icon tooltip"
          data-tooltip="Início (Home)"
          disabled={!hasContent}
          onClick={() => dispatch({ type: 'SET_CURRENT_FRAME', payload: 0 })}
        >
          <SkipBack size={16} />
        </button>

        <button
          className="btn btn-ghost btn-icon tooltip"
          data-tooltip="Frame anterior (←)"
          disabled={!hasContent}
          onClick={() =>
            dispatch({ type: 'SET_CURRENT_FRAME', payload: Math.max(0, currentFrame - 1) })
          }
        >
          <ChevronLeft size={16} />
        </button>

        <button
          className={`btn ${isPlaying ? 'btn-primary' : 'btn-ghost'} btn-icon tooltip`}
          data-tooltip={isPlaying ? 'Pausar (Space)' : 'Play (Space)'}
          disabled={!hasContent}
          onClick={() => dispatch({ type: 'SET_PLAYING', payload: !isPlaying })}
          style={{ width: 36, height: 36 }}
        >
          {isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </button>

        <button
          className="btn btn-ghost btn-icon tooltip"
          data-tooltip="Próximo frame (→)"
          disabled={!hasContent}
          onClick={() =>
            dispatch({
              type: 'SET_CURRENT_FRAME',
              payload: Math.min(totalFrames > 0 ? totalFrames - 1 : 0, currentFrame + 1),
            })
          }
        >
          <ChevronRight size={16} />
        </button>

        <button
          className="btn btn-ghost btn-icon tooltip"
          data-tooltip="Final (End)"
          disabled={!hasContent}
          onClick={() =>
            dispatch({ type: 'SET_CURRENT_FRAME', payload: Math.max(0, totalFrames - 1) })
          }
        >
          <SkipForward size={16} />
        </button>

        {/* Timecode */}
        <div className="timeline-time">
          {formatTimecode(currentTime)} / {formatTimecode(duration)}
        </div>

        {/* Frame info */}
        <div className="timeline-frame-info">
          Frame {currentFrame} / {totalFrames} · {fps} fps
        </div>
      </div>
    </div>
  );
}
