import type { ReactNode } from 'react';

// Container for form fields. Matches js/ui.js:fieldHTML output shape:
//   <div class="field [full]"><label for="id">{label}{optional}<...></label>
//     <input|select|textarea.../>
//     <div class="hint">{hint}</div>
//   </div>
// Individual input types each have their own component below.
export interface FieldProps {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  optional?: boolean; // the vanilla adds "<i>optional</i>" when required === false
  full?: boolean;
  row?: boolean;
  children: ReactNode;
}

export function Field({ label, htmlFor, hint, optional, full, row, children }: FieldProps) {
  return (
    <div
      className={`field${row ? ' row' : ''}`}
      {...(full ? { style: { gridColumn: '1/-1' } } : {})}
    >
      <label htmlFor={htmlFor}>
        {label}
        {optional ? <> <i>optional</i></> : null}
      </label>
      {children}
      {hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export interface InlineFieldProps {
  label: ReactNode;
  children: ReactNode;
}

export function InlineField({ label, children }: InlineFieldProps) {
  return (
    <label className="inline-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
