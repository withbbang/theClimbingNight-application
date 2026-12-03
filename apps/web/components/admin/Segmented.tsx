'use client';

interface SegmentedProps<T> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** 처리 중. 초점은 남기고(`aria-disabled`) 누름만 막는다. */
  disabled?: boolean;
}

/** 하나만 고르는 버튼 묶음. 고른 것은 aria-pressed. 이미 고른 것을 다시 누르면 아무 일도 없다. */
export function Segmented<T>({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex rounded-xl bg-surface p-1">
      {options.map((option) => {
        const pressed = option.value === value;
        return (
          <button
            key={option.label}
            type="button"
            aria-pressed={pressed}
            aria-disabled={disabled || undefined}
            onClick={() => {
              if (!pressed && !disabled) {
                onChange(option.value);
              }
            }}
            className={`press min-h-8 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 rounded-lg px-3 text-sm font-semibold whitespace-nowrap ${
              pressed ? 'bg-rail text-rail-text' : 'text-muted hover:text-text'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
