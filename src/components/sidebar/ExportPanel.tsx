'use client';

import React, { useMemo, useState } from 'react';
import { Download, AlertTriangle, HardDrive, Cpu, FolderArchive, ChevronDown, ChevronUp, WifiOff } from 'lucide-react';
import { useProject } from '@/store';
import { EXPORT_QUALITY_WARNINGS, type ExportMethod, type ExportCodec } from '@/types';
import ProgressBar, { formatETA } from '@/components/common/ProgressBar';
import { VideoDecoder, SyncProcessor, InterlaceProcessor, VideoEncoder } from '@/pipeline';
import { LenticularRenderer } from '@/webgl/LenticularRenderer';
import { useToast } from '@/components/common/Toast';

const EXPORT_OPTIONS: {
  method: ExportMethod;
  icon: React.ReactNode;
  title: string;
  desc: string;
  codecs: { value: ExportCodec; label: string }[];
}[] = [
  {
    method: 'webcodecs',
    icon: <Cpu size={16} />,
    title: 'WebCodecs (Browser)',
    desc: 'Encoding nativo do browser. Rápido, com muxer MP4/WebM.',
    codecs: [
      { value: 'h264', label: 'H.264 (MP4)' },
      { value: 'vp9',  label: 'VP9 (WebM)'  },
    ],
  },
  {
    method: 'ffmpeg-wasm',
    icon: <HardDrive size={16} />,
    title: 'FFmpeg WASM (Browser)',
    desc: 'Codecs via WASM. Qualidade CRF ajustável. Mais lento.',
    codecs: [
      { value: 'h264', label: 'H.264 CRF 12 (MP4)' },
      { value: 'h265', label: 'H.265 CRF 12 (MP4)' },
      { value: 'vp9',  label: 'VP9 CRF 12 (WebM)'  },
    ],
  },
  {
    method: 'png-sequence',
    icon: <FolderArchive size={16} />,
    title: 'PNG Sequence + Script',
    desc: 'Frames lossless + script FFmpeg (inclui ProRes, DNxHR, FFV1) para montar localmente.',
    codecs: [
      { value: 'png', label: 'PNG Lossless (ZIP)' },
    ],
  },
];

export default function ExportPanel() {
  const { state, dispatch } = useProject();
  const { toast } = useToast();
  const { exportConfig, isProcessing, processingProgress, mode, views, images, syncStrategy } = state;
  const [isCollapsed, setIsCollapsed] = useState(false);
  // Bug 6 fix: real AbortController so the cancel button actually stops the pipeline
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // ── Browser / feature detection (computed at render — client only) ─────────────
  const webCodecsAvailable = typeof globalThis.VideoEncoder !== 'undefined';
  const isSafariLike = typeof navigator !== 'undefined' &&
    /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

  const hasContent = mode === 'video' ? views.length >= 2 : images.length >= 2;

  const totalFrames = useMemo(() => {
    if (mode === 'video' && syncStrategy) {
      return syncStrategy.totalOutputFrames;
    }
    return 0;
  }, [mode, syncStrategy]);


  const selectedOption = EXPORT_OPTIONS.find((o) => o.method === exportConfig.method);

  const handleMethodChange = (method: ExportMethod) => {
    const option = EXPORT_OPTIONS.find((o) => o.method === method);
    const defaultCodec = option?.codecs[0]?.value || 'h264';
    const defaultQuality = method === 'webcodecs' ? 80 : 12;
    dispatch({
      type: 'SET_EXPORT_CONFIG',
      payload: { method, codec: defaultCodec, quality: defaultQuality },
    });
  };

  // ── Sanitize: enforce even integer dimensions (H.264 requirement) ────────────
  const sanitizeEvenInt = (v: number, min: number, max: number): number => {
    let n = Math.round(Math.max(min, Math.min(max, isFinite(v) ? v : min)));
    if (n % 2 !== 0) n = Math.max(min, n - 1); // round down to nearest even
    return n;
  };

  const handleDimensionChange = (field: 'width' | 'height', raw: string) => {
    const n = sanitizeEvenInt(Number(raw), 16, 8192);
    dispatch({ type: 'SET_EXPORT_CONFIG', payload: { [field]: n } });
  };

  const handleFpsChange = (raw: string) => {
    const n = Math.round(Math.max(1, Math.min(240, Number(raw) || 30)));
    dispatch({ type: 'SET_EXPORT_CONFIG', payload: { fps: n } });
  };

  const handleExport = async () => {
    if (!hasContent) return;

    // ── Input validation (medium bug fix) ──────────────────────────────────
    if (!exportConfig.width || !exportConfig.height || exportConfig.width < 16 || exportConfig.height < 16) {
      setExportError('Resolução de saída inválida. Mínimo: 16×16 pixels.');
      return;
    }
    if (!exportConfig.fps || exportConfig.fps < 1 || exportConfig.fps > 240) {
      setExportError('FPS inválido. Use um valor entre 1 e 240.');
      return;
    }
    setExportError(null);

    // ── Bug 6 fix: create new AbortController for this export ─────────────
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    dispatch({ type: 'SET_PROCESSING', payload: true });
    dispatch({ type: 'SET_PROGRESS', payload: null });
    try {
      let blob: Blob;

      if (mode === 'video') {
        if (!syncStrategy) throw new Error('Estratégia de sincronia não definida. Configure o SyncPanel antes de exportar.');

        // 1. Offscreen Renderer
        const canvas = new OffscreenCanvas(exportConfig.width, exportConfig.height);
        const renderer = new LenticularRenderer(canvas);
        renderer.init();
        renderer.setUniforms({
          pitch:          state.profile.pitchPixels,
          offset:         state.profile.offsetX,
          angle:          state.profile.angle * Math.PI / 180,
          numViews:       state.profile.numViews,
          stretch:        state.profile.stretch,
          gamma:          state.profile.gamma,
          brightness:     state.profile.brightness,
          saturation:     state.profile.saturation,
          showSingleView: -1,
          lensOrientation: state.profile.lensOrientation === 'horizontal' ? 1 : 0,
          videoRotation:  state.profile.videoRotation === 90 ? 1
                        : state.profile.videoRotation === 270 ? 2
                        : state.profile.videoRotation === 180 ? 3 : 0,
        });
        // Verify all files are loaded for local browser-based render
        if (views.some(v => !v.file)) {
          throw new Error('Algumas vistas estão sem arquivo local associado. Carregue os arquivos locais ou envie para processamento na nuvem.');
        }

        renderer.createTextures(views.length);

        // 2. Decoders
        const decoders = views.map(() => new VideoDecoder());
        try {
          await Promise.all(decoders.map((d, i) => d.load(views[i].file!)));

          // 3. Interlace Pipeline
          const syncProc = new SyncProcessor();
          const interlaceProc = new InterlaceProcessor(
            decoders,
            renderer as any,
            syncStrategy as any,
            syncProc
          );

          // Bug 6 fix: wire AbortController to cancel the interlace pipeline
          abortController.signal.addEventListener('abort', () => interlaceProc.cancel());

          // 4. Encoder — pass the AbortSignal for cooperative cancellation
          const encoder = new VideoEncoder();
          blob = await encoder.encode(
            interlaceProc.process((progress: any) =>
              dispatch({ type: 'SET_PROGRESS', payload: progress })
            ),
            exportConfig as any,
            undefined,
            abortController.signal
          );
        } finally {
          // Medium bug fix: always dispose decoders to free object URLs and video elements
          decoders.forEach(d => { try { d.dispose(); } catch { /* ignore */ } });
          renderer.dispose();
        }

      } else {
        // Image Mode
        const canvas = new OffscreenCanvas(exportConfig.width, exportConfig.height);
        const renderer = new LenticularRenderer(canvas);
        renderer.init();
        renderer.setUniforms({
          pitch: state.profile.pitchPixels,
          offset: state.profile.offsetX,
          angle: state.profile.angle * Math.PI / 180,
          numViews: state.profile.numViews,
          stretch: state.profile.stretch,
          gamma: state.profile.gamma,
          brightness: state.profile.brightness,
          saturation: state.profile.saturation,
          showSingleView: -1,
          lensOrientation: state.profile.lensOrientation === 'horizontal' ? 1 : 0,
          videoRotation: state.profile.videoRotation === 90 ? 1 : state.profile.videoRotation === 270 ? 2 : state.profile.videoRotation === 180 ? 3 : 0,
        });
        
        renderer.createTextures(images.length);
        
        const loadPromises = images.map((img, i) => {
          return new Promise<void>((resolve) => {
            const imageEl = new Image();
            imageEl.onload = () => {
              const w = exportConfig.width;
              const h = exportConfig.height;
              const offCanvas = document.createElement('canvas');
              offCanvas.width = w;
              offCanvas.height = h;
              const ctx = offCanvas.getContext('2d');
              if (ctx) {
                const brightness = 1 + (img.exposure / 100);
                ctx.filter = `brightness(${brightness}) contrast(${img.contrast}%) saturate(${img.saturation}%)`;
                const scale = Math.max(w / imageEl.width, h / imageEl.height);
                const x = (w - imageEl.width * scale) / 2;
                const y = (h - imageEl.height * scale) / 2;
                ctx.drawImage(imageEl, x, y, imageEl.width * scale, imageEl.height * scale);
              }
              renderer.updateViewTexture(i, offCanvas);
              resolve();
            };
            imageEl.src = img.previewUrl;
          });
        });
        
        await Promise.all(loadPromises);
        renderer.renderFrame();
        const frameData = renderer.readPixels();
        
        // Convert to Blob
        const outCanvas = document.createElement('canvas');
        outCanvas.width = exportConfig.width;
        outCanvas.height = exportConfig.height;
        const ctx = outCanvas.getContext('2d')!;
        ctx.putImageData(frameData, 0, 0);
        
        blob = await new Promise<Blob>((resolve, reject) => {
          outCanvas.toBlob((b) => {
            if (b) resolve(b);
            else reject(new Error('Falha ao gerar blob da imagem'));
          }, 'image/png');
        });
      }

      // Download
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `neovle_export.${exportConfig.method === 'png-sequence' ? 'zip' : (mode === 'image' ? 'png' : (exportConfig.codec === 'vp9' ? 'webm' : exportConfig.codec === 'prores' ? 'mov' : 'mp4'))}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        // Intentional cancellation — show a soft info toast (not an error)
        toast.info('Export cancelado', 'O processamento foi interrompido pelo usuário.');
      } else if (
        err instanceof Error &&
        (err.name === 'QuotaExceededError' || err.message.toLowerCase().includes('out of memory'))
      ) {
        toast.error(
          'Memória insuficiente',
          'O browser esgotou a memória durante o export. ' +
          'Reduza a resolução, a duração ou o número de vistas e tente novamente.',
          0 /* sticky */
        );
      } else if (err instanceof Error && err.message.includes('WebCodecs')) {
        toast.error(
          'WebCodecs não disponível',
          'Seu browser não suporta WebCodecs. Use Chrome 94+ ou Edge 94+. ' +
          'Alternativamente, use FFmpeg WASM ou PNG Sequence.',
          0
        );
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        setExportError(msg);
        console.error('[ExportPanel] Export failed:', err);
      }
    } finally {
      abortControllerRef.current = null;
      dispatch({ type: 'SET_PROCESSING', payload: false });
      dispatch({ type: 'SET_PROGRESS', payload: null });
    }
  };

  return (
    <div className="glass-panel animate-slide-up" style={{ animationDelay: '300ms' }}>
      <div className="panel-header" style={{ cursor: 'pointer' }} onClick={() => setIsCollapsed(!isCollapsed)}>
        <div className="panel-title">
          <Download size={14} />
          <span>Exportar</span>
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

        {/* ── Browser compatibility banner ── */}
        {!webCodecsAvailable && (
          <div className="warning-banner warn" style={{ fontSize: '0.75rem', gap: '0.4rem' }}>
            <WifiOff size={13} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>WebCodecs não disponível</strong> neste browser.
              {isSafariLike
                ? ' Safari tem suporte limitado — use Chrome ou Edge para H.264/VP9.'
                : ' Atualize seu browser para usar encoding nativo.'}
              {' '}PNG Sequence sempre disponível.
            </span>
          </div>
        )}

        {/* Export error message (replaces alert()) */}
        {exportError && (
          <div className="warning-banner error" style={{ fontSize: '0.78rem' }}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{exportError}</span>
            <button
              style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
              onClick={() => setExportError(null)}
              aria-label="Fechar erro"
            >×</button>
          </div>
        )}

        {/* Method selection */}
        <div className="flex flex-col gap-2">
          {EXPORT_OPTIONS.map((opt) => {
            const isWebCodecsOption = opt.method === 'webcodecs';
            const disabled = isWebCodecsOption && !webCodecsAvailable;
            return (
              <button
                key={opt.method}
                className={`export-option ${exportConfig.method === opt.method ? 'selected' : ''} ${disabled ? 'disabled' : ''}`}
                onClick={() => !disabled && handleMethodChange(opt.method)}
                disabled={disabled}
                title={disabled ? 'WebCodecs não suportado neste browser' : undefined}
                style={disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
              >
                <div className="flex items-center gap-2">
                  {opt.icon}
                  <span className="export-option-title">{opt.title}</span>
                  {disabled && <span style={{ fontSize: '0.65rem', color: 'var(--warning)' }}>Não suportado</span>}
                </div>
                <div className="export-option-desc">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {/* Quality warning */}
        <div className="warning-banner warn">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{EXPORT_QUALITY_WARNINGS[exportConfig.method]}</span>
        </div>

        {/* Codec selection */}
        {selectedOption && selectedOption.codecs.length > 1 && (
          <div className="form-group">
            <label className="form-label">Codec</label>
            <select
              className="form-input"
              value={exportConfig.codec}
              onChange={(e) =>
                dispatch({ type: 'SET_EXPORT_CONFIG', payload: { codec: e.target.value as ExportCodec } })
              }
            >
              {selectedOption.codecs.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>
        )}

        {/* Quality/CRF */}
        {exportConfig.method !== 'png-sequence' && (
          <div className="form-group">
            <div className="flex justify-between">
              <label className="form-label">
                {exportConfig.method === 'webcodecs' ? 'Qualidade' : 'CRF'}
              </label>
              <span className="precision-slider-value">{exportConfig.quality}</span>
            </div>
            <input
              type="range"
              min={0}
              max={exportConfig.method === 'webcodecs' ? 100 : 51}
              step={1}
              value={exportConfig.quality}
              onChange={(e) =>
                dispatch({ type: 'SET_EXPORT_CONFIG', payload: { quality: Number(e.target.value) } })
              }
            />
            <span className="form-hint">
              {exportConfig.method === 'webcodecs'
                ? 'Maior = melhor qualidade / maior tamanho'
                : 'Menor = melhor qualidade / maior tamanho. Recomendado: 10-14 para lenticular.'}
            </span>
          </div>
        )}

        {/* Output resolution */}
        <div className="form-row form-row-2">
          <div className="form-group">
            <label className="form-label">Largura (px)</label>
            <input
              id="export-width"
              type="number"
              className="form-input"
              min={16}
              max={8192}
              step={2}
              value={exportConfig.width}
              onChange={(e) => handleDimensionChange('width', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Altura (px)</label>
            <input
              id="export-height"
              type="number"
              className="form-input"
              min={16}
              max={8192}
              step={2}
              value={exportConfig.height}
              onChange={(e) => handleDimensionChange('height', e.target.value)}
            />
          </div>
        </div>
        <span className="form-hint" style={{ marginTop: '-0.5rem' }}>
          Mínimo 16px · Máximo 8192px · Deve ser número par (H.264)
        </span>

        {mode === 'video' && (
          <div className="form-group">
            <label className="form-label">FPS</label>
            <input
              id="export-fps"
              type="number"
              className="form-input"
              min={1}
              max={240}
              step={1}
              value={exportConfig.fps}
              onChange={(e) => handleFpsChange(e.target.value)}
            />
            <span className="form-hint">Entre 1 e 240 fps</span>
          </div>
        )}

        {/* Export button */}
        {isProcessing && processingProgress ? (
          <div className="flex flex-col gap-2">
            <ProgressBar
              percentage={processingProgress.percentage}
              label={processingProgress.message || 'Processando...'}
              eta={formatETA(processingProgress.estimatedRemainingMs)}
              framesInfo={`${processingProgress.currentFrame}/${processingProgress.totalFrames}`}
            />
            <button
              className="btn btn-danger btn-sm w-full"
              onClick={() => {
                // Bug 6 fix: actually cancel the running pipeline
                abortControllerRef.current?.abort();
              }}
            >
              Cancelar
            </button>
          </div>
        ) : (
          <button
            className="btn btn-success w-full"
            disabled={!hasContent || isProcessing}
            onClick={handleExport}
            style={{ padding: 'var(--space-3)', fontSize: '0.9rem' }}
          >
            <Download size={18} />
            {mode === 'video'
              ? `Exportar Vídeo${totalFrames > 0 ? ` (${totalFrames} frames)` : ''}`
              : 'Exportar Imagem'}
          </button>
        )}
      </div>
      )}
    </div>
  );
}
