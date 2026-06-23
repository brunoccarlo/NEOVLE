'use client';

import React, { useCallback, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';

interface DropZoneProps {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  label?: string;
  hint?: string;
  maxFiles?: number;
  disabled?: boolean;
}

export default function DropZone({
  accept,
  multiple = true,
  onFiles,
  label = 'Arraste arquivos aqui ou clique para selecionar',
  hint,
  maxFiles,
  disabled = false,
}: DropZoneProps) {
  const [isDragActive, setIsDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled) setIsDragActive(true);
  }, [disabled]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    if (disabled) return;

    const files = Array.from(e.dataTransfer.files);
    const limited = maxFiles ? files.slice(0, maxFiles) : files;
    if (limited.length > 0) onFiles(limited);
  }, [disabled, maxFiles, onFiles]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files);
      const limited = maxFiles ? files.slice(0, maxFiles) : files;
      if (limited.length > 0) onFiles(limited);
    }
    // Reset input so same file can be selected again
    if (inputRef.current) inputRef.current.value = '';
  }, [maxFiles, onFiles]);

  return (
    <div
      className={`dropzone ${isDragActive ? 'active' : ''}`}
      style={{ opacity: disabled ? 0.5 : 1, pointerEvents: disabled ? 'none' : 'auto' }}
      onClick={() => inputRef.current?.click()}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <UploadCloud size={28} className="dropzone-icon" />
      <p className="dropzone-text">{label}</p>
      {hint && <p className="dropzone-hint">{hint}</p>}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={handleInputChange}
        style={{ display: 'none' }}
      />
    </div>
  );
}
