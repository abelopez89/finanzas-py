'use client';

import { useState, useMemo } from 'react';
import LineChartSaldoProyectado from '@/components/LineChartSaldoProyectado';
import Money from '@/components/ui/Money';
import MontoInput from '@/components/MontoInput';
import { Section, Aviso } from '@/components/ui/Layout';
import { formatFechaDMA } from '@/lib/period';

const nf = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 });
const gs = (n: number) => `₲ ${nf.format(Math.round(n))}`;

export type FilaPrevision = {
  periodoISO: string;
  label: string;
  labelLargo: string;
  ingresos: number;
  gastos: number;
  tieneExtra: boolean;
  /** Plata del fondo que sigue bloqueada al cierre de esta fila (ingreso
   *  cobrado antes de su fecha): está incluida en el saldo, pero no se usa. */
  bloqueado?: number;
  /** Lo bloqueado que se libera en este período (ya sumado al saldo antes). */
  seLibera?: number;
};

const TODOS_LOS_PERIODOS = 'todos';

type Simulacion = {
  id: number;
  nombre: string;
  monto: number;
  // El ISO de una fila puntual, o el literal TODOS_LOS_PERIODOS para una
  // compra que se repite en cada período proyectado (ej: una cuota o
  // suscripción nueva que todavía no está en ninguna plantilla).
  periodoISO: string;
  tipo: 'gasto' | 'ingreso';
};

/**
 * Proyección con simulaciones temporales. Las simulaciones viven solo en
 * memoria: sirven para tantear una compra futura sin ensuciar Extras, y
 * desaparecen al recargar la página.
 */
export default function PrevisionesSimulador({
  filas,
  saldoInicialProyeccion,
  saldoHoy,
  bloqueadoHoy = 0,
  bloqueadoHasta = null,
}: {
  filas: FilaPrevision[];
  /** Saldo proyectado al cierre del período vigente (punto de arranque). */
  saldoInicialProyeccion: number;
  /** Saldo real del fondo hoy, ya con saldo inicial, ingresos confirmados,
   *  rescates e intereses aplicados. */
  saldoHoy: number;
  /** Parte de saldoHoy bloqueada hasta bloqueadoHasta (ver fund.ts). */
  bloqueadoHoy?: number;
  bloqueadoHasta?: string | null;
}) {
  const [simulaciones, setSimulaciones] = useState<Simulacion[]>([]);
  const [nombre, setNombre] = useState('');
  const [montoTexto, setMontoTexto] = useState('');
  const [periodoISO, setPeriodoISO] = useState(filas[1]?.periodoISO ?? filas[0]?.periodoISO ?? '');
  const [tipo, setTipo] = useState<'gasto' | 'ingreso'>('gasto');
  // Se usa para reiniciar el MontoInput después de agregar
  const [formKey, setFormKey] = useState(0);

  function agregar() {
    const monto = Number(montoTexto);
    if (!monto || !periodoISO) return;
    setSimulaciones((prev) => [
      ...prev,
      { id: Date.now(), nombre: nombre.trim() || 'Simulación', monto, periodoISO, tipo },
    ]);
    setNombre('');
    setMontoTexto('');
    setFormKey((k) => k + 1);
  }

  function quitar(id: number) {
    setSimulaciones((prev) => prev.filter((s) => s.id !== id));
  }

  // Recalcula el saldo acumulado incluyendo las simulaciones del período
  const proyeccion = useMemo(() => {
    let acumulado = saldoInicialProyeccion;
    return filas.map((f, idx) => {
      const simsDelPeriodo = simulaciones.filter(
        (s) => s.periodoISO === f.periodoISO || s.periodoISO === TODOS_LOS_PERIODOS
      );
      const simGastos = simsDelPeriodo
        .filter((s) => s.tipo === 'gasto')
        .reduce((a, s) => a + s.monto, 0);
      const simIngresos = simsDelPeriodo
        .filter((s) => s.tipo === 'ingreso')
        .reduce((a, s) => a + s.monto, 0);

      const ingresos = f.ingresos + simIngresos;
      const gastos = f.gastos + simGastos;

      // El primer período ya parte del saldo real; los siguientes acumulan
      if (idx === 0) {
        acumulado = saldoInicialProyeccion - simGastos + simIngresos;
      } else {
        acumulado = acumulado + ingresos - gastos;
      }

      return {
        ...f,
        ingresos,
        gastos,
        saldo: acumulado,
        tieneSimulacion: simsDelPeriodo.length > 0,
      };
    });
  }, [filas, simulaciones, saldoInicialProyeccion]);

  const chartData = proyeccion.map((f) => ({ periodo: f.label, saldo: f.saldo }));
  const primerNegativo = proyeccion.find((f) => f.saldo < 0);
  // El saldo incluye lo bloqueado: aunque el total dé positivo, si lo
  // disponible del período actual queda en negativo se estaría gastando
  // plata que todavía no se puede usar.
  const actual = proyeccion[0];
  const disponibleActualNegativo =
    !!actual && (actual.bloqueado ?? 0) > 0 && actual.saldo >= 0 && actual.saldo - (actual.bloqueado ?? 0) < 0;
  // Una simulación "todos los períodos" impacta una vez por cada fila
  // proyectada, así que el impacto neto total la cuenta esa cantidad de
  // veces (no una sola, como a las de un período puntual).
  const totalSimulado = simulaciones.reduce((a, s) => {
    const repeticiones = s.periodoISO === TODOS_LOS_PERIODOS ? filas.length : 1;
    const monto = s.monto * repeticiones;
    return a + (s.tipo === 'gasto' ? monto : -monto);
  }, 0);

  return (
    <div>
      {primerNegativo && (
        <div className="mb-6">
          <Aviso tono="error">
            El saldo proyectado se vuelve negativo en{' '}
            <strong className="font-semibold">{primerNegativo.labelLargo}</strong>.
          </Aviso>
        </div>
      )}

      {disponibleActualNegativo && (
        <div className="mb-6">
          <Aviso tono="alerta">
            Al cierre del período actual lo disponible queda en{' '}
            <strong className="font-semibold">{gs(actual.saldo - (actual.bloqueado ?? 0))}</strong>: estarías
            usando plata bloqueada{bloqueadoHasta ? ` hasta el ${formatFechaDMA(bloqueadoHasta)}` : ''}.
          </Aviso>
        </div>
      )}

      <Section titulo="Evolución del saldo">
        <div className="card p-3 sm:p-4">
          <LineChartSaldoProyectado data={chartData} />
        </div>
      </Section>

      {/* ---------------- Simulador ---------------- */}
      <Section titulo="Simular una compra">
        <div className="card p-4">
          <p className="mb-4 text-sm text-ink-500">
            Probá cómo impactaría un gasto o ingreso futuro. Elegí “Todos los períodos” para
            simular una compra mensual nueva que se repite en cada período de la proyección. Es
            solo un cálculo: no se guarda en ningún lado y se borra al recargar.
          </p>

          <div key={formKey} className="grid grid-cols-2 gap-3 sm:grid-cols-5 sm:items-end">
            <div className="col-span-2 sm:col-span-1">
              <label className="label" htmlFor="sim-nombre">
                Concepto
              </label>
              <input
                id="sim-nombre"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej: Viaje"
                className="field"
              />
            </div>
            <div>
              <label className="label">Monto</label>
              <MontoInputControlado value={montoTexto} onChange={setMontoTexto} />
            </div>
            <div>
              <label className="label" htmlFor="sim-tipo">
                Tipo
              </label>
              <select
                id="sim-tipo"
                value={tipo}
                onChange={(e) => setTipo(e.target.value as 'gasto' | 'ingreso')}
                className="field"
              >
                <option value="gasto">Gasto</option>
                <option value="ingreso">Ingreso</option>
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="label" htmlFor="sim-periodo">
                Período
              </label>
              <select
                id="sim-periodo"
                value={periodoISO}
                onChange={(e) => setPeriodoISO(e.target.value)}
                className="field"
              >
                <option value={TODOS_LOS_PERIODOS}>Todos los períodos</option>
                {filas.map((f, idx) => (
                  <option key={f.periodoISO} value={f.periodoISO}>
                    {idx === 0 ? 'Este período' : f.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <button type="button" onClick={agregar} className="btn-primary w-full">
                Simular
              </button>
            </div>
          </div>

          {simulaciones.length > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <div className="mb-3 flex items-baseline justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                  Simulaciones activas
                </p>
                <button
                  type="button"
                  onClick={() => setSimulaciones([])}
                  className="btn-row text-ink-400 hover:bg-canvas"
                >
                  Quitar todas
                </button>
              </div>
              <ul className="space-y-2">
                {simulaciones.map((s) => {
                  const esTodos = s.periodoISO === TODOS_LOS_PERIODOS;
                  const fila = filas.find((f) => f.periodoISO === s.periodoISO);
                  return (
                    <li
                      key={s.id}
                      className="flex items-center gap-3 rounded-lg bg-canvas px-3 py-2.5"
                    >
                      <span
                        className={`h-7 w-1 shrink-0 rounded-full ${
                          s.tipo === 'gasto' ? 'bg-brick-600' : 'bg-pine-600'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">{s.nombre}</p>
                        <p className="text-xs text-ink-400">
                          {esTodos
                            ? 'Todos los períodos · se repite cada mes'
                            : fila?.periodoISO === filas[0]?.periodoISO
                              ? 'Actual'
                              : fila?.label}
                        </p>
                      </div>
                      <Money
                        value={s.monto}
                        signo={s.tipo === 'gasto' ? 'egreso' : 'ingreso'}
                        className={`shrink-0 font-medium ${
                          s.tipo === 'gasto' ? 'text-brick-600' : 'text-pine-700'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => quitar(s.id)}
                        aria-label={`Quitar ${s.nombre}`}
                        className="shrink-0 rounded-md p-1.5 text-ink-400 transition-colors hover:bg-brick-50 hover:text-brick-600"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          className="h-4 w-4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.8}
                          strokeLinecap="round"
                        >
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-right text-sm text-ink-500">
                Impacto neto{' '}
                <Money
                  value={Math.abs(totalSimulado)}
                  signo={totalSimulado > 0 ? 'egreso' : 'ingreso'}
                  className={`font-semibold ${
                    totalSimulado > 0 ? 'text-brick-600' : 'text-pine-700'
                  }`}
                />
              </p>
            </div>
          )}
        </div>
      </Section>

      {/* ---------------- Detalle ---------------- */}
      <Section titulo="Detalle por período">
        <ul className="space-y-2 md:hidden">
          <li className="card border-ink-300 bg-canvas p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-ink">Saldo del fondo hoy</p>
                <p className="mt-0.5 text-xs text-ink-400">Punto de partida del cálculo</p>
                <NotaBloqueadoHoy monto={bloqueadoHoy} hasta={bloqueadoHasta} />
              </div>
              <Money value={saldoHoy} className="font-semibold text-ink" />
            </div>
          </li>
          {proyeccion.map((f, idx) => (
            <li
              key={f.periodoISO}
              className={`card p-4 ${f.saldo < 0 ? 'border-brick-100 bg-brick-50/40' : ''}`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">
                      {idx === 0 ? 'Resto del período' : f.label}
                    </span>
                    {f.tieneExtra && <Etiqueta tono="ochre">extra</Etiqueta>}
                    {f.tieneSimulacion && <Etiqueta tono="ink">simulado</Etiqueta>}
                  </div>
                  {idx === 0 && (
                    <p className="mt-0.5 text-xs text-ink-400">Solo lo que falta aplicar</p>
                  )}
                  <NotaBloqueadoFila fila={f} />
                </div>
                <Money
                  value={f.saldo}
                  className={`font-semibold ${f.saldo < 0 ? 'text-brick-600' : 'text-ink'}`}
                />
              </div>
              <div className="mt-2.5 flex gap-4 border-t border-line pt-2.5 text-xs">
                <span className="text-ink-400">
                  Ingresos <Money value={f.ingresos} size="sm" className="text-pine-700" />
                </span>
                <span className="text-ink-400">
                  Gastos <Money value={f.gastos} size="sm" className="text-brick-600" />
                </span>
              </div>
            </li>
          ))}
        </ul>

        <div className="hidden overflow-hidden rounded-card border border-line bg-surface shadow-card md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-canvas/60 text-left text-[11px] uppercase tracking-wider text-ink-500">
                <th className="px-4 py-2.5 font-semibold">Período</th>
                <th className="px-4 py-2.5 text-right font-semibold">Ingresos</th>
                <th className="px-4 py-2.5 text-right font-semibold">Gastos</th>
                <th className="px-4 py-2.5 text-right font-semibold">Saldo resultante</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr className="bg-canvas/70">
                <td className="px-4 py-3">
                  <span className="font-medium text-ink">Saldo del fondo hoy</span>
                  <span className="ml-2 text-xs text-ink-400">punto de partida</span>
                  <NotaBloqueadoHoy monto={bloqueadoHoy} hasta={bloqueadoHasta} />
                </td>
                <td className="px-4 py-3" />
                <td className="px-4 py-3" />
                <td className="px-4 py-3 text-right">
                  <Money value={saldoHoy} className="font-semibold text-ink" />
                </td>
              </tr>
              {proyeccion.map((f, idx) => (
                <tr
                  key={f.periodoISO}
                  className={f.saldo < 0 ? 'bg-brick-50/50' : 'hover:bg-canvas/50'}
                >
                  <td className="px-4 py-3">
                    <span className="mr-2 font-medium text-ink">
                      {idx === 0 ? 'Resto del período' : f.label}
                    </span>
                    {idx === 0 && (
                      <span className="mr-2 text-xs text-ink-400">solo lo que falta aplicar</span>
                    )}
                    {f.tieneExtra && <Etiqueta tono="ochre">extra</Etiqueta>}
                    {f.tieneSimulacion && <Etiqueta tono="ink">simulado</Etiqueta>}
                    <NotaBloqueadoFila fila={f} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Money value={f.ingresos} signo="ingreso" className="text-pine-700" />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Money value={f.gastos} signo="egreso" className="text-brick-600" />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Money
                      value={f.saldo}
                      className={`font-semibold ${f.saldo < 0 ? 'text-brick-600' : 'text-ink'}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="space-y-1 text-xs text-ink-400">
        <p>
          <strong className="font-medium text-ink-500">Cómo leerla:</strong> el saldo de hoy ya
          incluye el saldo inicial, los ingresos confirmados, los rescates hechos y los intereses.
          La fila del período vigente descuenta solo lo que todavía falta rescatar o cobrar, por eso
          puede mostrar ingresos en cero si ya los confirmaste todos.
        </p>
        <p>
          Los períodos siguientes sí son totales completos, proyectados desde las plantillas activas.
        </p>
        <p>
          Para que un gasto puntual quede guardado y afecte la previsión de forma permanente, cargalo
          en Extras con su fecha.
        </p>
      </div>
    </div>
  );
}

/** Bajo "Saldo del fondo hoy": cuánto de ese saldo está bloqueado. */
function NotaBloqueadoHoy({ monto, hasta }: { monto: number; hasta: string | null }) {
  if (!monto) return null;
  return (
    <p className="mt-0.5 text-xs font-medium text-ochre-700">
      🔒 incluye {gs(monto)} bloqueado{hasta ? ` hasta el ${formatFechaDMA(hasta)}` : ''}
    </p>
  );
}

/** Al cierre del período actual: lo que sigue bloqueado y lo disponible.
 *  En el período en que se libera: avisa que desde ahí se puede usar. */
function NotaBloqueadoFila({ fila }: { fila: FilaPrevision & { saldo: number } }) {
  if (fila.bloqueado) {
    return (
      <p className="mt-0.5 text-xs font-medium text-ochre-700">
        🔒 {gs(fila.bloqueado)} bloqueado · disponible {gs(fila.saldo - fila.bloqueado)}
      </p>
    );
  }
  if (fila.seLibera) {
    return (
      <p className="mt-0.5 text-xs font-medium text-ochre-700">
        🔓 se liberan {gs(fila.seLibera)} (ya incluidos en el saldo)
      </p>
    );
  }
  return null;
}

function Etiqueta({ tono, children }: { tono: 'ochre' | 'ink'; children: React.ReactNode }) {
  const tonos = {
    ochre: 'bg-ochre-50 text-ochre-700 ring-ochre-100',
    ink: 'bg-canvas text-ink-500 ring-line',
  };
  return (
    <span
      className={`mr-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset ${tonos[tono]}`}
    >
      {children}
    </span>
  );
}

/** Variante controlada del campo de monto, para el simulador. */
function MontoInputControlado({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const formateado = value ? Number(value).toLocaleString('es-PY') : '';
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-ink-400">
        ₲
      </span>
      <input
        type="text"
        inputMode="numeric"
        value={formateado}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
        placeholder="0"
        className="field amount pl-7"
      />
    </div>
  );
}
