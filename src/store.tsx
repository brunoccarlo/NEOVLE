'use client';

import React, { createContext, useContext, useReducer, type ReactNode } from 'react';
import {
  type LenticularProject,
  type LenticularImage,
  type VideoView,
  type DisplayProfile,
  type ExportConfig,
  type SyncStrategy,
  type ProcessingProgress,
  type TestPatternMode,
  type AppMode,
  createDefaultProfile,
  createDefaultExportConfig,
} from '@/types';

// ============================================================
// Actions
// ============================================================

type Action =
  // Mode
  | { type: 'SET_MODE'; payload: AppMode }
  // Images (static mode)
  | { type: 'ADD_IMAGES'; payload: LenticularImage[] }
  | { type: 'REMOVE_IMAGE'; payload: string }
  | { type: 'UPDATE_IMAGE'; payload: { id: string; updates: Partial<LenticularImage> } }
  | { type: 'REORDER_IMAGES'; payload: LenticularImage[] }
  | { type: 'CLEAR_IMAGES' }
  // Video views
  | { type: 'ADD_VIEW'; payload: VideoView }
  | { type: 'REMOVE_VIEW'; payload: string }
  | { type: 'UPDATE_VIEW'; payload: { id: string; updates: Partial<VideoView> } }
  | { type: 'REORDER_VIEWS'; payload: VideoView[] }
  | { type: 'CLEAR_VIEWS' }
  // Profile
  | { type: 'SET_PROFILE'; payload: DisplayProfile }
  | { type: 'UPDATE_PROFILE'; payload: Partial<DisplayProfile> }
  // Sync
  | { type: 'SET_SYNC_STRATEGY'; payload: SyncStrategy | null }
  // Export
  | { type: 'SET_EXPORT_CONFIG'; payload: Partial<ExportConfig> }
  // Processing
  | { type: 'SET_PROCESSING'; payload: boolean }
  | { type: 'SET_PROGRESS'; payload: ProcessingProgress | null }
  // Test patterns
  | { type: 'SET_TEST_PATTERN'; payload: TestPatternMode | null }
  // Playback
  | { type: 'SET_CURRENT_FRAME'; payload: number }
  | { type: 'SET_PLAYING'; payload: boolean }
  | { type: 'SET_SHOW_SINGLE_VIEW'; payload: number }
  // Profile management
  | { type: 'LOAD_PROJECT'; payload: Partial<LenticularProject> };

// ============================================================
// Initial State
// ============================================================

const initialState: LenticularProject = {
  mode: 'video',
  images: [],
  views: [],
  profile: createDefaultProfile(),
  syncStrategy: null,
  exportConfig: createDefaultExportConfig(),
  isProcessing: false,
  processingProgress: null,
  activeTestPattern: null,
  currentFrame: 0,
  isPlaying: false,
  showSingleView: -1,
};

// ============================================================
// Reducer
// ============================================================

function projectReducer(state: LenticularProject, action: Action): LenticularProject {
  switch (action.type) {
    // Mode
    case 'SET_MODE':
      return { ...state, mode: action.payload };

    // Images
    case 'ADD_IMAGES':
      return { ...state, images: [...state.images, ...action.payload] };
    case 'REMOVE_IMAGE':
      return {
        ...state,
        images: state.images.filter((img) => img.id !== action.payload),
      };
    case 'UPDATE_IMAGE':
      return {
        ...state,
        images: state.images.map((img) =>
          img.id === action.payload.id ? { ...img, ...action.payload.updates } : img
        ),
      };
    case 'REORDER_IMAGES':
      return { ...state, images: action.payload };
    case 'CLEAR_IMAGES':
      return { ...state, images: [] };

    // Views
    case 'ADD_VIEW':
      return { ...state, views: [...state.views, action.payload] };
    case 'REMOVE_VIEW':
      return {
        ...state,
        views: state.views.filter((v) => v.id !== action.payload),
      };
    case 'UPDATE_VIEW':
      return {
        ...state,
        views: state.views.map((v) =>
          v.id === action.payload.id ? { ...v, ...action.payload.updates } : v
        ),
      };
    case 'REORDER_VIEWS':
      return { ...state, views: action.payload };
    case 'CLEAR_VIEWS':
      return { ...state, views: [] };

    // Profile
    case 'SET_PROFILE':
      return { ...state, profile: action.payload };
    case 'UPDATE_PROFILE':
      return {
        ...state,
        profile: {
          ...state.profile,
          ...action.payload,
          updatedAt: new Date().toISOString(),
        },
      };

    // Sync
    case 'SET_SYNC_STRATEGY':
      return { ...state, syncStrategy: action.payload };

    // Export
    case 'SET_EXPORT_CONFIG':
      return {
        ...state,
        exportConfig: { ...state.exportConfig, ...action.payload },
      };

    // Processing
    case 'SET_PROCESSING':
      return { ...state, isProcessing: action.payload };
    case 'SET_PROGRESS':
      return { ...state, processingProgress: action.payload };

    // Test patterns
    case 'SET_TEST_PATTERN':
      return { ...state, activeTestPattern: action.payload };

    // Playback
    case 'SET_CURRENT_FRAME':
      return { ...state, currentFrame: action.payload };
    case 'SET_PLAYING':
      return { ...state, isPlaying: action.payload };
    case 'SET_SHOW_SINGLE_VIEW':
      return { ...state, showSingleView: action.payload };

    // Load
    case 'LOAD_PROJECT':
      return { ...state, ...action.payload };

    default:
      return state;
  }
}

// ============================================================
// Context
// ============================================================

interface ProjectContextType {
  state: LenticularProject;
  dispatch: React.Dispatch<Action>;
}

const ProjectContext = createContext<ProjectContextType | null>(null);

// ============================================================
// Provider
// ============================================================

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(projectReducer, initialState);

  return (
    <ProjectContext.Provider value={{ state, dispatch }}>
      {children}
    </ProjectContext.Provider>
  );
}

// ============================================================
// Hook
// ============================================================

export function useProject(): ProjectContextType {
  const context = useContext(ProjectContext);
  if (!context) {
    throw new Error('useProject must be used within a ProjectProvider');
  }
  return context;
}

// ============================================================
// Action Helpers
// ============================================================

export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}
