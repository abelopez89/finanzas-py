'use client';

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';

export type MovimientoDiario = {
  /** yyyy-MM-dd */
  fechaISO: string;
  /** Etiqueta del eje: el número de día ("27", "28", … "26"). */
  dia: string;
  /** Etiqueta del tooltip: "lun 1/12". */
  etiqueta: string;
  ingresos: number;
  /** Negativo a propósito: las barras de egreso crecen hacia abajo. */
  egresos: number;
};

const fmtCorto = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1_000_000 ? `${(a / 1_000_000).toFixed(1)}M` : a >= 1000 ? `${Math.round(a / 1000)}k` : `${a}`;
  return v < 0 ? `-${s}` : s;
};

/**
 * Barras divergentes por día del período: ingresos hacia arriba, egresos
 * hacia abajo. La dirección (y no solo el color) distingue las dos series,
 * porque verde y rojo se confunden con daltonismo rojo-verde.
 */
export default function BarChartMovimientosDiarios({
  data,
  hoyDia,
}: {
  data: MovimientoDiario[];
  /** Día de hoy en el eje, para marcar hasta dónde llegó el período. */
  hoyDia: string | null;
}) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart
        data={data}
        stackOffset="sign"
        barCategoryGap={2}
        margin={{ top: 4, right: 4, left: -6, bottom: 0 }}
      >
        <CartesianGrid vertical={false} stroke="#E2E7ED" />
        <XAxis
          dataKey="dia"
          tick={{ fontSize: 10, fill: '#7A8899' }}
          axisLine={{ stroke: '#E2E7ED' }}
          tickLine={false}
          interval="preserveStartEnd"
          minTickGap={4}
        />
        <YAxis
          tick={{ fontSize: 11, fill: '#7A8899' }}
          tickFormatter={fmtCorto}
          axisLine={false}
          tickLine={false}
          width={48}
        />
        <Tooltip
          labelFormatter={(_, payload) => payload?.[0]?.payload?.etiqueta ?? ''}
          formatter={(v: number) => `₲ ${Math.abs(v).toLocaleString('es-PY')}`}
          contentStyle={{
            borderRadius: 10,
            border: '1px solid #E2E7ED',
            fontSize: 13,
            boxShadow: '0 4px 16px rgba(11,18,32,0.08)',
          }}
          cursor={{ fill: 'rgba(11,18,32,0.04)' }}
        />
        <Legend
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 12, paddingTop: 8, color: '#556479' }}
        />
        <ReferenceLine y={0} stroke="#C5CDD6" />
        {hoyDia && (
          <ReferenceLine
            x={hoyDia}
            stroke="#A66A15"
            strokeDasharray="3 3"
            label={{ value: 'hoy', position: 'insideTopRight', fontSize: 10, fill: '#845311' }}
          />
        )}
        <Bar dataKey="ingresos" stackId="d" fill="#17603F" name="Ingresos" radius={[3, 3, 0, 0]} />
        <Bar dataKey="egresos" stackId="d" fill="#B4322B" name="Egresos" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
