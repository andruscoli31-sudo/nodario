/**
 * Grafici SVG minimi: segni sottili, estremità arrotondate di 4px ancorate alla base,
 * linee di 2px, griglia discreta. Ogni grafico ha un'alternativa testuale (tabella nascosta
 * per lettori di schermo) e un suggerimento al passaggio (<title>).
 */

export interface Bar {
  label: string;
  value: number;
  /** Testo del suggerimento e della tabella. */
  text: string;
  color?: string;
}

export function BarChart({ bars, height = 140, caption }: { bars: Bar[]; height?: number; caption: string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const w = 100 / Math.max(1, bars.length);
  return (
    <figure class="chart">
      <svg
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        class="chart-svg"
        style={{ height: height + 'px' }}
        aria-hidden="true"
      >
        {[0.5, 1].map((f) => (
          <line
            key={f}
            x1="0"
            x2="100"
            y1={height - 18 - (height - 26) * f}
            y2={height - 18 - (height - 26) * f}
            class="grid"
            vector-effect="non-scaling-stroke"
          />
        ))}
        {bars.map((b, i) => {
          const h = ((height - 26) * b.value) / max;
          const x = i * w + w * 0.18;
          const bw = w * 0.64;
          return (
            <g key={i}>
              <rect x={i * w} y={0} width={w} height={height} fill="transparent">
                <title>{b.text}</title>
              </rect>
              {h > 0 && (
                <path
                  d={roundTop(x, height - 18 - h, bw, h, Math.min(1.2, bw / 2), 4)}
                  fill={b.color ?? 'var(--accent)'}
                  pointer-events="none"
                />
              )}
            </g>
          );
        })}
        <line
          x1="0"
          x2="100"
          y1={height - 18}
          y2={height - 18}
          class="axis"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <div
        class="chart-xlabels"
        aria-hidden="true"
        style={{ gridTemplateColumns: `repeat(${bars.length}, 1fr)` }}
      >
        {bars.map((b, i) => (
          <span key={i}>{b.label}</span>
        ))}
      </div>
      <DataTable caption={caption} rows={bars.map((b) => [b.label, b.text])} />
    </figure>
  );
}

/** Rettangolo con angoli superiori arrotondati (in coordinate con scala orizzontale diversa). */
function roundTop(x: number, y: number, w: number, h: number, rx: number, ry: number) {
  const r = Math.min(ry, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + rx},${y} H${x + w - rx} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

export function LineChart({
  points,
  min,
  max,
  height = 140,
  caption,
  color = 'var(--ink)',
  yLabels,
}: {
  points: { x: string; y: number | null; text: string }[];
  min: number;
  max: number;
  height?: number;
  caption: string;
  color?: string;
  yLabels?: { v: number; label: string }[];
}) {
  const n = points.length;
  const X = (i: number) => (n <= 1 ? 50 : (i / (n - 1)) * 100);
  const Y = (v: number) => 8 + (height - 16) * (1 - (v - min) / (max - min || 1));
  let d = '';
  let pen = false;
  points.forEach((p, i) => {
    if (p.y == null) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${X(i).toFixed(2)},${Y(p.y).toFixed(2)} `;
    pen = true;
  });
  return (
    <figure class="chart">
      <div class="chart-wrap">
        <svg
          viewBox={`0 0 100 ${height}`}
          preserveAspectRatio="none"
          class="chart-svg"
          style={{ height: height + 'px' }}
          aria-hidden="true"
        >
          {(yLabels ?? []).map((l) => (
            <line
              key={l.v}
              x1="0"
              x2="100"
              y1={Y(l.v)}
              y2={Y(l.v)}
              class="grid"
              vector-effect="non-scaling-stroke"
            />
          ))}
          <path
            d={d}
            fill="none"
            stroke={color}
            stroke-width="2"
            vector-effect="non-scaling-stroke"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          {points.map((p, i) => (
            <rect
              key={i}
              x={X(i) - 50 / Math.max(1, n)}
              y={0}
              width={100 / Math.max(1, n)}
              height={height}
              fill="transparent"
            >
              <title>{p.text}</title>
            </rect>
          ))}
        </svg>
        {yLabels && (
          <div class="chart-ylabels" aria-hidden="true">
            {yLabels.map((l) => (
              <span key={l.v} style={{ top: (Y(l.v) / height) * 100 + '%' }}>
                {l.label}
              </span>
            ))}
          </div>
        )}
      </div>
      <DataTable caption={caption} rows={points.filter((p) => p.y != null).map((p) => [p.x, p.text])} />
    </figure>
  );
}

export function HBars({
  rows,
  caption,
}: {
  rows: { label: string; value: number; text: string; color?: string }[];
  caption: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul class="hbar-list" aria-label={caption}>
      {rows.map((r) => (
        <li key={r.label} class="hbar" title={r.text}>
          <span class="hbar-label">
            <span class="dot" style={{ background: r.color ?? 'var(--accent)' }} aria-hidden="true" />
            {r.label}
          </span>
          <span class="hbar-track" aria-hidden="true">
            <i
              style={{
                width: Math.max(2, (r.value / max) * 100) + '%',
                background: r.color ?? 'var(--accent)',
              }}
            />
          </span>
          <span class="hbar-value">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

function DataTable({ caption, rows }: { caption: string; rows: string[][] }) {
  return (
    <table class="visually-hidden">
      <caption>{caption}</caption>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => (j === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}</tr>
        ))}
      </tbody>
    </table>
  );
}
