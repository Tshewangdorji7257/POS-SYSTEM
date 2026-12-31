// Renders script.js:barcodeBarsHTML (457) as JSX. Must stay dangerouslySetInnerHTML-
// free; the two allowed uses stay in Icon.tsx and QrCode.tsx.

import { code128Runs } from '../lib/barcode';

export interface BarcodeProps {
  code: string;
}

export function Barcode({ code }: BarcodeProps) {
  const quiet = 10;
  const { runs, total } = code128Runs(code);
  const width = total + quiet * 2;
  return (
    <>
      <svg className="barcode-svg" viewBox={`0 0 ${width} 50`}
        preserveAspectRatio="none" shapeRendering="crispEdges"
        role="img" aria-label={`Barcode ${code}`}>
        <rect width={width} height={50} fill="#fff" />
        <g fill="#000">
          {runs.map(([x, w], i) => (
            <rect key={i} x={x + quiet} y={0} width={w} height={50} />
          ))}
        </g>
      </svg>
      <div className="center mono" style={{ fontSize: 11, letterSpacing: 2 }}>{code}</div>
    </>
  );
}
