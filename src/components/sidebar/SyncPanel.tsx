'use client';

import React, { useMemo, useCallback, useState } from 'react';
import { RefreshCw, AlertTriangle, CheckCircle, Info, ChevronDown, ChevronUp } from 'lucide-react';
import { useProject } from '@/store';
import {
  type SyncAnalysis,
  type SyncWarning,
  type SyncStrategy,
  type TrimMode,
  type ScaleMode,
  VIEW_LABELS,
  VIEW_COLORS,
} from '@/types';

/**
 * Analyzes sync status of loaded video views.
 */
function analyzeSyncStatus(
  views: { duration: number; frameRate: number; width: number; height: number }[]
): SyncAnalysis {
  if (views.length < 2) {
    return {
      fpsMatch: true,
      durationMatch: true,
      resolutionMatch: true,
      warnings: [],
      commonFps: views[0]?.frameRate || 30,
      minDuration: views[0]?.duration || 0,
      maxDuration: views[0]?.duration || 0,
      commonWidth: views[0]?.width || 3840,
      commonHeight: views[0]?.height || 2160,
    };
  }

  const fps = views.map((v) => v.frameRate);
  const durations = views.map((v) => v.duration);
  const widths = views.map((v) => v.width);
  const heights = views.map((v) => v.height);

  const fpsMatch = fps.every((f) => f === fps[0]);
  const durationMatch = durations.every((d) => Math.abs(d - durations[0]) < 0.1);
  const resolutionMatch = widths.every((w) => w === widths[0]) && heights.every((h) => h === heights[0]);

  const warnings: SyncWarning[] = [];

  if (!fpsMatch) {
    const uniqueFps = [...new Set(fps)];
    warnings.push({
      type: 'fps-mismatch',
      severity: 'warning',
      message: `Framerates diferentes detectados`,
      details: views
        .map((v, i) => `Vista ${VIEW_LABELS[i]}: ${v.frameRate} fps`)
        .join(' · '),
    });
  }

  if (!durationMatch) {
    const minD = Math.min(...durations);
    const maxD = Math.max(...durations);
    const diff = maxD - minD;
    warnings.push({
      type: 'duration-mismatch',
      severity: diff > 2 ? 'error' : 'warning',
      message: `Durações diferentes: ${diff.toFixed(1)}s de diferença`,
      details: views
        .map((v, i) => `Vista ${VIEW_LABELS[i]}: ${v.duration.toFixed(1)}s`)
        .join(' · '),
    });
  }

  if (!resolutionMatch) {
    warnings.push({
      type: 'resolution-mismatch',
      severity: 'warning',
      message: `Resoluções diferentes detectadas`,
      details: views
        .map((v, i) => `Vista ${VIEW_LABELS[i]}: ${v.width}×${v.height}`)
        .join(' · '),
    });
  }

  return {
    fpsMatch,
    durationMatch,
    resolutionMatch,
    warnings,
    commonFps: fpsMatch ? fps[0] : Math.max(...fps),
    minDuration: Math.min(...durations),
    maxDuration: Math.max(...durations),
    commonWidth: Math.max(...widths),
    commonHeight: Math.max(...heights),
  };
}

export default function SyncPanel() {
  const { state, dispatch } = useProject();
  const { views, syncStrategy } = state;
  const [isCollapsed, setIsCollapsed] = useState(false);

  const analysis = useMemo(() => analyzeSyncStatus(views), [views]);

  const isAllSynced = analysis.fpsMatch && analysis.durationMatch && analysis.resolutionMatch;

  const applyStrategy = useCallback(
    (partial: Partial<SyncStrategy>) => {
      const current = syncStrategy || {
        targetFps: analysis.commonFps,
        targetDuration: analysis.minDuration,
        targetWidth: analysis.commonWidth,
        targetHeight: analysis.commonHeight,
        trimMode: 'shortest' as TrimMode,
        scaleMode: 'cover' as ScaleMode,
        totalOutputFrames: Math.round(analysis.minDuration * analysis.commonFps),
      };

      const updated = { ...current, ...partial };
      updated.totalOutputFrames = Math.round(updated.targetDuration * updated.targetFps);
      dispatch({ type: 'SET_SYNC_STRATEGY', payload: updated });
    },
    [syncStrategy, analysis, dispatch]
  );

  // Auto-apply sync on first load
  React.useEffect(() => {
    if (views.length >= 2 && !syncStrategy) {
      applyStrategy({
        targetFps: analysis.commonFps,
        targetDuration: analysis.minDuration,
        targetWidth: analysis.commonWidth,
        targetHeight: analysis.commonHeight,
      });
    }
  }, [views.length, syncStrategy, analysis, applyStrategy]);

  if (views.length < 2) return null;

  return (
    <div className="glass-panel animate-slide-up" style={{ animationDelay: '150ms' }}>
      <div className="panel-header" style={{ cursor: 'pointer' }} onClick={() => setIsCollapsed(!isCollapsed)}>
        <div className="panel-title">
          <RefreshCw size={14} />
          <span>Sincronização</span>
          {isAllSynced ? (
            <span className="badge badge-green">
              <span className="sync-dot synced" /> OK
            </span>
          ) : (
            <span className="badge badge-amber">
              <span className="sync-dot warning" /> {analysis.warnings.length}
            </span>
          )}
        </div>
        <button
          className="btn btn-ghost btn-sm tooltip"
          data-tooltip={isCollapsed ? "Expandir" : "Recolher"}
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>

      {!isCollapsed && (
        <div className="panel-body flex flex-col gap-3">
        {/* Status grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr 1fr',
            gap: 'var(--space-2)',
            fontSize: '0.72rem',
          }}
        >
          <div
            className="flex flex-col items-center gap-1"
            style={{
              padding: 'var(--space-2)',
              borderRadius: 'var(--radius-sm)',
              background: analysis.fpsMatch ? 'var(--accent-green-dim)' : 'var(--accent-amber-dim)',
            }}
          >
            {analysis.fpsMatch ? <CheckCircle size={14} color="var(--accent-green)" /> : <AlertTriangle size={14} color="var(--accent-amber)" />}
            <span>FPS</span>
          </div>
          <div
            className="flex flex-col items-center gap-1"
            style={{
              padding: 'var(--space-2)',
              borderRadius: 'var(--radius-sm)',
              background: analysis.durationMatch ? 'var(--accent-green-dim)' : 'var(--accent-amber-dim)',
            }}
          >
            {analysis.durationMatch ? <CheckCircle size={14} color="var(--accent-green)" /> : <AlertTriangle size={14} color="var(--accent-amber)" />}
            <span>Duração</span>
          </div>
          <div
            className="flex flex-col items-center gap-1"
            style={{
              padding: 'var(--space-2)',
              borderRadius: 'var(--radius-sm)',
              background: analysis.resolutionMatch ? 'var(--accent-green-dim)' : 'var(--accent-amber-dim)',
            }}
          >
            {analysis.resolutionMatch ? <CheckCircle size={14} color="var(--accent-green)" /> : <AlertTriangle size={14} color="var(--accent-amber)" />}
            <span>Resolução</span>
          </div>
        </div>

        {/* Warnings */}
        {analysis.warnings.length > 0 && (
          <div className="flex flex-col gap-2">
            {analysis.warnings.map((w, i) => (
              <div
                key={i}
                className={`warning-banner ${w.severity === 'error' ? 'error' : 'warn'}`}
                style={{ padding: 'var(--space-2) var(--space-3)' }}
              >
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 2 }}>{w.message}</div>
                  <div style={{ fontSize: '0.68rem', opacity: 0.8 }}>{w.details}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Per-view info strip */}
        <div className="flex flex-col gap-1" style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)' }}>
          {views.map((v, i) => (
            <div
              key={v.id}
              className="flex items-center gap-2"
              style={{ padding: '2px var(--space-2)', borderLeft: `3px solid ${VIEW_COLORS[i]}`, borderRadius: 'var(--radius-xs)' }}
            >
              <span style={{ fontWeight: 600, minWidth: 16 }}>{VIEW_LABELS[i]}</span>
              <span style={{ color: 'var(--fg-muted)' }}>
                {v.width}×{v.height} · {v.frameRate}fps · {v.duration.toFixed(1)}s
              </span>
            </div>
          ))}
        </div>

        {/* Sync controls */}
        <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 'var(--space-3)' }}>
          <div className="form-row form-row-2">
            <div className="form-group">
              <label className="form-label">Modo de duração</label>
              <select
                className="form-input"
                value={syncStrategy?.trimMode || 'shortest'}
                onChange={(e) =>
                  applyStrategy({
                    trimMode: e.target.value as TrimMode,
                    targetDuration:
                      e.target.value === 'shortest' ? analysis.minDuration : analysis.maxDuration,
                  })
                }
              >
                <option value="shortest">Cortar na mais curta</option>
                <option value="longest-loop">Loop na mais curta</option>
                <option value="custom">Duração personalizada</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Escala de resolução</label>
              <select
                className="form-input"
                value={syncStrategy?.scaleMode || 'cover'}
                onChange={(e) => applyStrategy({ scaleMode: e.target.value as ScaleMode })}
              >
                <option value="cover">Cover (preencher, cortar excesso)</option>
                <option value="contain">Contain (caber, com letterbox)</option>
                <option value="stretch">Stretch (deformar)</option>
              </select>
            </div>
          </div>

          <div className="form-row form-row-2" style={{ marginTop: 'var(--space-2)' }}>
            <div className="form-group">
              <label className="form-label">FPS alvo</label>
              <input
                id="sync-target-fps"
                type="number"
                className="form-input"
                min={1}
                max={240}
                step={1}
                value={syncStrategy?.targetFps || analysis.commonFps}
                onChange={(e) => {
                  const fps = Math.round(Math.max(1, Math.min(240, Number(e.target.value) || 30)));
                  applyStrategy({ targetFps: fps });
                }}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Duração alvo (s)</label>
              <input
                id="sync-target-duration"
                type="number"
                step={0.1}
                min={0.1}
                max={3600}
                className="form-input"
                value={syncStrategy?.targetDuration || analysis.minDuration}
                onChange={(e) => {
                  const dur = Math.max(0.1, Math.min(3600, Number(e.target.value) || 0.1));
                  applyStrategy({ targetDuration: Math.round(dur * 10) / 10 });
                }}
              />
            </div>
          </div>

        </div>

         {/* Output summary */}
        {syncStrategy && (
          <div className="warning-banner info">
            <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Output: <strong>{syncStrategy.targetWidth}×{syncStrategy.targetHeight}</strong> a{' '}
              <strong>{syncStrategy.targetFps}fps</strong> ·{' '}
              <strong>{syncStrategy.targetDuration.toFixed(1)}s</strong> ·{' '}
              <strong>{syncStrategy.totalOutputFrames} frames</strong>
            </span>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
