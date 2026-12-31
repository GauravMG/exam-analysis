/**
 * Chart primitives following the data-viz guidance: categorical slots 1–2 of the
 * validated reference palette, thin bars with 4px rounded data-ends, recessive grid,
 * legend for ≥2 series, hover tooltip on every chart.
 */
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export const SERIES = ['#2a78d6', '#eb6834', '#1baf7a'];
const axis = { stroke: '#94a3b8', fontSize: 11, tickLine: false };

export interface SeriesDef {
  key: string;
  label: string;
}

const tooltipStyle = { borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, boxShadow: '0 4px 12px rgb(0 0 0 / 0.08)' };

export function BarChartView({ data, x, series, height = 260 }: { data: Record<string, unknown>[]; x: string; series: SeriesDef[]; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={`Bar chart of ${series.map((s) => s.label).join(' and ')} by ${x}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#eef2f7" />
          <XAxis dataKey={x} {...axis} axisLine={{ stroke: '#cbd5e1' }} minTickGap={12} />
          <YAxis {...axis} axisLine={false} allowDecimals={false} width={44} />
          <Tooltip cursor={{ fill: 'rgba(148,163,184,0.12)' }} contentStyle={tooltipStyle} />
          {series.length > 1 && <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#475569' }} />}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i % SERIES.length]} radius={[4, 4, 0, 0]} maxBarSize={22} stroke="#ffffff" strokeWidth={1} animationDuration={600} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LineChartView({ data, x, series, height = 260 }: { data: Record<string, unknown>[]; x: string; series: SeriesDef[]; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={`Line chart of ${series.map((s) => s.label).join(' and ')} over time`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#eef2f7" />
          <XAxis dataKey={x} {...axis} axisLine={{ stroke: '#cbd5e1' }} minTickGap={24} tickFormatter={(v: string) => v.slice(5)} />
          <YAxis {...axis} axisLine={false} allowDecimals={false} width={44} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }} />
          {series.length > 1 && <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#475569' }} />}
          {series.map((s, i) => (
            <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i % SERIES.length]} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} animationDuration={600} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
