import { initials } from '../lib/format';

// From script.js:286
//   p.image ? `<span class="pthumb {cls}"><img src="{image}" alt=""></span>`
//           : `<span class="pthumb {cls}">{initials(p.name)}</span>`
export interface ThumbProps {
  name?: string | null;
  image?: string | null;
  cls?: string;
}

export function Thumb({ name, image, cls = '' }: ThumbProps) {
  const className = `pthumb ${cls}`.trim();
  if (image) {
    return (
      <span className={className}>
        <img src={image} alt="" />
      </span>
    );
  }
  return <span className={className}>{initials(name)}</span>;
}
