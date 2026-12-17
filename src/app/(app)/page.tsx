import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getCurrentAccountId } from '@/lib/supabase/account';
import { saldoConReservas } from '@/lib/fund';
import SaldoReservado from '@/components/ui/SaldoReservado';
import {
  getInicioPeriodoActual,
  getPeriodosAnteriores,
  toISODate,
  formatPeriodoCorto,
  formatPeriodoLabel,
  ordenDiaPeriodo,
  fechaDeEntry,
  fechaISODeEntry,
  getFinPeriodo,
} from '@/lib/period';
import { addDays, format } from 'date-fns';
import { es } from 'date-fns/locale';
import BarChartIngresosEgresos from '@/components/BarChartIngresosEgresos';
import BarChartMovimientosDiarios, {
  type MovimientoDiario,
} from '@/components/BarChartMovimientosDiarios';
import CategoriaBarras from '@/components/CategoriaBarras';
import RescatadoPorMetodo, {
  type GastoRescatado,
  type GrupoRescatadoPorMetodo,
} from '@/components/RescatadoPorMetodo';
import PanelRescateHoy, {
  type GastoPendienteHoy,
  type CuentaRescate,
} from '@/components/PanelRescateHoy';
import Money from '@/components/ui/Money';
import StatusPill, { ESTADO_BARRA } from '@/components/ui/StatusPill';
import { Section, EmptyState, Aviso } from '@/components/ui/Layout';
import { cambiarEstadoGasto } from '@/lib/actions/entries';
import PanelPendientesSalario from '@/components/PanelPendientesSalario';
import { obtenerPendientesSalario } from '@/lib/salario';
import { marcarDescuentoPagado } from '@/lib/actions/salario';

function periodoKeyFor(fechaStr: string): string {
  return toISODate(getInicioPeriodoActual(new Date(`${fechaStr}T00:00:00Z`)));
}

export default async function DashboardPage() {
  const accountId = await getCurrentAccountId();
  const supabase = createSupabaseServerClient();

  if (!accountId) {
    return (
      <Aviso tono="alerta">
        No encontramos una cuenta vinculada a esta sesión. Cerrá sesión y volvé a entrar.
      </Aviso>
    );
  }

  const periodoActual = getInicioPeriodoActual();
  const periodoActualISO = toISODate(periodoActual);
  const hoyISO = toISODate(new Date());

  const [
    { data: movimientos },
    { data: pendientes },
    { data: gastosPeriodoConCategoria },
    { data: pagadosDelMes },
    { data: pendientesTodos },
    pendientesSalario,
    { data: ingresosPendientes },
  ] = await Promise.all([
    supabase.from('fund_movements').select('*').eq('account_id', accountId).order('fecha'),
    supabase
      .from('expense_entries')
      .select('*, payment_methods(nombre)')
      .eq('account_id', accountId)
      .eq('periodo', periodoActualISO)
      .neq('estado', 'pagado'),
    supabase
      .from('expense_entries')
      .select('monto, category_id, categories(nombre)')
      .eq('account_id', accountId)
      .eq('periodo', periodoActualISO),
    supabase
      .from('expense_entries')
      .select('monto')
      .eq('account_id', accountId)
      .eq('periodo', periodoActualISO)
      .eq('estado', 'pagado'),
    // Sin filtro de período: acá es donde se detectan los atrasados de
    // meses anteriores, no solo lo del período vigente.
    // La cuenta de rescate se lee en vivo desde el método (no se congela
    // en el gasto): "Para rescatar" agrupa por ella.
    supabase
      .from('expense_entries')
      .select(
        '*, payment_methods(nombre, rescue_accounts(id, nombre, banco, numero_cuenta))'
      )
      .eq('account_id', accountId)
      .eq('estado', 'pendiente'),
    // Módulo aparte (descuentos de salario): solo recordatorio, no entra
    // en ninguna de las cifras del fondo de esta página.
    obtenerPendientesSalario(supabase, accountId, periodoActualISO),
    // Para la parte prevista del gráfico diario: mismo criterio que
    // Previsiones (pendientes de este período o anteriores).
    supabase
      .from('income_entries')
      .select('monto, periodo, dia, es_extra, fecha_aplicacion')
      .eq('account_id', accountId)
      .lte('periodo', periodoActualISO)
      .eq('estado', 'pendiente'),
  ]);

  // El número grande es el total (lo que hay en el fondo); lo bloqueado
  // hasta su fecha se avisa aparte, con el disponible (ver fund.ts).
  const saldo = saldoConReservas(movimientos ?? [], hoyISO);
  const saldoActual = saldo.total;

  const pendientesOrdenados = [...(pendientes ?? [])].sort(
    (a, b) => ordenDiaPeriodo(a.dia) - ordenDiaPeriodo(b.dia)
  );
  const totalPendiente = pendientesOrdenados.reduce((a, g) => a + Number(g.monto), 0);
  const totalPagado = (pagadosDelMes ?? []).reduce((a, g) => a + Number(g.monto), 0);

  // Fecha real de cada pendiente: los extras la tienen explícita, los
  // regulares se derivan del período (ciclo 27-26) y el día.
  const pendientesConFecha = (pendientesTodos ?? []).map((g: any) => ({
    ...g,
    fechaISO:
      g.es_extra && g.fecha_vencimiento
        ? g.fecha_vencimiento
        : toISODate(fechaDeEntry(g.periodo, g.dia)),
  }));

  const vencenHoy = pendientesConFecha
    .filter((g) => g.fechaISO === hoyISO)
    .sort((a, b) => (a.payment_methods?.nombre ?? '').localeCompare(b.payment_methods?.nombre ?? '', 'es'));
  const atrasados = pendientesConFecha.filter((g) => g.fechaISO < hoyISO);

  const cuentaRescateDe = (g: any): CuentaRescate | null => {
    const c = g.payment_methods?.rescue_accounts;
    return c
      ? { id: c.id, nombre: c.nombre, banco: c.banco ?? null, numeroCuenta: c.numero_cuenta ?? null }
      : null;
  };

  const vencenHoyItems: GastoPendienteHoy[] = vencenHoy.map((g) => ({
    id: g.id,
    nombre: g.nombre,
    monto: Number(g.monto),
    esExtra: g.es_extra,
    metodoNombre: g.payment_methods?.nombre ?? null,
    cuentaRescate: cuentaRescateDe(g),
    atrasado: false,
  }));
  const atrasadosItems: GastoPendienteHoy[] = atrasados.map((g) => ({
    id: g.id,
    nombre: g.nombre,
    monto: Number(g.monto),
    esExtra: g.es_extra,
    metodoNombre: g.payment_methods?.nombre ?? null,
    cuentaRescate: cuentaRescateDe(g),
    atrasado: true,
  }));

  // "Próximos" excluye lo que ya está en el resumen de rescate de hoy.
  const proximosOrdenados = pendientesOrdenados.filter(
    (g) => g.estado !== 'pendiente' || !vencenHoy.some((v) => v.id === g.id)
  );

  // Ingresos vs egresos por período de facturación (no mes calendario)
  const buckets = new Map<string, { ingresos: number; egresos: number }>();
  for (const m of movimientos ?? []) {
    const key = periodoKeyFor(m.fecha);
    const b = buckets.get(key) ?? { ingresos: 0, egresos: 0 };
    if (m.tipo === 'egreso') b.egresos += Number(m.monto);
    else b.ingresos += Number(m.monto);
    buckets.set(key, b);
  }
  const chartData = getPeriodosAnteriores(6).map((p) => {
    const b = buckets.get(toISODate(p)) ?? { ingresos: 0, egresos: 0 };
    return { periodo: formatPeriodoCorto(p), ingresos: b.ingresos, egresos: b.egresos };
  });

  // Movimientos del fondo por día del período vigente (27→26), para ver en
  // qué días sale la plata. Lo ejecutado se lee de fund_movements, así que
  // un gasto cuenta el día en que se rescató, no el de su vencimiento; y
  // como en el gráfico por período, todo lo que no es egreso (ingreso,
  // interés, saldo inicial) suma como ingreso.
  // Lo previsto son los gastos pendientes (los rescatados ya están en
  // fund_movements) y los ingresos pendientes, en su fecha. Un atrasado sin
  // resolver se dibuja hoy: es lo más temprano que puede salir o entrar, y
  // dejarlo en su fecha vieja lo mostraría como si ya hubiera pasado.
  const finPeriodoISO = toISODate(getFinPeriodo(periodoActual));
  const porDia = new Map<
    string,
    { ingresos: number; egresos: number; ingresosPrevistos: number; egresosPrevistos: number }
  >();
  const delDia = (iso: string) => {
    const d = porDia.get(iso) ?? { ingresos: 0, egresos: 0, ingresosPrevistos: 0, egresosPrevistos: 0 };
    porDia.set(iso, d);
    return d;
  };
  for (const m of movimientos ?? []) {
    if (m.fecha < periodoActualISO || m.fecha > finPeriodoISO) continue;
    const d = delDia(m.fecha);
    if (m.tipo === 'egreso') d.egresos += Number(m.monto);
    else d.ingresos += Number(m.monto);
  }
  const fechaPrevista = (fechaISO: string) => (fechaISO < hoyISO ? hoyISO : fechaISO);
  for (const g of pendientesConFecha) {
    if (g.periodo > periodoActualISO) continue;
    const iso = fechaPrevista(g.fechaISO);
    if (iso > finPeriodoISO) continue;
    delDia(iso).egresosPrevistos += Number(g.monto);
  }
  for (const i of ingresosPendientes ?? []) {
    const iso = fechaPrevista(
      i.es_extra && i.fecha_aplicacion ? i.fecha_aplicacion : fechaISODeEntry(i.periodo, i.dia)
    );
    if (iso > finPeriodoISO) continue;
    delDia(iso).ingresosPrevistos += Number(i.monto);
  }
  const movimientosDiarios: MovimientoDiario[] = [];
  for (let f = periodoActual; toISODate(f) <= finPeriodoISO; f = addDays(f, 1)) {
    const iso = toISODate(f);
    const d = porDia.get(iso);
    movimientosDiarios.push({
      fechaISO: iso,
      dia: String(f.getDate()),
      etiqueta: format(f, 'EEE d/MM', { locale: es }),
      ingresos: d?.ingresos ?? 0,
      ingresosPrevistos: d?.ingresosPrevistos ?? 0,
      egresos: -(d?.egresos ?? 0),
      egresosPrevistos: -(d?.egresosPrevistos ?? 0),
    });
  }
  const hoyEnPeriodo = movimientosDiarios.find((d) => d.fechaISO === hoyISO);
  const egresoTotalDia = (d: MovimientoDiario) => -(d.egresos + d.egresosPrevistos);
  const diasMayorEgreso = movimientosDiarios
    .filter((d) => egresoTotalDia(d) > 0)
    .sort((a, b) => egresoTotalDia(b) - egresoTotalDia(a))
    .slice(0, 3);
  const totalEgresosPeriodo = movimientosDiarios.reduce((a, d) => a + egresoTotalDia(d), 0);

  // Gastos del período por categoría
  const categoriaBuckets = new Map<string, number>();
  for (const g of gastosPeriodoConCategoria ?? []) {
    const nombre = (g as any).categories?.nombre ?? 'Sin categoría';
    categoriaBuckets.set(nombre, (categoriaBuckets.get(nombre) ?? 0) + Number(g.monto));
  }
  const categoriaChartData = Array.from(categoriaBuckets.entries())
    .map(([categoria, monto]) => ({ categoria, monto }))
    .sort((a, b) => b.monto - a.monto);

  // Gastos ya rescatados del período (la plata salió del fondo, pero el
  // gasto todavía no se marcó "pagado"): agrupados por método de pago, con
  // el detalle de cada gasto para el desplegable del dashboard.
  const rescatadoPorMetodo = new Map<
    string,
    Omit<GrupoRescatadoPorMetodo, 'id'>
  >();
  for (const g of pendientesOrdenados) {
    if (g.estado !== 'rescatado') continue;
    const key = g.payment_method_id ?? 'sin-metodo';
    const nombre = (g as any).payment_methods?.nombre ?? 'Sin método';
    const actual = rescatadoPorMetodo.get(key) ?? {
      nombre,
      total: 0,
      gastos: [] as GastoRescatado[],
    };
    actual.total += Number(g.monto);
    actual.gastos.push({
      id: g.id,
      nombre: g.nombre,
      monto: Number(g.monto),
      dia: g.dia,
      es_extra: g.es_extra,
    });
    rescatadoPorMetodo.set(key, actual);
  }
  const rescatadoPorMetodoOrdenado: GrupoRescatadoPorMetodo[] = Array.from(
    rescatadoPorMetodo.entries()
  )
    .map(([id, m]) => ({ id, ...m }))
    .sort((a, b) => b.total - a.total);

  return (
    <div>
      {/* ---------- Saldo del fondo: la cifra que se viene a ver ---------- */}
      <section className="mb-6 overflow-hidden rounded-card bg-ink px-5 py-6 text-white sm:px-7 sm:py-8">
        <p className="text-[11px] uppercase tracking-[0.14em] text-ink-300">Saldo del fondo</p>
        <p className="mt-2 font-mono text-[34px] font-semibold leading-none tracking-tight sm:text-[44px]">
          <span className="mr-2 text-[0.5em] font-normal text-ink-300">₲</span>
          {new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 }).format(
            Math.round(saldoActual)
          )}
        </p>
        <SaldoReservado saldo={saldo} />
        <p className="mt-3 text-[13px] text-ink-300">{formatPeriodoLabel(periodoActual)}</p>
      </section>

      {/* ---------- Rescate de hoy: lo primero que hay que resolver ---------- */}
      <PanelRescateHoy
        vencenHoy={vencenHoyItems}
        atrasados={atrasadosItems}
        cambiarEstadoGasto={cambiarEstadoGasto}
      />

      {/* ---------- Pendientes del salario (solo si hay) ---------- */}
      <PanelPendientesSalario
        pendientes={pendientesSalario}
        periodoISO={periodoActualISO}
        hoyISO={hoyISO}
        marcarPagado={marcarDescuentoPagado}
      />

      {/* ---------- Dos cifras de contexto ---------- */}
      <div className="mb-8 grid grid-cols-2 gap-3">
        <div className="card p-4">
          <p className="text-[11px] uppercase tracking-wide text-ink-400">Pendiente del mes</p>
          <Money value={totalPendiente} size="lg" className="mt-1.5 block font-semibold text-ink" />
          <p className="mt-1 text-xs text-ink-400">
            {pendientesOrdenados.length} sin pagar
          </p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] uppercase tracking-wide text-ink-400">Pagado del mes</p>
          <Money value={totalPagado} size="lg" className="mt-1.5 block font-semibold text-pine-700" />
          <p className="mt-1 text-xs text-ink-400">
            {(pagadosDelMes ?? []).length} {(pagadosDelMes ?? []).length === 1 ? 'gasto' : 'gastos'}
          </p>
        </div>
      </div>

      {/* ---------- Rescatado del mes, agrupado por método de pago ---------- */}
      {rescatadoPorMetodoOrdenado.length > 0 && (
        <Section titulo="Rescatado del mes, por método de pago">
          <RescatadoPorMetodo
            grupos={rescatadoPorMetodoOrdenado}
            cambiarEstadoGasto={cambiarEstadoGasto}
          />
        </Section>
      )}

      {/* ---------- Próximos vencimientos (sin lo que ya está en "rescate de hoy") ---------- */}
      <Section titulo="Próximos vencimientos">
        <ul className="card divide-y divide-line overflow-hidden">
          {proximosOrdenados.slice(0, 6).map((g) => (
            <li key={g.id} className="flex items-center gap-3 px-4 py-3">
              <span
                className={`h-8 w-1 shrink-0 rounded-full ${ESTADO_BARRA[g.estado] ?? ESTADO_BARRA.pendiente}`}
              />
              <span className="w-8 shrink-0 text-center font-mono text-sm font-semibold text-ink-500">
                {g.dia}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">
                  {g.nombre}
                  {g.es_extra && <span className="ml-1.5 text-xs text-ink-400">extra</span>}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <Money value={g.monto} className="font-medium text-ink" />
                <div className="mt-0.5">
                  <StatusPill estado={g.estado} />
                </div>
              </div>
            </li>
          ))}
          {proximosOrdenados.length === 0 && (
            <EmptyState mensaje="No queda nada pendiente en este período." />
          )}
        </ul>
      </Section>

      {/* ---------- Gráficos ---------- */}
      <Section titulo="Ingresos y egresos · últimos 6 períodos">
        <div className="card p-3 sm:p-4">
          <BarChartIngresosEgresos data={chartData} />
        </div>
      </Section>

      <Section titulo="Movimientos del fondo por día · período actual">
        <div className="card p-3 sm:p-4">
          {porDia.size > 0 ? (
            <>
              <BarChartMovimientosDiarios
                data={movimientosDiarios}
                hoyDia={hoyEnPeriodo?.dia ?? null}
              />
              {diasMayorEgreso.length > 0 && (
                <div className="mt-4 border-t border-line pt-3">
                  <p className="mb-2 text-[11px] uppercase tracking-wide text-ink-400">
                    Días con más egresos (ejecutado + previsto)
                  </p>
                  <ul className="space-y-1.5">
                    {diasMayorEgreso.map((d) => (
                      <li key={d.fechaISO} className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="text-ink">
                          {d.etiqueta}
                          {totalEgresosPeriodo > 0 && (
                            <span className="ml-2 text-xs text-ink-400">
                              {Math.round((egresoTotalDia(d) / totalEgresosPeriodo) * 100)}% del período
                            </span>
                          )}
                          {d.egresosPrevistos < 0 && (
                            <span className="ml-2 text-xs text-ink-400">
                              {d.egresos < 0 ? 'parte previsto' : 'previsto'}
                            </span>
                          )}
                        </span>
                        <Money value={egresoTotalDia(d)} className="font-medium text-brick-700" />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <EmptyState mensaje="Todavía no hay movimientos del fondo en este período." />
          )}
        </div>
      </Section>

      <Section titulo="Gastos del período por categoría">
        <div className="card p-3 sm:p-4">
          {categoriaChartData.length > 0 ? (
            <CategoriaBarras data={categoriaChartData} />
          ) : (
            <EmptyState mensaje="Todavía no hay gastos categorizados en este período." />
          )}
        </div>
      </Section>
    </div>
  );
}
