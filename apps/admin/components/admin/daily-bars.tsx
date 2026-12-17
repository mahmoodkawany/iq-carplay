'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const numFmt = new Intl.NumberFormat('ar-IQ-u-nu-latn');

/** Single-series daily bars: one hue, thin marks, recessive grid, hover tooltip. */
export function DailyBars({
  data,
  unit,
  label,
}: {
  data: { day: string; value: number }[];
  unit?: string;
  label: string;
}) {
  const fmt = (v: number) => `${numFmt.format(v)}${unit ? ` ${unit}` : ''}`;
  return (
    <div className="h-56 w-full" dir="ltr" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="#262e38" strokeDasharray="0" />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={{ stroke: '#34404d' }}
            tick={{ fill: '#8b97a8', fontSize: 11 }}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis
            orientation="right"
            width={64}
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#8b97a8', fontSize: 11 }}
            tickFormatter={(v: number) => numFmt.format(v)}
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: 'rgba(47,124,246,0.08)' }}
            contentStyle={{ background: '#1d232b', border: '1px solid #34404d', borderRadius: 8, color: '#e6ebf2', direction: 'rtl' }}
            labelStyle={{ color: '#8b97a8' }}
            formatter={(v) => [fmt(Number(v)), label]}
          />
          <Bar dataKey="value" fill="#2f7cf6" radius={[4, 4, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
