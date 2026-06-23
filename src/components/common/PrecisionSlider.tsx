'use client';

import React from 'react';

interface PrecisionSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (value: number) => void;
  formatValue?: (value: number) => string;
}

export default function PrecisionSlider({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
  formatValue,
}: PrecisionSliderProps) {
  const displayValue = formatValue ? formatValue(value) : `${value}${unit}`;

  return (
    <div className="precision-slider">
      <div className="precision-slider-header">
        <label className="form-label">{label}</label>
        <span className="precision-slider-value">{displayValue}</span>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
        />
        <input
          type="number"
          className="form-input"
          style={{ width: 70, textAlign: 'right', padding: '2px 6px', fontSize: '0.78rem', fontFamily: 'var(--font-mono)' }}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            if (!isNaN(v) && v >= min && v <= max) onChange(v);
          }}
        />
      </div>
    </div>
  );
}
