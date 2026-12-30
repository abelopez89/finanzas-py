'use client';

import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/ui/Layout';
import CabeceraOrdenable, {
  alternarOrden,
  compararTexto,
  type Orden,
} from '@/components/ui/CabeceraOrdenable';
import NombreEditableConfig from '@/components/NombreEditableConfig';
import SelectorCuentaRescate from '@/components/SelectorCuentaRescate';

type Columna = 'nombre' | 'cuenta' | 'estado';
type Item = { id: string; nombre: string; activo: boolean; rescue_account_id?: string | null };
type Cuenta = { id: string; nombre: string; activo: boolean };

/**
 * Listado de métodos de pago o categorías con cabeceras ordenables. La
 * columna de cuenta de rescate solo aparece si se pasan `cuentas`
 * (métodos de pago, y con al menos una cuenta cargada).
 */
export default function ListaConfigOrdenable({
  items,
  vacio,
  onToggle,
  onRename,
  cuentas = [],
  onCuenta,
}: {
  items: Item[];
  vacio: string;
  onToggle: (formData: FormData) => void;
  onRename: (formData: FormData) => Promise<void>;
  cuentas?: Cuenta[];
  onCuenta?: (formData: FormData) => Promise<void>;
}) {
  const [orden, setOrden] = useState<Orden<Columna>>({ columna: 'nombre', desc: false });
  const ordenarPor = (columna: Columna) => setOrden((actual) => alternarOrden(actual, columna));
  const conCuentas = cuentas.length > 0 && !!onCuenta;

  const ordenados = useMemo(() => {
    const { columna, desc } = orden;
    const nombreCuenta = new Map(cuentas.map((c) => [c.id, c.nombre]));
    const cuenta = (i: Item) => nombreCuenta.get(i.rescue_account_id ?? '') ?? '';
    const porColumna: Record<Columna, (a: Item, b: Item) => number> = {
      nombre: (a, b) => compararTexto(a.nombre, b.nombre, desc),
      cuenta: (a, b) => compararTexto(cuenta(a), cuenta(b), desc),
      // Ascendente = activos primero, que son los que se usan.
      estado: (a, b) => (Number(b.activo) - Number(a.activo)) * (desc ? -1 : 1),
    };
    return [...items].sort(
      (a, b) => porColumna[columna](a, b) || a.nombre.localeCompare(b.nombre, 'es')
    );
  }, [items, cuentas, orden]);

  // Con cuentas, en móvil no entran tres columnas: la fila se parte en dos
  // renglones y las cabeceras quedan igual arriba, para poder ordenar.
  const columnas = conCuentas
    ? 'flex flex-wrap items-center justify-between gap-3 md:grid md:grid-cols-[minmax(0,1fr)_14rem_6rem]'
    : 'grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-3';

  return (
    <div className="card overflow-hidden">
      {items.length > 0 && (
        <div className={`${columnas} border-b border-line bg-canvas/60 px-4 py-2.5 text-ink-500`}>
          <CabeceraOrdenable columna="nombre" orden={orden} onOrdenar={ordenarPor}>
            Nombre
          </CabeceraOrdenable>
          {conCuentas && (
            <CabeceraOrdenable columna="cuenta" orden={orden} onOrdenar={ordenarPor}>
              Cuenta de rescate
            </CabeceraOrdenable>
          )}
          <CabeceraOrdenable columna="estado" orden={orden} onOrdenar={ordenarPor}>
            Estado
          </CabeceraOrdenable>
        </div>
      )}
      <ul className="divide-y divide-line">
        {ordenados.map((item) => (
          <li key={item.id} className={`${columnas} px-4 py-3`}>
            <div className={`flex min-w-0 ${conCuentas ? 'w-full md:w-auto' : ''}`}>
              <NombreEditableConfig
                id={item.id}
                nombre={item.nombre}
                activo={item.activo}
                action={onRename}
              />
            </div>
            {conCuentas && (
              <SelectorCuentaRescate
                // defaultValue del select solo se lee al montar: la key
                // lo remonta cuando el dato guardado cambia.
                key={item.rescue_account_id ?? 'ninguna'}
                metodoId={item.id}
                valor={item.rescue_account_id ?? null}
                cuentas={cuentas}
                action={onCuenta}
              />
            )}
            <form action={onToggle}>
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="activo" value={String(item.activo)} />
              <button className="btn-row -ml-2.5 whitespace-nowrap text-ink-500 hover:bg-canvas">
                {item.activo ? 'Desactivar' : 'Activar'}
              </button>
            </form>
          </li>
        ))}
        {items.length === 0 && (
          <li>
            <EmptyState mensaje={vacio} />
          </li>
        )}
      </ul>
    </div>
  );
}
