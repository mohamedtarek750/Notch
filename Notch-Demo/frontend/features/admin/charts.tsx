"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState } from "@/components/feedback/states";
import { useAdmin } from "./session";

// Same conventions as components/learning/charts.tsx: tokens for color, no animation, a hidden table for screen readers.
const axis = { fontSize: 12, fill: "var(--muted-foreground)" };
const grid = "var(--border)";
const tooltipStyle = { backgroundColor: "var(--popover)", color: "var(--popover-foreground)", borderColor: grid, borderRadius: 12, boxShadow: "var(--notch-shadow-small)", fontSize: 13 };
export const SERIES = ["var(--notch-primary)", "var(--notch-success)", "var(--notch-info)", "var(--notch-warning)", "var(--notch-error)", "var(--notch-brand-soft-lavender)"];

export type Datum = { label: string; value: number };

function SrTable({ caption, data, valueLabel }: { caption: string; data: Datum[]; valueLabel: string }) {
  return <table className="sr-only"><caption>{caption}</caption><thead><tr><th scope="col">{caption}</th><th scope="col">{valueLabel}</th></tr></thead>
    <tbody>{data.map(d => <tr key={d.label}><th scope="row">{d.label}</th><td>{d.value}</td></tr>)}</tbody></table>;
}

export function BarList({ data, caption, height = 240, horizontal = false }: { data: Datum[]; caption: string; height?: number; horizontal?: boolean }) {
  const { t } = useAdmin();
  if (!data.length || data.every(d => d.value === 0)) return <EmptyState title={t("No data yet.")} className="py-6" />;
  return <figure className="m-0" dir="ltr">
    <div style={{ height: horizontal ? Math.max(160, data.length * 38) : height }} aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        {horizontal
          ? <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }} accessibilityLayer={false}>
            <CartesianGrid horizontal={false} stroke={grid} />
            <XAxis type="number" allowDecimals={false} tick={axis} tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="label" tick={axis} tickLine={false} axisLine={false} width={140} />
            <Tooltip cursor={{ fill: "var(--muted)" }} contentStyle={tooltipStyle} />
            <Bar isAnimationActive={false} dataKey="value" name={t("Count")} fill="var(--notch-primary)" radius={[0, 6, 6, 0]} maxBarSize={22} />
          </BarChart>
          : <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -24 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke={grid} />
            <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: grid }} interval={0} />
            <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={48} />
            <Tooltip cursor={{ fill: "var(--muted)" }} contentStyle={tooltipStyle} />
            <Bar isAnimationActive={false} dataKey="value" name={t("Count")} fill="var(--notch-primary)" radius={[6, 6, 0, 0]} maxBarSize={48} />
          </BarChart>}
      </ResponsiveContainer>
    </div>
    <SrTable caption={caption} data={data} valueLabel={t("Count")} />
  </figure>;
}

export function Donut({ data, caption }: { data: Datum[]; caption: string }) {
  const { t, num } = useAdmin();
  const total = data.reduce((sum, d) => sum + d.value, 0);
  if (!total) return <EmptyState title={t("No data yet.")} className="py-6" />;
  return <figure className="m-0 flex flex-col items-center gap-4 sm:flex-row">
    <div className="relative size-40 shrink-0" aria-hidden="true" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer={false}>
          <Pie isAnimationActive={false} data={data} dataKey="value" nameKey="label" innerRadius={48} outerRadius={72} paddingAngle={2} stroke="none">
            {data.map((d, i) => <Cell key={d.label} fill={SERIES[i % SERIES.length]} />)}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><span className="text-2xl font-semibold tabular-nums">{num(total)}</span></div>
    </div>
    <ul className="w-full space-y-2 text-sm">
      {data.map((d, i) => <li key={d.label} className="flex items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: SERIES[i % SERIES.length] }} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{d.label}</span>
        <span className="font-semibold tabular-nums">{num(d.value)}</span>
      </li>)}
    </ul>
    <SrTable caption={caption} data={data} valueLabel={t("Count")} />
  </figure>;
}

export function Trend({ data, caption }: { data: Datum[]; caption: string }) {
  const { t } = useAdmin();
  if (!data.length) return <EmptyState title={t("No data yet.")} className="py-6" />;
  return <figure className="m-0" dir="ltr">
    <div className="h-[220px]" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -24 }} accessibilityLayer={false}>
          <defs><linearGradient id="admin-trend" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--notch-primary)" stopOpacity={0.3} /><stop offset="100%" stopColor="var(--notch-primary)" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid vertical={false} stroke={grid} />
          <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: grid }} />
          <YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} width={48} />
          <Tooltip contentStyle={tooltipStyle} />
          <Area isAnimationActive={false} type="monotone" dataKey="value" name={t("Count")} stroke="var(--notch-primary)" strokeWidth={2} fill="url(#admin-trend)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
    <SrTable caption={caption} data={data} valueLabel={t("Count")} />
  </figure>;
}
