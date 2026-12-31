import { money } from '../lib/currency';

// From script.js:303-314. Plain-HTML chart. Hover or focus a column for its
// value in a tooltip. The vanilla multiplies each value by `fxFactor()` to
// show the display currency; we accept pre-converted numbers for now and add
// the display-currency factor when FX lands fully (same keyed component).
export interface ColumnChartItem { label: string; value: number }

export interface ColumnChartProps {
  items: ColumnChartItem[];
}

export function ColumnChart({ items }: ColumnChartProps) {
  const vals = items.map((x) => x.value);
  const hi = Math.max(0, ...vals);
  const lo = Math.min(0, ...vals);
  const raw = ((hi - lo) || 1) / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  const step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  const top = Math.ceil(hi / step) * step || (lo < 0 ? 0 : step);
  const bot = Math.floor(lo / step) * step;
  const span = top - bot;
  const pos = (v: number) => (v - bot) / span * 100;
  const big = Math.max(Math.abs(top), Math.abs(bot)) >= 10000;
  const tick = (v: number) =>
    v.toLocaleString('en-US', big ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 2 });
  const ticks: number[] = [];
  for (let i = 0; i <= Math.round(span / step); i++) ticks.push(bot + i * step);

  return (
    <div className="colchart">
      <div className="plot">
        {ticks.map((v, i) => {
          const isZero = Math.abs(v) < step / 1e6;
          return (
            <div key={i} className={`gridline ${isZero ? 'zero' : ''}`.trim()} style={{ bottom: `${pos(v)}%` }}>
              <span>{tick(isZero ? 0 : v)}</span>
            </div>
          );
        })}
        <div className="cols">
          {items.map((it, i) => {
            const v = vals[i]!;
            const a = pos(Math.min(0, v));
            const h = Math.abs(v) / span * 100;
            return (
              <div
                key={i}
                className="col"
                tabIndex={0}
                role="img"
                aria-label={`${it.label}: ${money(it.value)}`}
              >
                {v ? (
                  <i
                    className={v < 0 ? 'neg' : ''}
                    style={{ bottom: `${a}%`, height: `max(2px,${h}%)` }}
                  />
                ) : null}
                <span className="tip" style={{ bottom: `${Math.min(82, a + h)}%` }}>
                  <b>{money(it.value)}</b>{it.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="collabels">
        {items.map((it, i) => <span key={i}>{it.label}</span>)}
      </div>
    </div>
  );
}
