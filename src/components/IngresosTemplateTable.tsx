'use client';

import { useState, useMemo } from 'react';
import MontoInput from '@/components/MontoInput';
import Money from '@/components/ui/Money';
import SearchInput from '@/components/ui/SearchInput';
import CabeceraOrdenable, {
  alternarOrden,
  compararTexto,
  type Orden,
} from '@/components/ui/CabeceraOrdenable';
import { EmptyState } from '@/components/ui/Layout';
import { ordenDiaPeriodo } from '@/lib/period';

type Columna = 'nombre' | 'dia' | 'monto';
type IngresoTemplate = {
  id: string;
  nombre: string;
  dia_mes: number;
  monto: number;
  activo: boolean;
};

export default function IngresosTemplateTable({
  ingresos,
  updateIncomeTemplate,
  toggleIncomeTemplate,
}: {
  ingresos: IngresoTemplate[];
  updateIncomeTemplate: (formData: FormData) => void;
  toggleIncomeTemplate: (formData: FormData) => void;
}) {
  const [busqueda, setBusqueda] = useState('');
  // El orden inicial es el del ciclo (27→26), no el del número de día.
  const [orden, setOrden] = useState<Orden<Columna>>({ columna: 'dia', desc: false });
  const ordenarPor = (columna: Columna) => setOrden((actual) => alternarOrden(actual, columna));

  const ordenados = useMemo(() => {
    const { columna, desc } = orden;
    const signo = desc ? -1 : 1;
    const porDia = (a: IngresoTemplate, b: IngresoTemplate) =>
      ordenDiaPeriodo(a.dia_mes) - ordenDiaPeriodo(b.dia_mes);
    const porColumna: Record<Columna, (a: IngresoTemplate, b: IngresoTemplate) => number> = {
      nombre: (a, b) => compararTexto(a.nombre, b.nombre, desc),
      dia: (a, b) => porDia(a, b) * signo,
      monto: (a, b) => (Number(a.monto) - Number(b.monto)) * signo,
    };
    return [...ingresos].sort(
      (a, b) =>
        porColumna[columna](a, b) || porDia(a, b) || a.nombre.localeCompare(b.nombre, 'es')
    );
  }, [ingresos, orden]);

  const filtrados = useMemo(() => {
    if (!busqueda.trim()) return ordenados;
    const q = busqueda.trim().toLowerCase();
    return ordenados.filter((i) => i.nombre.toLowerCase().includes(q));
  }, [ordenados, busqueda]);

  const totalActivos = filtrados.filter((i) => i.activo).reduce((a, i) => a + Number(i.monto), 0);

  return (
    <div>
      <div className="mb-3 flex items-center gap-3">
        <SearchInput value={busqueda} onChange={setBusqueda} placeholder="Buscar ingreso…" />
        <div className="shrink-0 text-right">
          <p className="text-[11px] uppercase tracking-wide text-ink-400">Mensual</p>
          <Money value={totalActivos} className="font-semibold text-pine-700" />
        </div>
      </div>

      <ul className="space-y-2 md:hidden">
        {filtrados.map((i) => (
          <li
            key={`${i.id}-${i.dia_mes}-${i.monto}-${i.activo}`}
            className={`card p-3.5 ${i.activo ? '' : 'opacity-55'}`}
          >
            <form action={updateIncomeTemplate}>
              <input type="hidden" name="id" value={i.id} />
              <input type="hidden" name="activo" value={String(i.activo)} />
              <div className="mb-3 flex items-start justify-between gap-3">
                <p className="min-w-0 flex-1 truncate font-medium text-ink">{i.nombre}</p>
                <button
                  formAction={toggleIncomeTemplate}
                  className="btn-row shrink-0 text-ink-500 hover:bg-canvas"
                >
                  {i.activo ? 'Desactivar' : 'Activar'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label">Día</label>
                  <input
                    name="dia_mes"
                    type="number"
                    min={1}
                    max={31}
                    defaultValue={i.dia_mes}
                    className="field-sm w-full"
                  />
                </div>
                <div>
                  <label className="label">Monto</label>
                  <MontoInput name="monto" defaultValue={i.monto} className="field-sm w-full" />
                </div>
              </div>
              <button className="btn-row mt-3 w-full bg-canvas text-ink-700">Guardar</button>
            </form>
          </li>
        ))}
        {filtrados.length === 0 && (
          <li className="card">
            <EmptyState
              mensaje={ingresos.length === 0 ? 'Todavía no hay ingresos.' : 'Ningún ingreso coincide.'}
            />
          </li>
        )}
      </ul>

      <div className="hidden overflow-hidden rounded-card border border-line bg-surface shadow-card md:block">
        <div className="grid grid-cols-[minmax(0,2fr)_64px_140px_76px_84px] gap-2 border-b border-line bg-canvas/60 px-4 py-2.5 text-[11px] uppercase tracking-wider text-ink-500">
          <CabeceraOrdenable columna="nombre" orden={orden} onOrdenar={ordenarPor}>
            Nombre
          </CabeceraOrdenable>
          <CabeceraOrdenable columna="dia" orden={orden} onOrdenar={ordenarPor}>
            Día
          </CabeceraOrdenable>
          <CabeceraOrdenable columna="monto" orden={orden} onOrdenar={ordenarPor}>
            Monto
          </CabeceraOrdenable>
          <span />
          <span />
        </div>
        <div className="divide-y divide-line">
          {filtrados.map((i) => (
            <form
              key={`${i.id}-${i.dia_mes}-${i.monto}-${i.activo}`}
              action={updateIncomeTemplate}
              className={`grid grid-cols-[minmax(0,2fr)_64px_140px_76px_84px] items-center gap-2 px-4 py-2.5 transition-colors hover:bg-canvas/40 ${
                i.activo ? '' : 'opacity-55'
              }`}
            >
              <input type="hidden" name="id" value={i.id} />
              <input type="hidden" name="activo" value={String(i.activo)} />
              <span className="truncate text-sm font-medium text-ink">{i.nombre}</span>
              <input
                name="dia_mes"
                type="number"
                min={1}
                max={31}
                defaultValue={i.dia_mes}
                aria-label="Día"
                className="field-sm w-full"
              />
              <MontoInput name="monto" defaultValue={i.monto} className="field-sm w-full" />
              <button className="btn-row text-pine-700 hover:bg-pine-50">Guardar</button>
              <button
                formAction={toggleIncomeTemplate}
                className="btn-row text-ink-500 hover:bg-canvas"
              >
                {i.activo ? 'Desact.' : 'Activar'}
              </button>
            </form>
          ))}
          {filtrados.length === 0 && (
            <EmptyState
              mensaje={ingresos.length === 0 ? 'Todavía no hay ingresos.' : 'Ningún ingreso coincide.'}
            />
          )}
        </div>
      </div>
    </div>
  );
}
