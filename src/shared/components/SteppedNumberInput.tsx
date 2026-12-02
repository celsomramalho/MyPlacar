import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface SteppedNumberInputProps {
  value: number | string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  className?: string;
  onChange: (value: string) => void;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  placeholder?: string;
  'aria-label'?: string;
}

/** Campo numérico com controles de incremento visíveis em desktop e celular. */
export const SteppedNumberInput: React.FC<SteppedNumberInputProps> = ({
  value,
  min = 1,
  max,
  step = 1,
  disabled = false,
  className = '',
  onChange,
  onBlur,
  placeholder,
  'aria-label': ariaLabel,
}) => {
  const numericValue = Number(value);
  const currentValue = Number.isFinite(numericValue) ? numericValue : min;
  const precision = Math.max(0, (String(step).split('.')[1] || '').length);
  const adjust = (direction: -1 | 1) => {
    const next = Number((currentValue + direction * step).toFixed(precision));
    const bounded = Math.max(min, max === undefined ? next : Math.min(max, next));
    onChange(String(bounded));
  };

  const handleBlur: React.FocusEventHandler<HTMLInputElement> = (event) => {
    const raw = event.currentTarget.value;
    const parsed = Number(raw);
    if (raw !== '' && (!Number.isFinite(parsed) || parsed < min || (max !== undefined && parsed > max))) {
      const bounded = Math.max(min, max === undefined ? parsed : Math.min(max, parsed));
      onChange(String(Number.isFinite(bounded) ? bounded : min));
    }
    onBlur?.(event);
  };

  return (
    <div className="relative w-full">
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value)}
        onBlur={handleBlur}
        className={`${className} pr-10 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
      />
      <div className="absolute right-1 top-1 bottom-1 flex w-7 flex-col overflow-hidden rounded-md border border-slate-200 bg-slate-50">
        <button
          type="button"
          disabled={disabled || (max !== undefined && currentValue >= max)}
          aria-label="Aumentar valor"
          title="Aumentar"
          onClick={() => adjust(1)}
          className="flex min-h-0 flex-1 items-center justify-center text-slate-600 hover:bg-slate-200 active:bg-slate-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronUp size={14} />
        </button>
        <span className="h-px shrink-0 bg-slate-200" />
        <button
          type="button"
          disabled={disabled || currentValue <= min}
          aria-label="Diminuir valor"
          title="Diminuir"
          onClick={() => adjust(-1)}
          className="flex min-h-0 flex-1 items-center justify-center text-slate-600 hover:bg-slate-200 active:bg-slate-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronDown size={14} />
        </button>
      </div>
    </div>
  );
};
