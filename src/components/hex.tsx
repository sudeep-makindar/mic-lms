// Honeycomb progress: one hex per item, filled hexes walk the logo gradient
// (orange → yellow → green → teal → blue). Purely decorative + an aria label.

const GRADIENT = ["var(--orange)", "var(--yellow)", "var(--lime)", "var(--green)", "var(--teal)", "var(--blue)"];

function hexPoints(cx: number, cy: number, r: number) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
}

export function HexProgress({
  total,
  done,
  perRow = 8,
  size = 18,
  label,
}: {
  total: number;
  done: number;
  perRow?: number;
  size?: number;
  label?: string;
}) {
  const w = Math.sqrt(3) * size;
  const h = 1.5 * size;
  const rows = Math.max(1, Math.ceil(total / perRow));
  const width = perRow * w + w / 2 + 4;
  const height = rows * h + size / 2 + 4;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={Math.min(width, 360)}
      role="img"
      aria-label={label ?? `${done} of ${total} done`}
      className="max-w-full"
    >
      {Array.from({ length: total }, (_, i) => {
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const cx = 2 + w / 2 + col * w + (row % 2 ? w / 2 : 0);
        const cy = 2 + size + row * h;
        const filled = i < done;
        const color = GRADIENT[Math.min(GRADIENT.length - 1, Math.floor((i / Math.max(1, total)) * GRADIENT.length))];
        return (
          <polygon
            key={i}
            points={hexPoints(cx, cy, size - 2)}
            fill={filled ? color : "var(--surface-2)"}
            stroke={filled ? color : "var(--line)"}
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}

/** The four-hex club mark, drawn in code for empty states. */
export function HexCluster({ size = 56 }: { size?: number }) {
  const r = 10;
  const cells: [number, number, string][] = [
    [16, 30, "var(--orange)"],
    [32, 21, "var(--yellow)"],
    [32, 39, "var(--green)"],
    [48, 30, "var(--blue)"],
  ];
  return (
    <svg viewBox="0 0 64 60" width={size} height={size} aria-hidden="true">
      {cells.map(([x, y, c]) => (
        <polygon key={`${x}-${y}`} points={hexPoints(x, y, r)} fill={c} opacity={0.9} strokeLinejoin="round" />
      ))}
    </svg>
  );
}
