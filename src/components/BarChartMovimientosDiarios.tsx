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
  Rectangle,
  type TooltipProps,
} from 'recharts';

export type MovimientoDiario = {
  /** yyyy-MM-dd */
  fechaISO: string;
  /** Etiqueta del eje: el número de día ("27", "28", … "26"). */
  dia: string;
  /** Etiqueta del tooltip: "lun 1/12". */
  etiqueta: string;
  /** Ya registrado en fund_movements. */
  ingresos: number;
  /** Ingresos pendientes de confirmar, en su fecha. */
  ingresosPrevistos: number;
  /** Negativo a propósito: las barras de egreso crecen hacia abajo. */
  egresos: number;
  /** Gastos pendientes de rescatar, en su fecha (negativo, igual que egresos). */
  egresosPrevistos: number;
};

const PINO = '#17603F';
const PINO_CLARO = '#A8D1BC';
const LADRILLO = '#B4322B';
const LADRILLO_CLARO = '#EBB3AF';

const fmtCorto = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1_000_000 ? `${(a / 1_000_000).toFixed(1)}M` : a >= 1000 ? `${Math.round(a / 1000)}k` : `${a}`;
  return v < 0 ? `-${s}` : s;
};

const fmtGs = (v: number) => `₲ ${Math.round(Math.abs(v)).toLocaleString('es-PY')}`;

/**
 * Lo ejecutado va pegado al eje y lo previsto apilado por fuera: así el
 * extremo redondeado tiene que ir en el segmento exterior de cada día, y
 * el de lo ejecutado solo se redondea si ese día no hay nada previsto.
 */
function segmento(clave: 'ingresos' | 'egresos', previsto: boolean) {
  return function Segmento(props: any) {
    const d: MovimientoDiario = props.payload;
    const exterior = previsto || (clave === 'ingresos' ? d.ingresosPrevistos : d.egresosPrevistos) === 0;
    return <Rectangle {...props} radius={exterior ? [3, 3, 0, 0] : 0} />;
  };
}

function Fila({ color, texto, valor }: { color: string; texto: string; valor: number }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-1.5 text-ink-500">
        <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
        {texto}
      </span>
      <span className="font-mono text-ink">{fmtGs(valor)}</span>
    </div>
  );
}

function TooltipDia({ active, payload }: TooltipProps<number, string>) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload as MovimientoDiario;
  const neto = d.ingresos + d.ingresosPrevistos + d.egresos + d.egresosPrevistos;
  const filas = [
    { color: PINO, texto: 'Ingresos', valor: d.ingresos },
    { color: PINO_CLARO, texto: 'Ingresos previstos', valor: d.ingresosPrevistos },
    { color: LADRILLO, texto: 'Egresos', valor: d.egresos },
    { color: LADRILLO_CLARO, texto: 'Egresos previstos', valor: d.egresosPrevistos },
  ].filter((f) => f.valor !== 0);
  return (
    <div className="min-w-[200px] rounded-[10px] border border-line bg-white px-3 py-2 text-[13px] shadow-[0_4px_16px_rgba(11,18,32,0.08)]">
      <p className="mb-1 font-medium text-ink">{d.etiqueta}</p>
      {filas.length === 0 ? (
        <p className="text-ink-400">Sin movimientos</p>
      ) : (
        <div className="space-y-0.5">
          {filas.map((f) => (
            <Fila key={f.texto} {...f} />
          ))}
          {filas.length > 1 && (
            <div className="mt-1 flex justify-between gap-4 border-t border-line pt-1">
              <span className="text-ink-500">Neto</span>
              <span className="font-mono text-ink">
                {neto < 0 ? '−' : ''}
                {fmtGs(neto)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Barras divergentes por día del período: ingresos hacia arriba, egresos
 * hacia abajo. La dirección (y no solo el color) distingue las dos series,
 * porque verde y rojo se confunden con daltonismo rojo-verde. Lo previsto
 * (pendiente) va en el tono claro de la misma serie, apilado sobre lo ya
 * ejecutado.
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
    <ResponsiveContainer width="100%" height={280}>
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
        <Tooltip content={<TooltipDia />} cursor={{ fill: 'rgba(11,18,32,0.04)' }} />
        <Legend
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
          // El texto va en tinta, no en el color de la serie: en los tonos
          // claros de lo previsto no se leía.
          formatter={(valor: string) => <span style={{ color: '#556479' }}>{valor}</span>}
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
        <Bar dataKey="ingresos" stackId="d" fill={PINO} name="Ingresos" shape={segmento('ingresos', false)} />
        <Bar
          dataKey="ingresosPrevistos"
          stackId="d"
          fill={PINO_CLARO}
          name="Ingresos previstos"
          shape={segmento('ingresos', true)}
        />
        <Bar dataKey="egresos" stackId="d" fill={LADRILLO} name="Egresos" shape={segmento('egresos', false)} />
        <Bar
          dataKey="egresosPrevistos"
          stackId="d"
          fill={LADRILLO_CLARO}
          name="Egresos previstos"
          shape={segmento('egresos', true)}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
