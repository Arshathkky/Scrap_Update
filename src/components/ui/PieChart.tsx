import { useState, useMemo } from 'react';

export interface PieChartSlice {
  label: string;
  value: number;
  color?: string;
  sublabel?: string;
}

interface PieChartProps {
  data: PieChartSlice[];
  size?: number;
  donut?: boolean;
  donutThickness?: number;
  centerLabel?: string;
  centerSublabel?: string;
  valueFormatter?: (val: number) => string;
  unit?: string;
}

const DEFAULT_COLORS = [
  '#3b82f6', // blue-500
  '#10b981', // emerald-500
  '#f59e0b', // amber-500
  '#8b5cf6', // purple-500
  '#ec4899', // pink-500
  '#06b6d4', // cyan-500
  '#f97316', // orange-500
  '#6366f1', // indigo-500
  '#14b8a6', // teal-500
  '#84cc16', // lime-500
];

export function PieChart({
  data,
  size = 200,
  donut = true,
  donutThickness = 38,
  centerLabel,
  centerSublabel,
  valueFormatter = (v) => `${v.toFixed(1)}%`,
  unit = '%',
}: PieChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const total = useMemo(() => {
    return data.reduce((sum, d) => sum + (d.value > 0 ? d.value : 0), 0);
  }, [data]);

  const slices = useMemo(() => {
    if (total <= 0) return [];

    let currentAngle = -Math.PI / 2; // start at top (12 o'clock)
    const center = size / 2;
    const outerRadius = (size / 2) - 8;
    const innerRadius = donut ? outerRadius - donutThickness : 0;

    return data.map((item, idx) => {
      const sliceVal = Math.max(0, item.value);
      const angle = (sliceVal / total) * (Math.PI * 2);
      const startAngle = currentAngle;
      const endAngle = currentAngle + angle;
      currentAngle = endAngle;

      const pct = (sliceVal / total) * 100;

      // Outer arc points
      const x1 = center + outerRadius * Math.cos(startAngle);
      const y1 = center + outerRadius * Math.sin(startAngle);
      const x2 = center + outerRadius * Math.cos(endAngle);
      const y2 = center + outerRadius * Math.sin(endAngle);

      // Inner arc points
      const x3 = center + innerRadius * Math.cos(endAngle);
      const y3 = center + innerRadius * Math.sin(endAngle);
      const x4 = center + innerRadius * Math.cos(startAngle);
      const y4 = center + innerRadius * Math.sin(startAngle);

      const largeArc = angle > Math.PI ? 1 : 0;

      let path = '';
      if (donut) {
        path = [
          `M ${x1} ${y1}`,
          `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2} ${y2}`,
          `L ${x3} ${y3}`,
          `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${x4} ${y4}`,
          'Z',
        ].join(' ');
      } else {
        path = [
          `M ${center} ${center}`,
          `L ${x1} ${y1}`,
          `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2} ${y2}`,
          'Z',
        ].join(' ');
      }

      const color = item.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];

      return {
        ...item,
        idx,
        path,
        color,
        pct,
      };
    });
  }, [data, total, size, donut, donutThickness]);

  if (data.length === 0 || total <= 0) {
    return (
      <div className="flex flex-col items-center justify-center p-6 text-slate-400 text-sm">
        <div className="w-24 h-24 rounded-full border-2 border-dashed border-slate-200 flex items-center justify-center mb-2">
          <span className="text-xs">No Data</span>
        </div>
      </div>
    );
  }

  const activeSlice = hoveredIdx !== null ? slices[hoveredIdx] : null;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      {/* SVG Donut / Pie */}
      <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
          {slices.map((slice) => {
            const isHovered = hoveredIdx === slice.idx;
            return (
              <path
                key={slice.idx}
                d={slice.path}
                fill={slice.color}
                className="transition-all duration-200 cursor-pointer"
                style={{
                  transformOrigin: 'center',
                  transform: isHovered ? 'scale(1.04)' : 'scale(1)',
                  filter: isHovered ? 'drop-shadow(0 4px 6px rgba(0,0,0,0.15))' : 'none',
                  opacity: hoveredIdx === null || isHovered ? 1 : 0.65,
                }}
                onMouseEnter={() => setHoveredIdx(slice.idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            );
          })}
        </svg>

        {/* Center Label (for donut) */}
        {donut && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4"
          >
            {activeSlice ? (
              <>
                <span className="text-xs font-semibold text-slate-500 truncate max-w-[110px]">
                  {activeSlice.label}
                </span>
                <span className="text-lg font-black text-slate-900 leading-tight">
                  {activeSlice.pct.toFixed(1)}%
                </span>
                {activeSlice.sublabel && (
                  <span className="text-[10px] text-slate-400 font-medium">
                    {activeSlice.sublabel}
                  </span>
                )}
              </>
            ) : (
              <>
                <span className="text-base font-extrabold text-slate-900 leading-tight">
                  {centerLabel || `${total.toFixed(0)}${unit}`}
                </span>
                {centerSublabel && (
                  <span className="text-[10px] text-slate-400 uppercase font-semibold tracking-wider">
                    {centerSublabel}
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Legend List */}
      <div className="flex-1 min-w-[160px] space-y-2">
        {slices.map((slice) => {
          const isHovered = hoveredIdx === slice.idx;
          return (
            <div
              key={slice.idx}
              onMouseEnter={() => setHoveredIdx(slice.idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className={`flex items-center justify-between p-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                isHovered ? 'bg-slate-100/90 font-medium' : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-3 h-3 rounded-full flex-shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="text-slate-700 truncate">{slice.label}</span>
              </div>
              <div className="text-right flex items-center gap-2 flex-shrink-0">
                {slice.sublabel && (
                  <span className="text-slate-400 font-normal">{slice.sublabel}</span>
                )}
                <span className="font-bold text-slate-900">
                  {slice.pct.toFixed(1)}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

