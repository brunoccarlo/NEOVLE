'use client';

import React, { useCallback, useState } from 'react';
import { Trash2, Film, Image as ImageIcon, ChevronUp, ChevronDown } from 'lucide-react';
import { useProject, generateId } from '@/store';
import { VIEW_COLORS, VIEW_LABELS, MAX_VIEWS, type VideoView, type LenticularImage } from '@/types';
import DropZone from '@/components/common/DropZone';
import { useToast } from '@/components/common/Toast';
import { uploadFileToR2 } from '@/lib/upload';

export default function ViewsPanel() {
  const { state, dispatch } = useProject();
  const { toast } = useToast();
  const isVideoMode = state.mode === 'video';
  const [isCollapsed, setIsCollapsed] = useState(false);


  // --- Reorder ---

  const moveItem = useCallback((idx: number, direction: 'up' | 'down') => {
    const items = isVideoMode ? state.views : state.images;
    const count = items.length;
    const newIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (newIdx < 0 || newIdx >= count) return;
    
    const newItems = [...items];
    const temp = newItems[idx];
    newItems[idx] = newItems[newIdx];
    newItems[newIdx] = temp;
    
    const updatedItems = newItems.map((item, i) => ({
      ...item,
      order: i
    }));
    
    if (isVideoMode) {
      dispatch({ type: 'REORDER_VIEWS', payload: updatedItems as VideoView[] });
    } else {
      dispatch({ type: 'REORDER_IMAGES', payload: updatedItems as LenticularImage[] });
    }
  }, [state.views, state.images, isVideoMode, dispatch]);

  // --- Video Mode ---

  const handleVideoFiles = useCallback(async (files: File[]) => {
    const remaining = MAX_VIEWS - state.views.length;
    const toAdd = files.slice(0, remaining);

    for (const file of toAdd) {
      // ── Sanitização: verificar tipo de arquivo ──
      if (!file.type.startsWith('video/') && file.type !== '') {
        toast.warning(
          'Arquivo ignorado',
          `"${file.name}" não parece ser um vídeo. Tipo detectado: ${file.type || 'desconhecido'}`
        );
        continue;
      }
      if (file.size === 0) {
        toast.error('Arquivo inválido', `"${file.name}" está vazio (0 bytes).`);
        continue;
      }

      const video = document.createElement('video');
      video.preload = 'metadata';
      const url = URL.createObjectURL(file);

      const result = await new Promise<'ok' | 'error'>((resolve) => {
        // ── Timeout de segurança (30s) ──
        const timeout = setTimeout(() => {
          resolve('error');
        }, 30_000);

        video.onerror = () => {
          clearTimeout(timeout);
          // Mapear MediaError.code para mensagem amigável
          const mediaErr = video.error;
          let msg = `Não foi possível carregar "${file.name}".`;
          if (mediaErr) {
            switch (mediaErr.code) {
              case MediaError.MEDIA_ERR_ABORTED:
                msg = `Carregamento de "${file.name}" interrompido.`;
                break;
              case MediaError.MEDIA_ERR_NETWORK:
                msg = `Erro de rede ao carregar "${file.name}". Tente novamente.`;
                break;
              case MediaError.MEDIA_ERR_DECODE:
                msg = `"${file.name}" está corrompido, protegido por DRM ou tem um codec incompatível com este browser.`;
                break;
              case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
                msg = `Codec não suportado em "${file.name}". Converta para H.264 MP4 e tente novamente.`;
                break;
            }
          }
          toast.error('Vídeo não carregado', msg, 0 /* sticky */);
          URL.revokeObjectURL(url);
          resolve('error');
        };

        video.onloadedmetadata = () => {
          clearTimeout(timeout);

          // ── Sanitização: verificar que tem track de vídeo ──
          if (video.videoWidth === 0 || video.videoHeight === 0) {
            toast.error(
              'Arquivo sem track de vídeo',
              `"${file.name}" não contém um stream de vídeo válido (pode ser só áudio).`
            );
            URL.revokeObjectURL(url);
            resolve('error');
            return;
          }

          if (!isFinite(video.duration) || video.duration <= 0) {
            toast.error(
              'Duração inválida',
              `"${file.name}" tem duração inválida. O arquivo pode estar truncado.`
            );
            URL.revokeObjectURL(url);
            resolve('error');
            return;
          }

          // Generate thumbnail
          video.currentTime = Math.min(0.1, video.duration * 0.05);
          video.onseeked = () => {
            const thumbCanvas = document.createElement('canvas');
            thumbCanvas.width = 160;
            thumbCanvas.height = 90;
            const tCtx = thumbCanvas.getContext('2d');
            if (tCtx) {
              tCtx.drawImage(video, 0, 0, 160, 90);
            }
            const thumbnailUrl = thumbCanvas.toDataURL('image/jpeg', 0.7);

            const viewId = generateId();
            const view: VideoView = {
              id: viewId,
              file,
              name: file.name,
              previewUrl: url,
              thumbnailUrl,
              duration: video.duration,
              frameRate: 30, // Default; actual detection requires MediaStream
              width: video.videoWidth,
              height: video.videoHeight,
              frameCount: Math.round(video.duration * 30),
              order: state.views.length,
              trimStart: 0,
              trimEnd: video.duration,
              exposure: 0,
              contrast: 100,
              saturation: 100,
            };

            dispatch({ type: 'ADD_VIEW', payload: view });

            // Start background upload to R2
            uploadFileToR2(file)
              .then(({ fileUrl, key }) => {
                dispatch({
                  type: 'UPDATE_VIEW',
                  payload: {
                    id: viewId,
                    updates: { storageUrl: fileUrl, storageKey: key },
                  },
                });
              })
              .catch((err) => {
                console.error('Failed to upload video to R2:', err);
                toast.error('Erro de salvamento', `Não foi possível salvar vídeo "${file.name}" na nuvem.`);
              });

            resolve('ok');
          };
        };

        video.src = url;
      });

      // Continue to next file regardless of result
      void result;
    }
  }, [state.views.length, dispatch, toast]);


  const removeView = useCallback((id: string) => {
    const view = state.views.find(v => v.id === id);
    if (view) URL.revokeObjectURL(view.previewUrl);
    dispatch({ type: 'REMOVE_VIEW', payload: id });
  }, [state.views, dispatch]);

  // --- Image Mode ---

  const handleImageFiles = useCallback((files: File[]) => {
    files.forEach((file, i) => {
      const imgId = generateId();
      const img: LenticularImage = {
        id: imgId,
        file,
        name: file.name,
        previewUrl: URL.createObjectURL(file),
        exposure: 0,
        contrast: 100,
        saturation: 100,
        sharpness: 0,
        order: state.images.length + i,
      };
      dispatch({ type: 'ADD_IMAGES', payload: [img] });

      // Start background upload to R2
      uploadFileToR2(file)
        .then(({ fileUrl, key }) => {
          dispatch({
            type: 'UPDATE_IMAGE',
            payload: {
              id: imgId,
              updates: { storageUrl: fileUrl, storageKey: key },
            },
          });
        })
        .catch((err) => {
          console.error('Failed to upload image to R2:', err);
          toast.error('Erro de salvamento', `Não foi possível salvar imagem "${file.name}" na nuvem.`);
        });
    });
  }, [state.images.length, dispatch, toast]);

  const removeImage = useCallback((id: string) => {
    const img = state.images.find(i => i.id === id);
    if (img) URL.revokeObjectURL(img.previewUrl);
    dispatch({ type: 'REMOVE_IMAGE', payload: id });
  }, [state.images, dispatch]);

  // --- Render ---

  const items = isVideoMode ? state.views : state.images;
  const count = items.length;
  const maxItems = isVideoMode ? MAX_VIEWS : 12;
  const canAdd = count < maxItems;

  return (
    <div className="glass-panel animate-slide-up">
      <div className="panel-header" style={{ cursor: 'pointer' }} onClick={() => setIsCollapsed(!isCollapsed)}>
        <div className="panel-title">
          {isVideoMode ? <Film size={14} /> : <ImageIcon size={14} />}
          <span>{isVideoMode ? 'Vistas de Vídeo' : 'Imagens'}</span>
          <span className="badge badge-primary">{count}/{isVideoMode ? MAX_VIEWS : '∞'}</span>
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
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {/* Item list */}
        {items.length > 0 && (
          <div className="flex flex-col gap-2" style={{ maxHeight: isVideoMode ? 300 : 400, overflowY: 'auto' }}>
            {isVideoMode
              ? state.views.map((view, idx) => (
                  <div key={view.id} className="view-card animate-slide-in-left" style={{ animationDelay: `${idx * 50}ms`, paddingLeft: 'var(--space-4)' }}>
                    <div
                      className="view-card-indicator"
                      style={{ background: VIEW_COLORS[idx] || VIEW_COLORS[0] }}
                    />
                    <img
                      src={view.thumbnailUrl}
                      alt={`Vista ${VIEW_LABELS[idx]}`}
                      className="view-card-thumbnail"
                    />
                    <div className="view-card-info">
                      <span className="view-card-name">
                        Vista {VIEW_LABELS[idx]} — {view.name}
                      </span>
                      <span className="view-card-meta">
                        {view.width}×{view.height} · {view.duration.toFixed(1)}s · {view.frameRate}fps
                      </span>
                    </div>
                    <div className="view-card-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        className="btn-icon btn-ghost"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, 'up')}
                        title="Mover para cima"
                        style={{ padding: '4px' }}
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        className="btn-icon btn-ghost"
                        disabled={idx === count - 1}
                        onClick={() => moveItem(idx, 'down')}
                        title="Mover para baixo"
                        style={{ padding: '4px' }}
                      >
                        <ChevronDown size={14} />
                      </button>
                      <button className="btn-icon btn-danger" onClick={() => removeView(view.id)} style={{ padding: '4px' }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              : state.images.map((img, idx) => (
                  <div key={img.id} className="view-card animate-slide-in-left" style={{ animationDelay: `${idx * 50}ms`, paddingLeft: 'var(--space-4)' }}>
                    <div
                      className="view-card-indicator"
                      style={{ background: VIEW_COLORS[idx % VIEW_COLORS.length] }}
                    />
                    <img
                      src={img.previewUrl}
                      alt={`Imagem ${idx + 1}`}
                      className="view-card-thumbnail"
                    />
                    <div className="view-card-info">
                      <span className="view-card-name">
                        Vista {VIEW_LABELS[idx] || idx + 1} — {img.name}
                      </span>
                    </div>
                    <div className="view-card-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        className="btn-icon btn-ghost"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, 'up')}
                        title="Mover para cima"
                        style={{ padding: '4px' }}
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        className="btn-icon btn-ghost"
                        disabled={idx === count - 1}
                        onClick={() => moveItem(idx, 'down')}
                        title="Mover para baixo"
                        style={{ padding: '4px' }}
                      >
                        <ChevronDown size={14} />
                      </button>
                      <button className="btn-icon btn-danger" onClick={() => removeImage(img.id)} style={{ padding: '4px' }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
            }
          </div>
        )}

        {/* Drop zone */}
        {canAdd && (
          <DropZone
            accept={isVideoMode ? 'video/mp4,video/webm,video/quicktime,video/*' : 'image/*'}
            multiple
            maxFiles={isVideoMode ? MAX_VIEWS - count : undefined}
            onFiles={isVideoMode ? handleVideoFiles : handleImageFiles}
            label={
              count === 0
                ? `Adicione ${isVideoMode ? 'vídeos' : 'imagens'} para as vistas`
                : `Adicionar mais ${isVideoMode ? 'vídeos' : 'imagens'}`
            }
            hint={
              isVideoMode
                ? `MP4, WebM, MOV · Até ${MAX_VIEWS} vistas · Mesmo framerate recomendado`
                : 'PNG, JPG, TIFF · Múltiplas imagens'
            }
          />
        )}
      </div>
      )}
    </div>
  );
}
