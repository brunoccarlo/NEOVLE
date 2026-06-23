'use client';

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Maximize, Minimize, Layers, Clapperboard, Monitor, Zap } from 'lucide-react';
import { useProject } from '@/store';
import { LenticularRenderer, TestPatternGenerator } from '@/webgl';
import type { PatternMode } from '@/webgl';
import { useToast } from '@/components/common/Toast';

/** Maps our app's test pattern names to TestPatternGenerator's PatternMode */
const PATTERN_MODE_MAP: Record<string, PatternMode> = {
  'view-grid': 'viewgrid',
  'vertical-lines': 'verticallines',
  'diagonal-gradient': 'diagonalgradient',
  'checkerboard': 'checkerboard',
};

/** Preview quality presets */
const PREVIEW_QUALITY = {
  fast: { scale: 0.25, maxFps: 15, label: 'Rápido' },
  balanced: { scale: 0.5, maxFps: 24, label: 'Balanceado' },
  quality: { scale: 1.0, maxFps: 30, label: 'Qualidade' },
} as const;

type PreviewQuality = keyof typeof PREVIEW_QUALITY;

export default function VideoPreview() {
  const { state } = useProject();
  const { toast } = useToast();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<LenticularRenderer | null>(null);
  const videoElementsRef = useRef<HTMLVideoElement[]>([]);
  const animFrameRef = useRef<number>(0);
  const lastRenderTimeRef = useRef<number>(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [previewQuality, setPreviewQuality] = useState<PreviewQuality>('balanced');
  const wrapperRef = useRef<HTMLDivElement>(null);

  // This counter increments whenever the renderer is (re-)created,
  // forcing all effects that depend on it to re-run.
  const [rendererVersion, setRendererVersion] = useState(0);

  const { profile, views, images, mode, showSingleView, activeTestPattern, isPlaying, currentFrame } = state;

  const hasContent = mode === 'video'
    ? views.length >= 2 || !!activeTestPattern
    : images.length >= 2 || !!activeTestPattern;

  // ─── Callback ref: init renderer when canvas appears in the DOM ───
  const initRenderer = useCallback((canvas: HTMLCanvasElement | null) => {
    canvasRef.current = canvas;

    // Dispose previous renderer if canvas changed
    if (rendererRef.current) {
      rendererRef.current.dispose();
      rendererRef.current = null;
    }

    if (!canvas) return;

    try {
      const renderer = new LenticularRenderer(canvas);
      renderer.init();
      rendererRef.current = renderer;
      // Bump version to trigger effects
      setRendererVersion((v) => v + 1);
      console.log('[VideoPreview] Renderer initialized on canvas', canvas.width, canvas.height);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[VideoPreview] Failed to initialize WebGL renderer:', err);
      toast.error(
        'WebGL não disponível',
        `Não foi possível inicializar o renderer. ${msg}. ` +
        'Verifique se seu browser suporta WebGL2 e se a GPU não está bloqueada.',
        0 /* sticky */
      );
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (rendererRef.current) {
        rendererRef.current.dispose();
        rendererRef.current = null;
      }
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, []);

  // ─── Upload video texture when a <video> element fires onLoadedData ───
  const handleVideoLoaded = useCallback((index: number, video: HTMLVideoElement) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    try {
      const viewCount = videoElementsRef.current.filter(Boolean).length;
      if (viewCount > 0) renderer.createTextures(viewCount);
      renderer.updateViewTexture(index, video);
      renderer.render();
      console.log(`[VideoPreview] View ${index} texture uploaded (${video.videoWidth}×${video.videoHeight})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[VideoPreview] Error uploading texture for view ${index}:`, err);
      toast.error(
        `Erro ao carregar Vista ${index + 1}`,
        msg,
        6000
      );
    }
  }, []);

  // ─── Set uniforms whenever profile/renderer changes ───
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    // Map string interpolation mode to integer for the shader
    const interpolationInt =
      profile.interpolation === 'bicubic' ? 2 :
      profile.interpolation === 'nearest' ? 0 : 1;

    renderer.setUniforms({
      pitch: profile.pitchPixels,
      offset: profile.offsetX,
      angle: (profile.angle * Math.PI) / 180,
      numViews: profile.numViews,
      stretch: profile.stretch,
      gamma: profile.gamma,
      brightness: profile.brightness,
      saturation: profile.saturation,
      showSingleView: showSingleView,
      lensOrientation: profile.lensOrientation === 'horizontal' ? 1 : 0,
      videoRotation: profile.videoRotation === 90 ? 1 : profile.videoRotation === 270 ? 2 : profile.videoRotation === 180 ? 3 : 0,
      interpolation: interpolationInt,
    });

    // Also sync the GPU sampler filter mode
    renderer.setFilterMode(
      profile.interpolation === 'nearest' ? 'nearest' :
      profile.interpolation === 'bicubic' ? 'bicubic' : 'bilinear'
    );

    if (!isPlaying) renderer.render();
  }, [profile, showSingleView, isPlaying, rendererVersion]);


  // ─── Create textures + re-upload frames when views change ───
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || activeTestPattern) return;

    if (mode === 'video' && views.length > 0) {
      renderer.createTextures(views.length);
      videoElementsRef.current.forEach((video, i) => {
        if (video && video.readyState >= 2) {
          renderer.updateViewTexture(i, video);
        }
      });
      renderer.render();
    }
  }, [views.length, mode, activeTestPattern, rendererVersion]);

  // ─── Re-render when preview quality changes (canvas dimensions update) ───
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    // The canvas width/height attributes are set via React props below.
    // After React updates them, we need to re-render so the WebGL viewport
    // matches the new drawing-buffer size.
    // Use a microtask to let React flush the DOM attribute changes first.
    queueMicrotask(() => {
      if (rendererRef.current) {
        // Re-upload textures since resizing clears the drawing buffer
        if (activeTestPattern) {
          const numViews = profile.numViews;
          const quality = PREVIEW_QUALITY[previewQuality];
          const width = Math.round(Math.min(profile.panelWidth, 1920) * quality.scale);
          const height = Math.round(Math.min(profile.panelHeight, 1080) * quality.scale);
          const testGen = new TestPatternGenerator({ width, height, numViews, pitch: profile.pitchPixels });
          rendererRef.current.createTextures(numViews);
          const patternMode = PATTERN_MODE_MAP[activeTestPattern] || 'viewgrid';
          const patternCanvases = testGen.generateAllViews(patternMode);
          patternCanvases.forEach((canvas, i) => {
            rendererRef.current!.updateViewTexture(i, canvas);
          });
        } else if (mode === 'image') {
          if (images.length >= 2) {
            rendererRef.current.createTextures(images.length);
            const loadPromises = images.map((img, i) => {
              return new Promise<void>((resolve) => {
                const imageEl = new Image();
                imageEl.onload = () => {
                  const w = Math.min(profile.panelWidth, 1920);
                  const h = Math.min(profile.panelHeight, 1080);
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
                  if (rendererRef.current) rendererRef.current.updateViewTexture(i, offCanvas);
                  resolve();
                };
                imageEl.src = img.previewUrl;
              });
            });
            Promise.all(loadPromises).then(() => {
              if (rendererRef.current) rendererRef.current.render();
            });
            return;
          }
        } else if (mode === 'video') {
          if (views.length > 0) {
            rendererRef.current.createTextures(views.length);
            videoElementsRef.current.forEach((video, i) => {
              if (video && video.readyState >= 2) {
                rendererRef.current!.updateViewTexture(i, video);
              }
            });
          }
        }
        rendererRef.current.render();
      }
    });
  }, [previewQuality, mode, activeTestPattern, images, views.length, profile, rendererVersion]);

  // ─── Handle test patterns ───
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !activeTestPattern) return;

    const numViews = profile.numViews;
    const quality = PREVIEW_QUALITY[previewQuality];
    const width = Math.round(Math.min(profile.panelWidth, 1920) * quality.scale);
    const height = Math.round(Math.min(profile.panelHeight, 1080) * quality.scale);

    const testGen = new TestPatternGenerator({ width, height, numViews, pitch: profile.pitchPixels });

    renderer.createTextures(numViews);

    const patternMode = PATTERN_MODE_MAP[activeTestPattern] || 'viewgrid';
    const patternCanvases = testGen.generateAllViews(patternMode);

    patternCanvases.forEach((canvas, i) => {
      renderer.updateViewTexture(i, canvas);
    });

    renderer.render();
  }, [activeTestPattern, profile, previewQuality, rendererVersion]);

  // ─── Render loop for video playback ───
  const renderLoop = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    const now = performance.now();
    const quality = PREVIEW_QUALITY[previewQuality];
    const minInterval = 1000 / quality.maxFps;

    if (now - lastRenderTimeRef.current < minInterval) {
      animFrameRef.current = requestAnimationFrame(renderLoop);
      return;
    }
    lastRenderTimeRef.current = now;

    const videos = videoElementsRef.current;
    if (mode === 'video' && videos.length > 0 && !activeTestPattern) {
      let anyReady = false;
      videos.forEach((video, i) => {
        if (video && video.readyState >= 2) {
          renderer.updateViewTexture(i, video);
          anyReady = true;
        }
      });
      if (anyReady) renderer.render();
    }

    animFrameRef.current = requestAnimationFrame(renderLoop);
  }, [mode, activeTestPattern, previewQuality]);

  // ─── Start/stop render loop ───
  useEffect(() => {
    if (isPlaying && mode === 'video' && views.length >= 2 && !activeTestPattern) {
      videoElementsRef.current.forEach((v) => { if (v) v.play().catch(() => {}); });
      animFrameRef.current = requestAnimationFrame(renderLoop);
    } else {
      videoElementsRef.current.forEach((v) => { if (v) v.pause(); });
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = 0;
      }
    }
    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = 0;
      }
    };
  }, [isPlaying, views.length, mode, activeTestPattern, renderLoop]);

  // ─── Image mode — render interlaced static image ───
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || mode !== 'image' || images.length < 2 || activeTestPattern) return;

    renderer.createTextures(images.length);

    const loadPromises = images.map((img, i) => {
      return new Promise<void>((resolve) => {
        const imageEl = new Image();
        imageEl.onload = () => {
          const w = Math.min(profile.panelWidth, 1920);
          const h = Math.min(profile.panelHeight, 1080);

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

    Promise.all(loadPromises).then(() => renderer.render());
  }, [images, mode, profile, activeTestPattern, rendererVersion]);

  // ─── Seek videos to specific frame when paused ───
  useEffect(() => {
    if (mode === 'video' && !isPlaying && views.length >= 2 && !activeTestPattern) {
      // Bug 4 fix: use actual fps from the first view instead of hardcoded 30
      const fps = views[0]?.frameRate || 30;
      const time = currentFrame / fps;
      const videos = videoElementsRef.current;

      let seekedCount = 0;
      const totalToSeek = videos.filter(Boolean).length;
      if (totalToSeek === 0) return;

      const onAllSeeked = () => {
        const renderer = rendererRef.current;
        if (renderer) {
          videos.forEach((v, i) => {
            if (v && v.readyState >= 2) renderer.updateViewTexture(i, v);
          });
          renderer.render();
        }
      };

      videos.forEach((v) => {
        if (!v) return;
        if (Math.abs(v.currentTime - time) < 0.02) {
          seekedCount++;
          if (seekedCount === totalToSeek) onAllSeeked();
          return;
        }
        const handler = () => {
          v.removeEventListener('seeked', handler);
          seekedCount++;
          if (seekedCount === totalToSeek) onAllSeeked();
        };
        v.addEventListener('seeked', handler);
        v.currentTime = time;
      });
    }
  }, [currentFrame, mode, isPlaying, views.length, activeTestPattern]);

  // ─── Fullscreen ───
  const toggleFullscreen = useCallback(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    if (!document.fullscreenElement) {
      wrapper.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const handleFSChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFSChange);
    return () => document.removeEventListener('fullscreenchange', handleFSChange);
  }, []);

  // ─── Compute preview canvas resolution ───
  const quality = PREVIEW_QUALITY[previewQuality];
  const previewWidth = Math.max(2, Math.round(profile.panelWidth * quality.scale));
  const previewHeight = Math.max(2, Math.round(profile.panelHeight * quality.scale));

  return (
    <div className="workspace-area" ref={wrapperRef} style={isFullscreen ? { background: '#000' } : undefined}>
      {!hasContent ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            {mode === 'video' ? <Clapperboard size={64} /> : <Layers size={64} />}
          </div>
          <div className="empty-state-title">
            {mode === 'video' ? 'Adicione pelo menos 2 vídeos' : 'Adicione pelo menos 2 imagens'}
          </div>
          <div className="empty-state-text">
            {mode === 'video'
              ? 'Carregue os vídeos das vistas (A, B, C...) na sidebar para iniciar o preview do entrelaçamento lenticular.'
              : 'Carregue as imagens das vistas na sidebar para gerar a imagem entrelaçada.'}
          </div>
        </div>
      ) : (
        <div className="preview-canvas-wrapper animate-fade-in">
          {/* Hidden video elements for frame extraction */}
          {mode === 'video' && views.map((view, i) => (
            <video
              key={view.id}
              ref={(el) => { if (el) videoElementsRef.current[i] = el; }}
              src={view.previewUrl}
              onLoadedData={(e) => {
                console.log(`[VideoPreview] Video ${i} loaded: ${e.currentTarget.videoWidth}×${e.currentTarget.videoHeight}`);
                handleVideoLoaded(i, e.currentTarget);
              }}
              playsInline
              muted
              loop
              preload="auto"
              style={{ position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none' }}
            />
          ))}

          {/* WebGL canvas */}
          <canvas
            ref={initRenderer}
            className="preview-canvas"
            width={previewWidth}
            height={previewHeight}
            style={{
              maxWidth: isFullscreen ? '100vw' : 'calc(100vw - var(--sidebar-width) - 4rem)',
              maxHeight: isFullscreen ? '100vh' : 'calc(100vh - var(--header-height) - var(--timeline-height) - 4rem)',
            }}
          />

          {/* Preview controls overlay */}
          <div className="preview-overlay">
            {/* Quality selector */}
            <div style={{
              display: 'flex', gap: '4px', background: 'rgba(0,0,0,0.6)',
              borderRadius: '8px', padding: '2px', backdropFilter: 'blur(8px)',
            }}>
              {(Object.keys(PREVIEW_QUALITY) as PreviewQuality[]).map((q) => (
                <button
                  key={q}
                  className={`btn btn-ghost btn-sm ${previewQuality === q ? 'btn-active' : ''}`}
                  onClick={() => setPreviewQuality(q)}
                  style={{
                    fontSize: '10px', padding: '2px 8px',
                    background: previewQuality === q ? 'rgba(99,102,241,0.6)' : 'transparent',
                    color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer',
                  }}
                  title={`${PREVIEW_QUALITY[q].label} (${Math.round(PREVIEW_QUALITY[q].scale * 100)}% res, ${PREVIEW_QUALITY[q].maxFps}fps)`}
                >
                  {q === 'fast' && <Zap size={10} />}
                  {q === 'balanced' && <Monitor size={10} />}
                  {q === 'quality' && <Maximize size={10} />}
                  <span style={{ marginLeft: '4px' }}>{PREVIEW_QUALITY[q].label}</span>
                </button>
              ))}
            </div>

            {activeTestPattern && (
              <span className="badge badge-amber">
                TESTE: {activeTestPattern.replace('-', ' ').toUpperCase()}
              </span>
            )}
            {showSingleView >= 0 && (
              <span className="badge badge-primary">
                VISTA {['A', 'B', 'C', 'D', 'E', 'F'][showSingleView]}
              </span>
            )}

            <span style={{
              fontSize: '10px', color: 'rgba(255,255,255,0.5)',
              background: 'rgba(0,0,0,0.4)', padding: '2px 6px', borderRadius: '4px',
            }}>
              {previewWidth}×{previewHeight} @ {quality.maxFps}fps
            </span>

            <button
              className="btn btn-ghost btn-icon"
              onClick={toggleFullscreen}
              style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)' }}
            >
              {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
