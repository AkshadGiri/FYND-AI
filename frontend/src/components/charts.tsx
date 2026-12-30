import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { STRATEGY_COLOR, STRATEGY_LABEL } from "@/lib/utils";

const axis = { stroke: "#9CA3B8", fontSize: 11, tickLine: false, axisLine: false } as const;
const tooltipStyle = { contentStyle: { background: "#171D2D", border: "1px solid rgb(148 163 184 / .24)", borderRadius: 8, fontSize: 12 }, labelStyle: { color: "#F4F5FA" }, itemStyle: { color: "#F4F5FA" } };

/** Grouped bars: one group per metric, one bar per strategy (color follows the strategy, not its rank). */
export function StrategyBars({ data, strategies, height = 280 }: { data: Record<string, number | string | null>[]; strategies: string[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} barGap={2} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke="rgb(148 163 184 / .12)" />
        <XAxis dataKey="metric" {...axis} />
        <YAxis domain={[0, 1]} {...axis} width={32} />
        <Tooltip {...tooltipStyle} cursor={{ fill: "rgb(148 163 184 / .06)" }} formatter={(v) => (typeof v === "number" ? v.toFixed(3) : "—")} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#9CA3B8" }} />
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
        <CartesianGrid vertical={false} stroke="rgb(148 163 184 / .12)" />
        <XAxis dataKey="label" {...axis} />
        <YAxis domain={[0, 1]} {...axis} width={32} />
        <Tooltip {...tooltipStyle} formatter={(v) => (typeof v === "number" ? v.toFixed(3) : "—")} />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, color: "#9CA3B8" }} />
        {strategies.map((s) => (
          <Line key={s} dataKey={s} name={STRATEGY_LABEL[s] ?? s} stroke={STRATEGY_COLOR[s]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#121725" }} activeDot={{ r: 5 }} connectNulls />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
