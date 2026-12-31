import type { ChangeEvent, KeyboardEvent, Ref } from 'react';
import { Icon } from './Icon';

// From script.js:292
//   <div class="search">{search icon}<input type="search" autocomplete="off" {attrs}></div>
// Vanilla uses filterRows() to hide DOM rows against this input directly.
// React version: controlled; screens filter data in render. Keeps the same CSS hook.
export interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
  ariaLabel?: string;
  id?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  inputRef?: Ref<HTMLInputElement>;
}

export function SearchBox({ value, onChange, placeholder, ariaLabel, id, onKeyDown, inputRef, ...rest }: SearchBoxProps) {
  const label = ariaLabel || rest['aria-label'] || placeholder || 'Search';
  return (
    <div className="search">
      <Icon name="search" />
      <input
        type="search"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        id={id}
        ref={inputRef}
        onKeyDown={onKeyDown}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
      />
    </div>
  );
}
