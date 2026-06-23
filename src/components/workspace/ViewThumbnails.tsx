'use client';

import React from 'react';
import { useProject } from '@/store';
import { VIEW_COLORS, VIEW_LABELS } from '@/types';

export default function ViewThumbnails() {
  const { state, dispatch } = useProject();
  const { mode, views, images, showSingleView } = state;

  const items = mode === 'video' ? views : images;
  if (items.length < 2) return null;

  return (
    <div className="view-thumbnails">
      {items.map((item, i) => {
        const isActive = showSingleView === i;
        const thumbnailSrc = mode === 'video'
          ? (item as typeof views[0]).thumbnailUrl
          : (item as typeof images[0]).previewUrl;

        return (
          <button
            key={item.id}
            className={`view-thumb ${isActive ? 'active' : ''}`}
            style={{
              borderColor: isActive ? VIEW_COLORS[i] : 'transparent',
            }}
            onClick={() =>
              dispatch({
                type: 'SET_SHOW_SINGLE_VIEW',
                payload: isActive ? -1 : i,
              })
            }
          >
            <img
              src={thumbnailSrc}
              alt={`Vista ${VIEW_LABELS[i]}`}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
            <div
              className="view-thumb-label"
              style={{ background: VIEW_COLORS[i] }}
            >
              {VIEW_LABELS[i]}
            </div>
          </button>
        );
      })}
    </div>
  );
}
