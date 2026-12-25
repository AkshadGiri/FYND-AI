import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { STRATEGY_COLOR, STRATEGY_LABEL } from "@/lib/utils";

const axis = { stroke: "hsl(240 5% 40%)", fontSize: 11, tickLine: false, axisLine: false } as const;
const tooltipStyle = { contentStyle: { background: "#1b1b21", border: "1px solid #2c2c35", borderRadius: 8, fontSize: 12 }, labelStyle: { color: "#efefef" }, itemStyle: { color: "#cfcfd6" } };

/** Grouped bars: one group per metric, one bar per strategy (color follows the strategy, not its rank). */
export function StrategyBars({ data, strategies, height = 280 }: { data: Record<string, number | string | null>[]; strategies: string[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} barGap={2} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke="hsl(240 6% 16%)" />
        <XAxis dataKey="metric" {...axis} />
        <YAxis domain={[0, 1]} {...axis} width={32} />
        <Tooltip {...tooltipStyle} cursor={{ fill: "hsl(240 6% 14%)" }} formatter={(v) => (typeof v === "number" ? v.toFixed(3) : "—")} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#9c9c9c" }} />
        {strategies.map((s) => (
          <Bar key={s} dataKey={s} name={STRATEGY_LABEL[s] ?? s} fill={STRATEGY_COLOR[s]} radius={[4, 4, 0, 0]} maxBarSize={22} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Metric trend across evaluation runs, one line per strategy. */
export function TrendLines({ data, strategies, height = 240 }: { data: Record<string, number | string | null>[]; strategies: string[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data}>
        <CartesianGrid vertical={false} stroke="hsl(240 6% 16%)" />
        <XAxis dataKey="label" {...axis} />
        <YAxis domain={[0, 1]} {...axis} width={32} />
        <Tooltip {...tooltipStyle} formatter={(v) => (typeof v === "number" ? v.toFixed(3) : "—")} />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, color: "#9c9c9c" }} />
        {strategies.map((s) => (
          <Line key={s} dataKey={s} name={STRATEGY_LABEL[s] ?? s} stroke={STRATEGY_COLOR[s]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#16161a" }} activeDot={{ r: 5 }} connectNulls />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
