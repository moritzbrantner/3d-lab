export type ScalingSeries<Id extends string> = { id: Id; label: string; stroke: string };
export type ScalingRow<Id extends string> = { size: number; values: Record<Id, number> };

/** Lines over growing scenes, with a legend above. */
export function ScalingChart<Id extends string>({
  rows,
  series,
  unit,
  size,
  log = false,
}: {
  rows: readonly ScalingRow<Id>[];
  series: readonly ScalingSeries<Id>[];
  /** What the vertical scale counts. */
  unit: string;
  /** What grows from left to right. */
  size: string;
  /** Spreads counts that differ by orders of magnitude. */
  log?: boolean;
}) {
  const width = 900;
  const height = 300;
  const left = 72;
  const right = 24;
  const top = 24;
  const bottom = 52;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const highest = Math.max(10, ...rows.flatMap((row) => series.map(({ id }) => row.values[id])));
  const share = (value: number) =>
    log ? Math.log10(value + 1) / Math.log10(highest + 1) : value / highest;
  const x = (index: number) =>
    left + (rows.length <= 1 ? plotWidth / 2 : (index / (rows.length - 1)) * plotWidth);
  const y = (value: number) => top + plotHeight * (1 - share(value));

  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {series.map(({ id, label, stroke }) => (
          <span key={id} className="inline-flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: stroke }} />
            {label}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${unit} by ${size}`}
          className="min-w-[44rem] w-full"
        >
          <rect
            x={left}
            y={top}
            width={plotWidth}
            height={plotHeight}
            rx="12"
            fill="var(--background)"
            stroke="var(--border)"
          />
          {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
            const value = log ? Math.pow(highest + 1, fraction) - 1 : highest * fraction;
            const lineY = top + plotHeight * (1 - fraction);
            return (
              <g key={fraction}>
                <line x1={left} x2={width - right} y1={lineY} y2={lineY} stroke="var(--border)" />
                <text
                  x={left - 10}
                  y={lineY + 4}
                  textAnchor="end"
                  fill="var(--muted-foreground)"
                  fontSize="11"
                >
                  {formatCompact(value)}
                </text>
              </g>
            );
          })}
          {rows.map((row, index) => (
            <text
              key={row.size}
              x={x(index)}
              y={height - 28}
              textAnchor="middle"
              fill="var(--muted-foreground)"
              fontSize="12"
            >
              {row.size.toLocaleString("en-US")}
            </text>
          ))}
          <text
            x={left + plotWidth / 2}
            y={height - 8}
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="12"
          >
            {size}
          </text>
          <text
            x={16}
            y={height / 2}
            transform={`rotate(-90 16 ${height / 2})`}
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="12"
          >
            {log ? `${unit}, log scale` : unit}
          </text>
          {series.map(({ id, stroke }) => (
            <g key={id}>
              {rows.length > 1 && (
                <polyline
                  points={rows.map((row, index) => `${x(index)},${y(row.values[id])}`).join(" ")}
                  fill="none"
                  stroke={stroke}
                  strokeWidth="2.5"
                />
              )}
              {rows.map((row, index) => (
                <circle key={row.size} cx={x(index)} cy={y(row.values[id])} r="4" fill={stroke} />
              ))}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

function formatCompact(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return Math.round(value).toString();
}
