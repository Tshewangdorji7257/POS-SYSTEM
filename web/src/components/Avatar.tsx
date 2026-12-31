import { initials } from '../lib/format';

export interface AvatarProps {
  name: string | null | undefined;
}

export function Avatar({ name }: AvatarProps) {
  return <span className="avatar">{initials(name)}</span>;
}
