'use client';

import { useMemo, useState } from 'react';
import Money from '@/components/ui/Money';
import { useFilasOptimistas, datosDe, type AccionServidor } from '@/components/useFilasOptimistas';

export type CuentaRescate = {
  id: string;
  nombre: string;
  banco: string | null;
  numeroCuenta: string | null;
};

export type GastoPendienteHoy = {
  id: string;
  nombre: string;
  monto: number;
  esExtra: boolean;
  metodoNombre: string | null;
  cuentaRescate: CuentaRescate | null;
  atrasado: boolean;
};

type SubgrupoMetodo = { nombre: string; gastos: GastoPendienteHoy[]; total: number };

type GrupoRescate = {
  id: string;
  /** null: el método no tiene cuenta de rescate asignada (el grupo es el método). */
  cuenta: CuentaRescate | null;
  nombre: string;
  metodos: SubgrupoMetodo[];
  cantidad: number;
  total: number;
};

/**
 * Agrupa por cuenta de rescate (lo que el fondo transfiere en un solo
 * rescate) y, dentro de cada cuenta, por método de pago. Un método sin
 * cuenta asignada queda como su propio grupo, igual que antes de existir
 * las cuentas, para que el panel no se degrade si falta configurarlas.
 */
function agrupar(gastos: GastoPendienteHoy[]): GrupoRescate[] {
  const grupos = new Map<string, { cuenta: CuentaRescate | null; nombre: string; metodos: Map<string, GastoPendienteHoy[]> }>();
  for (const g of gastos) {
    const metodo = g.metodoNombre ?? 'Sin método';
    const key = g.cuentaRescate ? `cuenta:${g.cuentaRescate.id}` : `metodo:${metodo}`;
    const grupo = grupos.get(key) ?? {
      cuenta: g.cuentaRescate,
      nombre: g.cuentaRescate?.nombre ?? metodo,
      metodos: new Map<string, GastoPendienteHoy[]>(),
    };
    grupo.metodos.set(metodo, [...(grupo.metodos.get(metodo) ?? []), g]);
    grupos.set(key, grupo);
  }
  return Array.from(grupos.entries())
    .map(([id, g]) => {
      const metodos = Array.from(g.metodos.entries())
        .map(([nombre, lista]) => ({
          nombre,
          gastos: lista,
          total: lista.reduce((a, x) => a + x.monto, 0),
        }))
        .sort((a, b) => b.total - a.total);
      return {
        id,
        cuenta: g.cuenta,
        nombre: g.nombre,
        metodos,
        cantidad: metodos.reduce((a, m) => a + m.gastos.length, 0),
        total: metodos.reduce((a, m) => a + m.total, 0),
      };
    })
    // Primero las cuentas (lo que se pide al fondo), después los métodos
    // sueltos sin cuenta; dentro de cada bloque, de mayor a menor.
    .sort((a, b) => Number(!a.cuenta) - Number(!b.cuenta) || b.total - a.total);
}

function CopiarNumero({ numero }: { numero: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        // Comparte renglón con el botón que despliega el grupo: que el clic
        // no se propague y lo abra o cierre.
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(numero);
          setCopiado(true);
          setTimeout(() => setCopiado(false), 1500);
        } catch {
          alert('No se pudo copiar el número de cuenta.');
        }
      }}
      className="btn-row whitespace-nowrap bg-white/70 text-ink-500 hover:bg-white"
    >
      {copiado ? 'Copiado' : 'Copiar nº'}
    </button>
  );
}

function Guardando() {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-400">
      <svg
        viewBox="0 0 24 24"
        className="h-3 w-3 animate-spin"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
      >
        <path d="M12 3a9 9 0 1 0 9 9" />
      </svg>
      Guardando…
    </span>
  );
}

/**
 * "Para rescatar antes del mediodía" del dashboard: lo que vence hoy y lo
 * atrasado de meses anteriores (gastos del mes actual o extras, las dos
 * fuentes que ya trae la página), agrupado por la cuenta a la que el fondo
 * tiene que transferir el rescate (ver agrupar) — el total de cada cuenta
 * es lo que se pide en ese rescate. Mismo formato compacto/desplegable que
 * "Rescatado del mes, por método de pago", para que se lean igual.
 *
 * Solo Rescatar: una vez rescatado, el siguiente paso (Pagar) se hace desde
 * esa otra sección — separar las dos acciones evita que esta quede
 * sobrecargada.
 */
export default function PanelRescateHoy({
  vencenHoy,
  atrasados,
  cambiarEstadoGasto,
}: {
  vencenHoy: GastoPendienteHoy[];
  atrasados: GastoPendienteHoy[];
  cambiarEstadoGasto: AccionServidor;
}) {
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  // useFilasOptimistas suelta sus parches cada vez que esta lista cambia de
  // referencia (ver avisos en el hook). [...vencenHoy, ...atrasados] arma un
  // array nuevo en cada render — sin memoizar, cualquier re-render local
  // (incluso el que dispara el propio clic en Rescatar) lo invalidaba y
  // borraba el parche recién aplicado antes de que llegaran los datos
  // frescos del servidor.
  const combinados = useMemo(() => [...vencenHoy, ...atrasados], [vencenHoy, atrasados]);
  const { visibles, enCurso, ejecutar } = useFilasOptimistas(combinados);

  const cantidadHoy = visibles.filter((g) => !g.atrasado).length;
  const cantidadAtrasados = visibles.filter((g) => g.atrasado).length;
  const total = visibles.reduce((a, g) => a + g.monto, 0);

  if (visibles.length === 0) return null;

  function toggle(id: string) {
    setAbiertos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const rescatar = (g: GastoPendienteHoy) =>
    ejecutar(
      g.id,
      cambiarEstadoGasto,
      datosDe({
        id: g.id,
        _path: g.esExtra ? '/extras' : '/mes-actual',
        nuevo_estado: 'rescatado',
      }),
      { eliminado: true }
    );

  // Un rescate al fondo por cuenta: se pide el total de una vez, así que
  // marcarlos de a uno era repetir el mismo gesto N veces. Va gasto por gasto
  // con la misma acción (cada uno crea su egreso en fund_movements) en vez de
  // una acción masiva nueva, para no duplicar la regla del fondo. Next encola
  // las server actions, así que corren una tras otra.
  const rescatarTodo = (grupo: GrupoRescate) => {
    const gastos = grupo.metodos.flatMap((m) => m.gastos).filter((g) => !enCurso[g.id]);
    if (gastos.length === 0) return;
    const total = gastos.reduce((a, g) => a + g.monto, 0);
    const ok = window.confirm(
      `¿Marcar como rescatados los ${gastos.length} gastos de ${grupo.nombre}, por ₲ ${total.toLocaleString('es-PY')}?`
    );
    if (!ok) return;
    gastos.forEach(rescatar);
  };

  const gruposOrdenados = agrupar(visibles);

  return (
    <section className="mb-8 overflow-hidden rounded-card border border-ochre-100 bg-ochre-50/40">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ochre-100 px-5 py-4">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-ochre-700">
            Para rescatar antes del mediodía
          </p>
          <Money value={total} size="lg" className="mt-1 block font-semibold text-ochre-700" />
        </div>
        <div className="text-right text-xs text-ink-500">
          {cantidadHoy > 0 && (
            <p>
              {cantidadHoy} vence{cantidadHoy === 1 ? '' : 'n'} hoy
            </p>
          )}
          {cantidadAtrasados > 0 && (
            <p className="font-medium text-brick-600">
              {cantidadAtrasados} atrasado{cantidadAtrasados === 1 ? '' : 's'}
            </p>
          )}
        </div>
      </div>

      <ul className="divide-y divide-ochre-100">
        {gruposOrdenados.map((grupo) => {
          const abierto = abiertos.has(grupo.id);
          const detalleCuenta = grupo.cuenta
            ? [grupo.cuenta.banco, grupo.cuenta.numeroCuenta && `Nº ${grupo.cuenta.numeroCuenta}`]
                .filter(Boolean)
                .join(' · ')
            : null;
          // Con un solo método en la cuenta, el subtítulo del método repite
          // lo que ya dice la cabecera: se muestran los gastos directo.
          const mostrarSubtitulos = grupo.cuenta !== null && grupo.metodos.length > 1;
          return (
            <li key={grupo.id}>
              {/* flex-wrap: en el celular los botones de la cuenta bajan a un
                  segundo renglón en vez de apretar el nombre y el total. */}
              <div className="flex flex-wrap items-center gap-x-2 pr-5 transition-colors hover:bg-ochre-100/40">
                <button
                  type="button"
                  onClick={() => toggle(grupo.id)}
                  aria-expanded={abierto}
                  className="flex min-w-[60%] flex-1 items-center gap-3 py-3 pl-5 text-left"
                >
                  <span className="h-8 w-1 shrink-0 rounded-full bg-ochre-600" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{grupo.nombre}</p>
                    <p className="truncate text-xs text-ink-400">
                      {grupo.cuenta ? (
                        <>
                          {detalleCuenta && <span>{detalleCuenta} · </span>}
                          {grupo.metodos.map((m) => m.nombre).join(', ')}
                        </>
                      ) : (
                        <>
                          {grupo.cantidad} {grupo.cantidad === 1 ? 'gasto' : 'gastos'} ·{' '}
                          <span className="text-ochre-700">sin cuenta de rescate</span>
                        </>
                      )}
                    </p>
                  </div>
                  <Money value={grupo.total} className="shrink-0 font-medium text-ochre-700" />
                  <svg
                    viewBox="0 0 24 24"
                    className={`h-4 w-4 shrink-0 text-ink-400 transition-transform ${
                      abierto ? 'rotate-180' : ''
                    }`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                    strokeLinecap="round"
                  >
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                {grupo.cuenta && (
                  <div className="flex shrink-0 items-center gap-1 pb-3 pl-9 sm:pb-0 sm:pl-0">
                    {grupo.cuenta.numeroCuenta && <CopiarNumero numero={grupo.cuenta.numeroCuenta} />}
                    <button
                      type="button"
                      onClick={() => rescatarTodo(grupo)}
                      disabled={grupo.metodos.every((m) => m.gastos.every((g) => enCurso[g.id]))}
                      className="btn-row whitespace-nowrap bg-ochre-100 text-ochre-700 hover:bg-ochre-200 disabled:opacity-50"
                    >
                      Rescatar todo
                    </button>
                  </div>
                )}
              </div>

              {abierto && (
                <div className="bg-ochre-50/60">
                  {grupo.metodos.map((metodo) => (
                    <div key={metodo.nombre}>
                      {mostrarSubtitulos && (
                        <div className="flex items-center justify-between gap-3 border-t border-ochre-100 py-2 pl-11 pr-5">
                          <p className="truncate text-xs font-medium uppercase tracking-wide text-ink-500">
                            {metodo.nombre}
                          </p>
                          <Money value={metodo.total} size="sm" className="shrink-0 text-ochre-700" />
                        </div>
                      )}
                      <ul className="divide-y divide-ochre-100 border-t border-ochre-100">
                        {metodo.gastos.map((g) => {
                          const ocupado = Boolean(enCurso[g.id]);
                          return (
                            <li
                              key={g.id}
                              className="flex flex-wrap items-center gap-3 py-2.5 pl-11 pr-5"
                            >
                              <p className="min-w-0 flex-1 truncate text-sm text-ink-500">
                                {g.nombre}
                                {g.esExtra && <span className="ml-1.5 text-xs text-ink-400">extra</span>}
                                {g.atrasado && (
                                  <span className="ml-1.5 text-xs font-medium text-brick-600">
                                    atrasado
                                  </span>
                                )}
                              </p>
                              <Money value={g.monto} size="sm" className="shrink-0 text-ink-500" />
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  disabled={ocupado}
                                  onClick={() => rescatar(g)}
                                  className="btn-row bg-ochre-100 text-ochre-700 hover:bg-ochre-200 disabled:opacity-50"
                                >
                                  Rescatar
                                </button>
                                {ocupado && <Guardando />}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
