import { useMemo, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import { useTheme } from '../store/ui';
import { cn } from '../lib/format';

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

function ChartTooltip({ active, payload, label, format, labelFormat }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="bg-surface border border-line-strong rounded px-3 py-2 text-[0.875rem] shadow-sm">
      <p className="font-semibold">{labelFormat ? labelFormat(label, p.payload) : label}</p>
      <p className="text-ink-muted">{format ? format(p.value, p.payload) : p.value}</p>
    </div>
  );
}

/**
 * Wraps a chart with a title and a "View as table" switch so the numbers are
 * always available without relying on the picture.
 */
export function ChartFrame({ title, description, table, children, controls, height = 260, className }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className={cn('bg-surface border border-line rounded', className)}>
      <figcaption className="flex flex-wrap items-start justify-between gap-2 px-4 sm:px-5 pt-4 pb-2">
        <div>
          <p className="font-semibold text-[1.0625rem]">{title}</p>
          {description && <p className="text-[0.875rem] text-ink-muted">{description}</p>}
        </div>
        <button type="button" onClick={() => setAsTable((v) => !v)} className="text-[0.875rem] font-semibold text-brand-text underline">
          {asTable ? 'View as chart' : 'View as table'}
        </button>
      </figcaption>
      {controls && <div className="px-4 sm:px-5 pb-2">{controls}</div>}
      <div className="px-2 sm:px-3 pb-4">
        {asTable ? (
          <div className="px-2 max-h-[320px] overflow-y-auto">{table}</div>
        ) : (
          <div style={{ height }} aria-hidden="true">
            {children}
          </div>
        )}
      </div>
    </figure>
  );
}

export function SimpleTable({ columns, rows }) {
  return (
    <table className="w-full text-[0.9375rem]">
      <thead>
        <tr className="text-left text-ink-muted">
          {columns.map((c) => (
            <th key={c.key} className="py-1.5 font-semibold">
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-t border-line">
            {columns.map((c) => (
              <td key={c.key} className="py-1.5 tabular-nums">
                {c.render ? c.render(r) : r[c.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const axisProps = (c) => ({ stroke: c.grid, tick: { fill: c.text, fontSize: 13 }, tickLine: false, axisLine: { stroke: c.grid } });

/** One series over time: 2px line, markers, crosshair tooltip. */
export function TrendLine({ data, xKey, yKey, yDomain = [0, 100], yFormat = (v) => v, xFormat = (v) => v, tooltipFormat, tooltipLabel }) {
  const c = useChartColors();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
        <CartesianGrid stroke={c.grid} strokeDasharray="0" vertical={false} />
        <XAxis dataKey={xKey} tickFormatter={xFormat} {...axisProps(c)} minTickGap={24} />
        <YAxis domain={yDomain} tickFormatter={yFormat} {...axisProps(c)} width={44} />
        <Tooltip cursor={{ stroke: c.text, strokeWidth: 1 }} content={<ChartTooltip format={tooltipFormat} labelFormat={tooltipLabel} />} />
        <Line
          type="monotone"
          dataKey={yKey}
          stroke={c.mark}
          strokeWidth={2}
          dot={{ r: 4, fill: c.mark, stroke: c.surface, strokeWidth: 2 }}
          activeDot={{ r: 6, fill: c.mark, stroke: c.surface, strokeWidth: 2 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** One series of bars (vertical or horizontal), 4px rounded data ends. */
export function Bars({ data, xKey, yKey, horizontal = false, domain, valueFormat = (v) => v, tooltipFormat }) {
  const c = useChartColors();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 16, bottom: 0, left: horizontal ? 8 : -8 }} barCategoryGap={horizontal ? 10 : '20%'}>
        <CartesianGrid stroke={c.grid} horizontal={!horizontal} vertical={horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" domain={domain} tickFormatter={valueFormat} {...axisProps(c)} />
            <YAxis type="category" dataKey={xKey} width={120} {...axisProps(c)} />
          </>
        ) : (
          <>
            <XAxis dataKey={xKey} {...axisProps(c)} minTickGap={12} />
            <YAxis domain={domain} tickFormatter={valueFormat} allowDecimals={false} {...axisProps(c)} width={40} />
          </>
        )}
        <Tooltip cursor={{ fill: c.grid, opacity: 0.4 }} content={<ChartTooltip format={tooltipFormat} />} />
        <Bar dataKey={yKey} fill={c.mark} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
