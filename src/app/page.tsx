'use client';

import React from 'react';
import { Film, ImageIcon, Zap } from 'lucide-react';
import { ProjectProvider, useProject } from '@/store';
import type { AppMode } from '@/types';

import ViewsPanel from '@/components/sidebar/ViewsPanel';
import DisplayProfilePanel from '@/components/sidebar/DisplayProfilePanel';
import CalibrationPanel from '@/components/sidebar/CalibrationPanel';
import ExportPanel from '@/components/sidebar/ExportPanel';
import SyncPanel from '@/components/sidebar/SyncPanel';

import VideoPreview from '@/components/workspace/VideoPreview';
import Timeline from '@/components/workspace/Timeline';
import ViewThumbnails from '@/components/workspace/ViewThumbnails';

function AppContent() {
  const { state, dispatch } = useProject();
  const { mode, views, images, profile } = state;

  const setMode = (m: AppMode) => dispatch({ type: 'SET_MODE', payload: m });

  const viewCount = mode === 'video' ? views.length : images.length;

  return (
    <div className="app-shell">
      {/* ============== SIDEBAR ============== */}
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="flex items-center justify-between">
            <div>
              <div className="logo">NEOVLE</div>
              <div className="logo-sub">Lenticular Video Production</div>
            </div>
            <div className="badge badge-primary">
              <Zap size={10} />
              v2.0
            </div>
          </div>

          {/* Mode switcher */}
          <div className="mode-switcher" style={{ marginTop: 'var(--space-3)' }}>
            <button
              className={`mode-btn ${mode === 'video' ? 'active' : ''}`}
              onClick={() => setMode('video')}
            >
              <Film size={14} />
              Vídeo
            </button>
            <button
              className={`mode-btn ${mode === 'image' ? 'active' : ''}`}
              onClick={() => setMode('image')}
            >
              <ImageIcon size={14} />
              Imagem
            </button>
          </div>
        </div>

        <div className="sidebar-content">
          <ViewsPanel />
          {mode === 'video' && views.length >= 2 && <SyncPanel />}
          <DisplayProfilePanel />
          <CalibrationPanel />
          <ExportPanel />
        </div>
      </aside>

      {/* ============== MAIN AREA ============== */}
      <main className="main-area">
        {/* Header bar */}
        <header className="main-header">
          <div className="flex items-center gap-3">
            <h1 style={{ fontSize: '0.95rem', fontWeight: 600 }}>
              {mode === 'video' ? 'Preview de Vídeo Lenticular' : 'Preview de Imagem Lenticular'}
            </h1>
            {viewCount > 0 && (
              <span className="badge badge-green">
                {viewCount} vista{viewCount !== 1 ? 's' : ''} · {profile.numViews} entrelaçada{profile.numViews !== 1 ? 's' : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <ViewThumbnails />
          </div>
        </header>

        {/* WebGL Preview Canvas */}
        <VideoPreview />

        {/* Timeline (video mode only) */}
        <Timeline />
      </main>
    </div>
  );
}

export default function Home() {
  return (
    <ProjectProvider>
      <AppContent />
    </ProjectProvider>
  );
}
