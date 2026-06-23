'use client';

import React, { useMemo, useState, useEffect } from 'react';
import { Monitor, Save, FolderOpen, ChevronDown, ChevronUp } from 'lucide-react';
import { useProject } from '@/store';
import { calculatePitchPixels, calculateEffectiveResolution, type DisplayProfile } from '@/types';
import PrecisionSlider from '@/components/common/PrecisionSlider';

const PROFILE_LOCALSTORAGE_KEY = 'neovle_display_profile_v1';

/**
 * Medium bug fix: validate that a parsed JSON object has the shape of a
 * DisplayProfile before allowing it into app state. Rejects partial objects
 * and completely wrong files without crashing the app.
 */
function validateProfileSchema(obj: unknown): obj is DisplayProfile {
  if (!obj || typeof obj !== 'object') return false;
  const p = obj as Record<string, unknown>;
  const requiredNumbers = ['pitchPixels', 'offsetX', 'angle', 'stretch', 'gamma', 'brightness', 'saturation', 'numViews', 'panelWidth', 'panelHeight', 'physicalWidthMm', 'lpi'];
  for (const field of requiredNumbers) {
    if (typeof p[field] !== 'number' || !isFinite(p[field] as number)) {
      console.warn(`[DisplayProfilePanel] Invalid profile: field '${field}' is not a finite number. Got:`, p[field]);
      return false;
    }
  }
  if (typeof p['name'] !== 'string' || !p['name']) {
    console.warn('[DisplayProfilePanel] Invalid profile: missing name string');
    return false;
  }
  const numViews = p['numViews'] as number;
  if (numViews < 2 || numViews > 6) {
    console.warn('[DisplayProfilePanel] Invalid profile: numViews out of range (2-6). Got:', numViews);
    return false;
  }
  const panelWidth = p['panelWidth'] as number;
  const panelHeight = p['panelHeight'] as number;
  if (panelWidth < 16 || panelHeight < 16) {
    console.warn('[DisplayProfilePanel] Invalid profile: panel resolution too small.');
    return false;
  }
  return true;
}


/** Preset display profiles. */
const PRESETS: Partial<DisplayProfile>[] = [
  {
    name: 'Samsung 55" 4K + 35 LPI',
    manufacturer: 'samsung',
    panelSize: 55,
    panelWidth: 3840,
    panelHeight: 2160,
    physicalWidthMm: 1218,
    lpi: 35,
  },
  {
    name: 'Samsung 55" 4K + 40 LPI',
    manufacturer: 'samsung',
    panelSize: 55,
    panelWidth: 3840,
    panelHeight: 2160,
    physicalWidthMm: 1218,
    lpi: 40,
  },
  {
    name: 'Generic 55" 2K + 35 LPI',
    manufacturer: 'generic',
    panelSize: 55,
    panelWidth: 1920,
    panelHeight: 1080,
    physicalWidthMm: 1218,
    lpi: 35,
  },
  {
    name: 'Generic 55" 4K + 25 LPI',
    manufacturer: 'generic',
    panelSize: 55,
    panelWidth: 3840,
    panelHeight: 2160,
    physicalWidthMm: 1218,
    lpi: 25,
  },
  {
    name: 'LG 65" 4K + 30 LPI',
    manufacturer: 'lg',
    panelSize: 65,
    panelWidth: 3840,
    panelHeight: 2160,
    physicalWidthMm: 1441,
    lpi: 30,
  },
  {
    name: 'Custom',
    manufacturer: 'custom',
    panelSize: 55,
    panelWidth: 3840,
    panelHeight: 2160,
    physicalWidthMm: 1218,
    lpi: 35,
  },
];

export default function DisplayProfilePanel() {
  const { state, dispatch } = useProject();
  const { profile } = state;
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Medium bug fix: restore profile from localStorage on first mount
  useEffect(() => {
    const saved = localStorage.getItem(PROFILE_LOCALSTORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (validateProfileSchema(parsed)) {
          dispatch({ type: 'SET_PROFILE', payload: parsed as DisplayProfile });
        }
      } catch {
        // Ignore corrupt saved data
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Medium bug fix: auto-save profile to localStorage on every change
  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_LOCALSTORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Quota exceeded or private browsing — silently ignore
    }
  }, [profile]);

  const calculatedPitch = useMemo(
    () => calculatePitchPixels(profile.lpi, profile.physicalWidthMm, profile.panelWidth),
    [profile.lpi, profile.physicalWidthMm, profile.panelWidth]
  );

  const effectiveRes = useMemo(
    () => calculateEffectiveResolution(profile.panelWidth, profile.pitchPixels, profile.numViews),
    [profile.panelWidth, profile.pitchPixels, profile.numViews]
  );

  const columnsPerLens = useMemo(
    () => profile.pitchPixels.toFixed(2),
    [profile.pitchPixels]
  );

  const handlePresetChange = (presetName: string) => {
    const preset = PRESETS.find((p) => p.name === presetName);
    if (!preset) return;
    const newPitch = calculatePitchPixels(
      preset.lpi!,
      preset.physicalWidthMm!,
      preset.panelWidth!
    );
    dispatch({
      type: 'UPDATE_PROFILE',
      payload: {
        ...preset,
        pitchPixels: newPitch,
      },
    });
  };

  const update = (updates: Partial<DisplayProfile>) => {
    dispatch({ type: 'UPDATE_PROFILE', payload: updates });
  };

  const saveProfile = () => {
    const json = JSON.stringify(profile, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.manufacturer}_${profile.panelSize}pol_${profile.panelWidth >= 3840 ? '4k' : '2k'}_${profile.lpi}lpi.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const loadProfile = () => {
    setLoadError(null);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          setLoadError(`Arquivo inválido: não é um JSON válido.`);
          return;
        }
        // Medium bug fix: schema validation before dispatching
        if (!validateProfileSchema(parsed)) {
          setLoadError(
            'Arquivo inválido: não parece ser um perfil de display do NEOVLE. ' +
            'Verifique se o arquivo foi exportado por esta aplicação.'
          );
          return;
        }
        dispatch({ type: 'SET_PROFILE', payload: parsed as DisplayProfile });
        setLoadError(null);
      } catch {
        setLoadError('Falha ao ler o arquivo.');
      }
    };
    input.click();
  };

  return (
    <div className="glass-panel animate-slide-up" style={{ animationDelay: '100ms' }}>
      <div className="panel-header" style={{ cursor: 'pointer' }} onClick={() => setIsCollapsed(!isCollapsed)}>
        <div className="panel-title">
          <Monitor size={14} />
          <span>Perfil do Display</span>
        </div>
        <div className="flex gap-1 items-center" onClick={(e) => e.stopPropagation()}>
          <button className="btn btn-ghost btn-sm tooltip" data-tooltip="Carregar perfil" onClick={loadProfile}>
            <FolderOpen size={14} />
          </button>
          <button className="btn btn-ghost btn-sm tooltip" data-tooltip="Salvar perfil" onClick={saveProfile}>
            <Save size={14} />
          </button>
          <button
            className="btn btn-ghost btn-sm tooltip"
            data-tooltip={isCollapsed ? "Expandir" : "Recolher"}
            onClick={() => setIsCollapsed(!isCollapsed)}
          >
            {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <div className="panel-body flex flex-col gap-3">
          {/* Load error message */}
          {loadError && (
            <div className="warning-banner error" style={{ fontSize: '0.75rem' }}>
              <span>{loadError}</span>
              <button
                className="btn btn-ghost btn-sm"
                style={{ marginLeft: 'auto', padding: '2px 4px' }}
                onClick={() => setLoadError(null)}
              >×</button>
            </div>
          )}
          {/* Preset selector */}
          <div className="form-group">
            <label className="form-label">Preset</label>
            <select
              className="form-input"
              value={profile.name}
              onChange={(e) => handlePresetChange(e.target.value)}
            >
              {PRESETS.map((p) => (
                <option key={p.name} value={p.name}>{p.name}</option>
              ))}
            </select>
          </div>

          {/* Orientation & Layout */}
          <div style={{ borderTop: '1px solid var(--panel-border)', paddingTop: 'var(--space-3)', marginTop: 'var(--space-1)' }}>
            <div className="form-label" style={{ marginBottom: 'var(--space-2)' }}>Orientação & Layout</div>
            <div className="form-row form-row-3">
              <div className="form-group">
                <label className="form-label" style={{ fontSize: '0.7rem' }}>Tela</label>
                <select
                  className="form-input"
                  value={profile.orientation || 'landscape'}
                  onChange={(e) => {
                    const newOrient = e.target.value as 'landscape' | 'portrait';
                    const isLandscape = newOrient === 'landscape';
                    if ((isLandscape && profile.panelWidth < profile.panelHeight) || (!isLandscape && profile.panelWidth > profile.panelHeight)) {
                      const oldW = profile.panelWidth;
                      const oldH = profile.panelHeight;
                      const newW = oldH;
                      const newH = oldW;
                      const newPhysicalW = profile.physicalWidthMm * (newW / oldW);
                      const newPitch = calculatePitchPixels(profile.lpi, newPhysicalW, newW);
                      update({
                        orientation: newOrient,
                        panelWidth: newW,
                        panelHeight: newH,
                        physicalWidthMm: newPhysicalW,
                        pitchPixels: newPitch,
                      });
                    } else {
                      update({ orientation: newOrient });
                    }
                  }}
                >
                  <option value="landscape">Paisagem</option>
                  <option value="portrait">Retrato</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" style={{ fontSize: '0.7rem' }}>Lentes</label>
                <select
                  className="form-input"
                  value={profile.lensOrientation || 'vertical'}
                  onChange={(e) => update({ lensOrientation: e.target.value as 'vertical' | 'horizontal' })}
                >
                  <option value="vertical">Verticais</option>
                  <option value="horizontal">Horizontais</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" style={{ fontSize: '0.7rem' }}>Vídeo</label>
                <select
                  className="form-input"
                  value={profile.videoRotation ?? 0}
                  onChange={(e) => update({ videoRotation: Number(e.target.value) as 0 | 90 | 180 | 270 })}
                >
                  <option value={0}>0° (Normal)</option>
                  <option value={90}>90° Horário</option>
                  <option value={270}>90° Anti-horário</option>
                  <option value={180}>180°</option>
                </select>
              </div>
            </div>
          </div>

        {/* Panel specs */}
        <div className="form-row form-row-3">
          <div className="form-group">
            <label className="form-label">Resolução X (px)</label>
            <input
              id="profile-panel-width"
              type="number"
              className="form-input"
              min={16}
              max={7680}
              step={1}
              value={profile.panelWidth}
              onChange={(e) => {
                const w = Math.max(16, Math.min(7680, Math.round(Number(e.target.value) || 16)));
                const pitch = calculatePitchPixels(profile.lpi, profile.physicalWidthMm, w);
                update({ panelWidth: w, pitchPixels: pitch });
              }}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Resolução Y (px)</label>
            <input
              id="profile-panel-height"
              type="number"
              className="form-input"
              min={16}
              max={4320}
              step={1}
              value={profile.panelHeight}
              onChange={(e) => {
                const h = Math.max(16, Math.min(4320, Math.round(Number(e.target.value) || 16)));
                update({ panelHeight: h });
              }}
            />
          </div>
          <div className="form-group">
            <label className="form-label">LPI</label>
            <input
              id="profile-lpi"
              type="number"
              className="form-input"
              min={1}
              max={300}
              step={0.5}
              value={profile.lpi}
              onChange={(e) => {
                const lpi = Math.max(1, Math.min(300, Number(e.target.value) || 1));
                const pitch = calculatePitchPixels(lpi, profile.physicalWidthMm, profile.panelWidth);
                update({ lpi, pitchPixels: pitch });
              }}
            />
          </div>
        </div>

        <div className="form-row form-row-2">
          <div className="form-group">
            <label className="form-label">Largura física (mm)</label>
            <input
              id="profile-physical-width"
              type="number"
              className="form-input"
              min={100}
              max={10000}
              step={1}
              value={profile.physicalWidthMm}
              onChange={(e) => {
                const w = Math.max(100, Math.min(10000, Number(e.target.value) || 100));
                const pitch = calculatePitchPixels(profile.lpi, w, profile.panelWidth);
                update({ physicalWidthMm: w, pitchPixels: pitch });
              }}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Nº de vistas</label>
            <select
              className="form-input"
              value={profile.numViews}
              onChange={(e) => update({ numViews: Number(e.target.value) })}
            >
              {[2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>{n} vistas</option>
              ))}
            </select>
          </div>
        </div>

        {/* Calculated info */}
        <div
          style={{
            background: 'var(--accent-primary-dim)',
            border: '1px solid rgba(99, 102, 241, 0.15)',
            borderRadius: 'var(--radius-md)',
            padding: 'var(--space-3)',
            fontSize: '0.75rem',
            fontFamily: 'var(--font-mono)',
            display: 'grid',
            gap: 'var(--space-1)',
          }}
        >
          <div className="flex justify-between">
            <span style={{ color: 'var(--fg-muted)' }}>Pitch (px/lente):</span>
            <span style={{ color: 'var(--accent-primary-hover)' }}>{columnsPerLens} px</span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: 'var(--fg-muted)' }}>Pitch calculado:</span>
            <span style={{ color: 'var(--fg-secondary)' }}>{calculatedPitch.toFixed(4)} px</span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: 'var(--fg-muted)' }}>Resolução efetiva/vista:</span>
            <span style={{ color: 'var(--accent-green)' }}>{effectiveRes} px</span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: 'var(--fg-muted)' }}>Colunas/lente/vista:</span>
            <span style={{ color: 'var(--fg-secondary)' }}>{(profile.pitchPixels / profile.numViews).toFixed(2)}</span>
          </div>
        </div>

        {/* Override pitch manually */}
        <PrecisionSlider
          label="Pitch override (px)"
          value={profile.pitchPixels}
          min={0.5}
          max={100}
          step={0.01}
          unit=" px"
          onChange={(v) => update({ pitchPixels: v })}
        />
      </div>
      )}
    </div>
  );
}
