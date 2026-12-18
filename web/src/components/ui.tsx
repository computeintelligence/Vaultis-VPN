import type { ReactNode } from 'react';

/** Marks a capability that only has a simulated adapter behind it. */
export function SimTag({ label = 'Simulated' }: { label?: string }) {
  return (
    <span className="sim" title="Simulated: no live node or provider has confirmed this yet.">
      {label}
    </span>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`tg${on ? ' on' : ''}`}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className={option === value ? 'on' : ''}
          aria-pressed={option === value}
          onClick={() => onChange(option)}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

export function Note({ kind = 'info', children }: { kind?: 'info' | 'err' | 'ok'; children: ReactNode }) {
  return (
    <div className={`state${kind === 'info' ? '' : ` ${kind}`}`} role={kind === 'err' ? 'alert' : undefined}>
      <span className="sp">{kind === 'err' ? '⚠' : '✦'}</span>
      <span>{children}</span>
    </div>
  );
}

export function Loading({ lines = 3 }: { lines?: number }) {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }).map((_, index) => (
        <div key={index} className={index === 0 ? 'sk tall' : 'sk'} />
      ))}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state err" role="alert">
      <span className="sp">⚠</span>
      <span>
        {message}
        {onRetry && (
          <>
            {' '}
            <button type="button" className="linkbtn" onClick={onRetry}>
              Try again
            </button>
          </>
        )}
      </span>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="state">
      <span className="sp">✦</span>
      <span>{children}</span>
    </div>
  );
}
