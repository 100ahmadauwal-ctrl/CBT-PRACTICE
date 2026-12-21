import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import { useTheme } from '../store/ui';
import { cn } from '../lib/format';

/* ----------------------------- Sizing ----------------------------- */

// Below this plot width the charts switch to their phone layout
const NARROW = 480;
// Below this width a horizontal bar chart becomes a meter list (name and figure above each bar)
const LIST_BELOW = 560;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Width of an element, kept up to date as the screen or the layout changes. */
function useWidth(ref) {
  const [width, setWidth] = useState(0);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

const ChartSize = createContext({ width: 0, height: 260 });

/** Reads chart colours from the CSS tokens so light and dark mode each get their own validated values. */
function useChartColors() {
  const theme = useTheme((s) => s.theme);
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const rgb = (name) => `rgb(${css.getPropertyValue(name).trim().split(/\s+/).join(',')})`;
    return { mark: rgb('--chart'), grid: rgb('--line'), text: rgb('--muted'), surface: rgb('--surface'), ink: rgb('--ink') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
}

/** Pixel width of a text in the chart font, to size label columns to their content. */
let measureCtx;
function textWidth(text, fontSize) {
  const fallback = String(text ?? '').length * fontSize * 0.55;
  if (typeof document === 'undefined') return fallback;
  try {
    measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
  } catch (e) {
    measureCtx = null;
  }
  if (!measureCtx) return fallback;
  measureCtx.font = `${fontSize}px ${getComputedStyle(document.body).fontFamily}`;
  return measureCtx.measureText(String(text ?? '')).width;
}

/** Width for a value axis: its widest label plus the gap to the plot. */
function axisWidth(labels, fontSize) {
  return Math.ceil(labels.reduce((m, l) => Math.max(m, textWidth(l, fontSize)), 0)) + 10;
}

/** Shows every n-th category label so they never collide. */
function labelInterval(count, plotWidth, labelWidth) {
  const fit = Math.max(1, Math.floor(plotWidth / labelWidth));
  return Math.max(0, Math.ceil(count / fit) - 1);
}

/* ----------------------------- Frame ----------------------------- */

/** The value first and strong, its label second: the reader already knows the series. */
function ChartTooltip({ active, payload, label, format, labelFormat }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="max-w-[15rem] bg-surface border border-line-strong rounded px-3 py-2 text-[0.8125rem] sm:text-[0.875rem] shadow-sm">
      <p className="font-semibold text-ink">{format ? format(p.value, p.payload) : p.value}</p>
      <p className="text-ink-muted">{labelFormat ? labelFormat(label, p.payload) : label}</p>
    </div>
  );
}

const tooltipProps = {
  allowEscapeViewBox: { x: false, y: false },
  wrapperStyle: { outline: 'none', zIndex: 5 },
  isAnimationActive: false,
};

/**
 * Wraps a chart with a title and a "Table" switch, so every number is reachable
 * without the picture (and without hovering). The chart inside sizes itself to the
 * space it gets, from a small phone to a wide screen.
 */
export function ChartFrame({ title, description, table, children, controls, height = 260, className, empty }) {
  const [asTable, setAsTable] = useState(false);
  const plotRef = useRef(null);
  const width = useWidth(plotRef);
  const size = useMemo(() => ({ width, height }), [width, height]);
  return (
    <figure className={cn('bg-surface border border-line rounded min-w-0', className)}>
      <figcaption className="flex items-start justify-between gap-3 px-4 sm:px-5 pt-4 pb-2">
        <div className="min-w-0">
          <p className="font-semibold text-[1rem] sm:text-[1.0625rem] leading-snug">{title}</p>
          {description && <p className="text-[0.8125rem] sm:text-[0.875rem] text-ink-muted">{description}</p>}
        </div>
        {!empty && (
          <button
            type="button"
            onClick={() => setAsTable((v) => !v)}
            aria-pressed={asTable}
            className="shrink-0 whitespace-nowrap text-[0.8125rem] sm:text-[0.875rem] font-semibold text-brand-text underline py-1"
          >
            {asTable ? 'View as chart' : 'View as table'}
          </button>
        )}
      </figcaption>
      {controls && <div className="px-4 sm:px-5 pb-2">{controls}</div>}
      <div ref={plotRef} className="px-2 sm:px-3 pb-4">
        {empty ? (
          <p className="px-2 py-6 text-[0.9375rem] text-ink-muted">{empty}</p>
        ) : asTable ? (
          <div className="px-2 max-h-[22rem] overflow-auto">{table}</div>
        ) : (
          // The table view carries the same numbers for screen readers
          <div aria-hidden="true">
            <ChartSize.Provider value={size}>{width > 0 ? children : <div style={{ height }} />}</ChartSize.Provider>
          </div>
        )}
      </div>
    </figure>
  );
}

export function SimpleTable({ columns, rows }) {
  return (
    <table className="w-full text-[0.875rem] sm:text-[0.9375rem]">
      <thead>
        <tr className="text-left text-ink-muted">
          {columns.map((c) => (
            <th key={c.key} className="py-1.5 pr-3 font-semibold whitespace-nowrap">
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-t border-line">
            {columns.map((c) => (
              <td key={c.key} className="py-1.5 pr-3 tabular-nums">
                {c.render ? c.render(r) : r[c.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const axisProps = (c, fontSize) => ({ stroke: c.grid, tick: { fill: c.text, fontSize }, tickLine: false, axisLine: { stroke: c.grid } });

/* ----------------------------- Line ----------------------------- */

/** One series over time: 2px line, markers while there is room for them, crosshair tooltip. */
export function TrendLine({ data, xKey, yKey, yDomain = [0, 100], yFormat = (v) => v, xFormat = (v) => v, tooltipFormat, tooltipLabel }) {
  const c = useChartColors();
  const { width, height } = useContext(ChartSize);
  const narrow = width < NARROW;
  const font = narrow ? 12 : 13;
  const ticks = yDomain[0] === 0 && yDomain[1] === 100 ? (narrow ? [0, 50, 100] : [0, 25, 50, 75, 100]) : undefined;
  const yWidth = axisWidth((ticks || yDomain).map(yFormat), font);
  const plotWidth = Math.max(1, width - yWidth - 16);
  // Markers only while points are far enough apart to read as separate
  const showDots = plotWidth / Math.max(1, data.length) >= 14;
  const longest = data.reduce((m, d) => Math.max(m, textWidth(xFormat(d[xKey]), font)), 0);
  const interval = labelInterval(data.length, plotWidth, longest + 16);
  return (
    <div style={{ height: narrow ? Math.min(height, 220) : height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: narrow ? 10 : 16, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={c.grid} strokeDasharray="0" vertical={false} />
          <XAxis dataKey={xKey} tickFormatter={xFormat} {...axisProps(c, font)} interval={interval} padding={{ left: 6, right: 6 }} />
          <YAxis domain={yDomain} ticks={ticks} tickFormatter={yFormat} {...axisProps(c, font)} width={yWidth} />
          <Tooltip cursor={{ stroke: c.text, strokeWidth: 1 }} content={<ChartTooltip format={tooltipFormat} labelFormat={tooltipLabel} />} {...tooltipProps} />
          <Line
            type="monotone"
            dataKey={yKey}
            stroke={c.mark}
            strokeWidth={2}
            dot={showDots ? { r: narrow ? 3.5 : 4, fill: c.mark, stroke: c.surface, strokeWidth: 2 } : false}
            activeDot={{ r: 6, fill: c.mark, stroke: c.surface, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ----------------------------- Bars ----------------------------- */

/**
 * Bars for one series. Vertical bars (e.g. days) thin out their labels on small screens.
 * Horizontal bars (e.g. subjects) size their name column to the names, and on narrow
 * screens become a meter list: each name and figure on one line with its bar underneath,
 * so long subject names are never cut off.
 */
export function Bars({ horizontal = false, ...props }) {
  const { width } = useContext(ChartSize);
  if (horizontal && width < LIST_BELOW) return <MeterList {...props} />;
  return horizontal ? <HorizontalBars {...props} /> : <ColumnBars {...props} />;
}

function ColumnBars({ data, xKey, yKey, domain, valueFormat = (v) => v, tooltipFormat }) {
  const c = useChartColors();
  const { width, height } = useContext(ChartSize);
  const narrow = width < NARROW;
  const font = narrow ? 12 : 13;
  // Room for the largest value label (the axis may round up past the largest value, hence one extra digit)
  const top = domain?.[1] ?? Math.max(0, ...data.map((d) => Number(d[yKey]) || 0));
  const yWidth = axisWidth([`${valueFormat(top)}0`], font);
  const plotWidth = Math.max(1, width - yWidth - 16);
  const longest = data.reduce((m, d) => Math.max(m, textWidth(d[xKey], font)), 0);
  const interval = labelInterval(data.length, plotWidth, longest + 12);
  return (
    <div style={{ height: narrow ? Math.min(height, 220) : height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: narrow ? 8 : 16, bottom: 0, left: 0 }} barCategoryGap={narrow ? '18%' : '20%'}>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey={xKey} {...axisProps(c, font)} interval={interval} />
          <YAxis domain={domain} tickFormatter={valueFormat} allowDecimals={false} {...axisProps(c, font)} width={yWidth} />
          <Tooltip cursor={{ fill: c.grid, opacity: 0.4 }} content={<ChartTooltip format={tooltipFormat} />} {...tooltipProps} />
          <Bar dataKey={yKey} fill={c.mark} radius={[4, 4, 0, 0]} maxBarSize={narrow ? 24 : 36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function HorizontalBars({ data, xKey, yKey, domain, valueFormat = (v) => v, tooltipFormat }) {
  const c = useChartColors();
  const { width } = useContext(ChartSize);
  const font = 13;
  // The name column fits the longest name, but never takes more than a third of the chart
  const longest = data.reduce((m, d) => Math.max(m, textWidth(d[xKey], font)), 0);
  // (+ the gap recharts leaves between a label and the axis, so no name wraps)
  const labelWidth = Math.round(Math.min(Math.max(longest + 28, 72), width * 0.34));
  return (
    <div style={{ height: Math.max(140, data.length * 40 + 32) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 20, bottom: 0, left: 4 }} barCategoryGap={10}>
          <CartesianGrid stroke={c.grid} horizontal={false} />
          <XAxis type="number" domain={domain} tickFormatter={valueFormat} {...axisProps(c, font)} />
          <YAxis type="category" dataKey={xKey} width={labelWidth} {...axisProps(c, font)} />
          <Tooltip cursor={{ fill: c.grid, opacity: 0.4 }} content={<ChartTooltip format={tooltipFormat} />} {...tooltipProps} />
          <Bar dataKey={yKey} fill={c.mark} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Phone layout of horizontal bars: name and figure on a line, the bar beneath, all bars on one scale. */
function MeterList({ data, xKey, yKey, domain, valueFormat = (v) => v, tooltipFormat }) {
  const c = useChartColors();
  const max = domain?.[1] ?? Math.max(1, ...data.map((d) => Number(d[yKey]) || 0));
  return (
    <ul className="px-2 pt-1 space-y-3">
      {data.map((d, i) => {
        const value = Number(d[yKey]) || 0;
        const pct = Math.max(0, Math.min(100, (value / max) * 100));
        return (
          <li key={`${d[xKey]}-${i}`} title={tooltipFormat ? tooltipFormat(value, d) : undefined}>
            <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
              <span className="min-w-0 text-ink">{d[xKey]}</span>
              <span className="shrink-0 font-semibold tabular-nums text-ink">{valueFormat(value)}</span>
            </div>
            <div className="mt-1 h-2.5 rounded-full" style={{ backgroundColor: c.grid }}>
              <div className="h-full rounded-full" style={{ width: `${pct}%`, minWidth: value > 0 ? 4 : 0, backgroundColor: c.mark }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
