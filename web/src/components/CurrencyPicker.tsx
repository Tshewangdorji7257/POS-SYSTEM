import { useEffect, useRef, useState } from 'react';
import { currencyCodes, currencyName, currencySymbol } from '../lib/fx';

// From script.js:29-47. Searchable currency picker. Same DOM:
//   <div class="cur-picker {compact?} {right?}" id="cp-{id}">
//     [<input type="hidden" name>]
//     <button class="cur-btn"><span class="sym"/><span class="nm"/><span class="car">▾</span></button>
//     <div class="cur-pop"><input class="cur-search"><div class="cur-list">
//       {<div class="cur-item {sel?}" data-q>…</div>}
//       <div class="cur-empty" style="display:none">No currency found.</div>
//     </div></div>
//   </div>
// Vanilla toggles .open via JS; React uses state. Click-outside closes it.
export interface CurrencyPickerProps {
  id: string;
  value: string;
  onChange: (code: string) => void;
  compact?: boolean;
  right?: boolean;
  name?: string;      // when set, mirrors the value into a hidden input (form use)
  title?: string;     // tooltip for the button
}

export function CurrencyPicker({ id, value, onChange, compact, right, name }: CurrencyPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const codes = currencyCodes();

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    setQuery('');
    const close = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);

  function pick(code: string) {
    onChange(code);
    setOpen(false);
  }

  const q = query.trim().toLowerCase();
  const matches = codes.filter((c) => {
    if (!q) return true;
    const nm = currencyName(c).toLowerCase();
    const sy = currencySymbol(c).toLowerCase();
    return (c.toLowerCase() + ' ' + nm + ' ' + sy).includes(q);
  });

  return (
    <div
      ref={rootRef}
      id={`cp-${id}`}
      className={`cur-picker${compact ? ' compact' : ''}${right ? ' right' : ''}${open ? ' open' : ''}`}
    >
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        type="button"
        className="cur-btn"
        onClick={() => setOpen((v) => !v)}
        title={currencyName(value)}
      >
        <span className="sym">{currencySymbol(value)}</span>
        <span className="nm">
          {compact ? <b>{value}</b> : <><b>{value}</b> — {currencyName(value)}</>}
        </span>
        <span className="car">▾</span>
      </button>
      <div className="cur-pop">
        <input
          ref={searchRef}
          className="cur-search"
          type="text"
          placeholder="Search by name, code or symbol…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          autoComplete="off"
        />
        <div className="cur-list">
          {codes.map((c) => {
            const nm = currencyName(c);
            const sy = currencySymbol(c);
            const visible = matches.includes(c);
            return (
              <div
                key={c}
                className={`cur-item${c === value ? ' sel' : ''}`}
                data-q={(c + ' ' + nm + ' ' + sy).toLowerCase()}
                style={visible ? undefined : { display: 'none' }}
                onClick={() => pick(c)}
              >
                <span className="sym">{sy}</span>
                <span className="nm"><b>{c}</b> {nm}</span>
              </div>
            );
          })}
          <div className="cur-empty" style={matches.length ? { display: 'none' } : undefined}>
            No currency found.
          </div>
        </div>
      </div>
    </div>
  );
}
