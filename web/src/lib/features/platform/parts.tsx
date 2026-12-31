import { Icon } from '../../../components/Icon';
import type { Business } from './shared';

export const DemoTag = () => <span className="pill promo">Demo</span>;

export function DemoSwitch({ list, demo, setDemo }: { list: Business[]; demo: boolean; setDemo: (v: boolean) => void }) {
  const n = list.filter((b) => b.isDemo).length;
  if (!n) return null;
  return (
    <label className="pf-switch">
      <input type="checkbox" className="sx-sw" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
      Include {n} demo business{n === 1 ? '' : 'es'}
    </label>
  );
}

export function PhoneLink({ phone, button }: { phone?: string; button?: boolean }) {
  if (!phone) return button ? null : <span className="dim">No phone</span>;
  return (
    <a className={button ? 'btn sm outline' : 'pf-tel'} href={`tel:${phone.replace(/[^\d+]/g, '')}`} onClick={(e) => e.stopPropagation()}>
      <Icon name="phone" size={15} />{phone}
    </a>
  );
}
