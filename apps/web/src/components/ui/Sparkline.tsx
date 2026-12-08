export default function Sparkline({
  data,
  color = "#959aa3",
  h = 32,
  w = 100,
}: {
  data: number[];
  color?: string;
  h?: number;
  w?: number;
}) {
  if (!data || data.length === 0) return null;
  const max = Math.max(...data);
  // Scaled to its own range: the shape matters here, absolute levels are shown as numbers.
  const min = Math.min(...data);
  const span = max - min || 1;
  const y = (v: number) => h - ((v - min) / span) * (h - 2) + 1;
  const pts = data.map((v, i) => `${(i / (data.length - 1 || 1)) * w},${y(v)}`).join(" ");
  return (
    <svg
      width={w}
      height={h}
      style={{ overflow: "visible", display: "block", flexShrink: 0 }}
      aria-hidden="true"
    >
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
