import React from 'react';

interface ProgressiveSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  valueDisplay?: string;
  onChange: (value: number) => void;
  minLabel?: string;
  maxLabel?: string;
  disabled?: boolean;
}

export const ProgressiveSlider: React.FC<ProgressiveSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  valueDisplay,
  onChange,
  minLabel,
  maxLabel,
  disabled = false,
}) => {
  const clamped = Math.max(min, Math.min(max, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  return (
    <div className={`space-y-1.5 ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <label className="text-[13px] font-semibold text-slate-900 leading-tight">
          {label}
        </label>
        <span className="font-mono-num text-[13px] font-semibold text-emerald-700 whitespace-nowrap shrink-0">
          {valueDisplay ?? `${value}${unit ? ` ${unit}` : ''}`}
        </span>
      </div>
      <div className="relative flex items-center py-1">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={clamped}
          disabled={disabled}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          style={{ '--slider-progress': `${pct.toFixed(2)}%` } as React.CSSProperties}
          className="progressive-slider"
          aria-label={label}
        />
      </div>
      {(minLabel || maxLabel) && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono-num">
          <span>{minLabel}</span>
          <span>{maxLabel}</span>
        </div>
      )}
    </div>
  );
};
