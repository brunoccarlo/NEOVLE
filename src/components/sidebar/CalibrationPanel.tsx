'use client';

import React, { useState } from 'react';
import { Sliders, Eye, EyeOff, Grid3X3, ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react';
import { useProject } from '@/store';
import { VIEW_LABELS, VIEW_COLORS, type TestPatternMode, type InterpolationMode } from '@/types';
import PrecisionSlider from '@/components/common/PrecisionSlider';

export default function CalibrationPanel() {
  const { state, dispatch } = useProject();
  const { profile, showSingleView, activeTestPattern } = state;
  const [isCollapsed, setIsCollapsed] = useState(false);

  const update = (updates: Record<string, unknown>) => {
    dispatch({ type: 'UPDATE_PROFILE', payload: updates });
  };

  // ── Pitch sanity check (Cenário G do relatório: pitch muito pequeno gera Moiré severo)
  const pitchPerView = profile.pitchPixels / Math.max(1, profile.numViews);
  const pitchTooSmall = pitchPerView < 1.0;
  const pitchWarning = pitchTooSmall
    ? `Pitch muito pequeno: ${pitchPerView.toFixed(2)}px por vista. ` +
      `Com ${profile.numViews} vistas, o pitch deveria ser ≥ ${profile.numViews}px para evitar Moiré severo.`
    : null;

  const testPatterns: { mode: TestPatternMode; label: string; desc: string }[] = [
    { mode: 'view-grid', label: 'Grade', desc: 'Cores por vista' },
    { mode: 'vertical-lines', label: 'Linhas', desc: 'Pitch sub-pixel' },
    { mode: 'diagonal-gradient', label: 'Gradiente', desc: 'Stretch distortion' },
    { mode: 'checkerboard', label: 'Xadrez', desc: 'Detecção Moiré' },
  ];

  return (
    <div className="glass-panel animate-slide-up" style={{ animationDelay: '200ms' }}>
      <div className="panel-header" style={{ cursor: 'pointer' }} onClick={() => setIsCollapsed(!isCollapsed)}>
        <div className="panel-title">
          <Sliders size={14} />
          <span>Calibração</span>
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
        {/* Critical parameters */}
        <PrecisionSlider
          label="Pitch (px/lente)"
          value={profile.pitchPixels}
          min={0.5}
          max={100}
          step={0.01}
          unit=" px"
          onChange={(v) => update({ pitchPixels: v })}
        />

        {/* ── Pitch/numViews sanity warning ── */}
        {pitchWarning && (
          <div className="warning-banner warn" style={{ fontSize: '0.73rem', gap: '0.4rem' }}>
            <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{pitchWarning}</span>
          </div>
        )}

        <PrecisionSlider
          label="Offset horizontal"
          value={profile.offsetX}
          min={-5}
          max={5}
          step={0.01}
          unit=" px"
          onChange={(v) => update({ offsetX: v })}
        />

        <PrecisionSlider
          label="Ângulo da lente"
          value={profile.angle}
          min={-15}
          max={15}
          step={0.01}
          unit="°"
          onChange={(v) => update({ angle: v })}
        />

        <PrecisionSlider
          label="Stretch global"
          value={profile.stretch}
          min={0.9}
          max={1.1}
          step={0.001}
          unit="×"
          formatValue={(v) => `${v.toFixed(3)}×`}
          onChange={(v) => update({ stretch: v })}
        />

        {/* Appearance */}
        <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 'var(--space-3)', marginTop: 'var(--space-1)' }}>
          <PrecisionSlider
            label="Gamma"
            value={profile.gamma}
            min={1.0}
            max={3.0}
            step={0.05}
            onChange={(v) => update({ gamma: v })}
          />

          <div style={{ marginTop: 'var(--space-3)' }}>
            <PrecisionSlider
              label="Brilho"
              value={profile.brightness}
              min={0.5}
              max={2.0}
              step={0.01}
              unit="×"
              formatValue={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => update({ brightness: v })}
            />
          </div>

          <div style={{ marginTop: 'var(--space-3)' }}>
            <PrecisionSlider
              label="Saturação"
              value={profile.saturation}
              min={0}
              max={2.0}
              step={0.01}
              unit="×"
              formatValue={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => update({ saturation: v })}
            />
          </div>
        </div>

        {/* Interpolation mode */}
        <div className="form-group">
          <label className="form-label">Interpolação</label>
          <select
            className="form-input"
            value={profile.interpolation}
            onChange={(e) => update({ interpolation: e.target.value as InterpolationMode })}
          >
            <option value="nearest">Nearest (mais nítido, sem suavização)</option>
            <option value="bilinear">Bilinear (suave, padrão GPU)</option>
            <option value="bicubic">Bicúbico (qualidade máxima, Catmull-Rom GPU)</option>
          </select>
          <span className="form-hint" style={{ fontSize: '0.7rem', marginTop: 2 }}>
            Bicúbico aplica kernel Catmull-Rom 4×4 no shader (mais lento em GPUs modestas)
          </span>
        </div>

        {/* View isolation */}
        <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 'var(--space-3)' }}>
          <label className="form-label" style={{ marginBottom: 'var(--space-2)' }}>Preview de vista isolada</label>
          <div className="flex gap-1" style={{ flexWrap: 'wrap' }}>
            <button
              className={`btn btn-sm ${showSingleView === -1 ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => dispatch({ type: 'SET_SHOW_SINGLE_VIEW', payload: -1 })}
            >
              <Eye size={12} /> Todas
            </button>
            {Array.from({ length: profile.numViews }).map((_, i) => (
              <button
                key={i}
                className={`btn btn-sm ${showSingleView === i ? '' : 'btn-ghost'}`}
                style={
                  showSingleView === i
                    ? { background: VIEW_COLORS[i], color: 'white' }
                    : { borderLeft: `2px solid ${VIEW_COLORS[i]}` }
                }
                onClick={() => dispatch({ type: 'SET_SHOW_SINGLE_VIEW', payload: showSingleView === i ? -1 : i })}
              >
                {showSingleView === i ? <Eye size={12} /> : <EyeOff size={12} />}
                {VIEW_LABELS[i]}
              </button>
            ))}
          </div>
        </div>

        {/* Test Patterns */}
        <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 'var(--space-3)' }}>
          <label className="form-label" style={{ marginBottom: 'var(--space-2)' }}>
            <Grid3X3 size={12} style={{ display: 'inline', verticalAlign: '-2px', marginRight: '4px' }} />
            Padrões de teste
          </label>
          <div className="flex flex-col gap-1">
            {testPatterns.map((tp) => (
              <button
                key={tp.mode}
                className={`export-option ${activeTestPattern === tp.mode ? 'selected' : ''}`}
                style={{ padding: 'var(--space-2) var(--space-3)' }}
                onClick={() =>
                  dispatch({
                    type: 'SET_TEST_PATTERN',
                    payload: activeTestPattern === tp.mode ? null : tp.mode,
                  })
                }
              >
                <div className="export-option-title" style={{ fontSize: '0.78rem' }}>{tp.label}</div>
                <div className="export-option-desc">{tp.desc}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
