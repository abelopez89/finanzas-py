'use client';

import { useState } from 'react';

/**
 * Nombre de un ítem de configuración (método de pago, categoría) que se
 * puede corregir detrás de un botón "Editar", no con un campo siempre
 * visible: se renombra pocas veces y la lista queda más limpia así.
 *
 * Gastos y plantillas guardan el id, no el nombre, así que el nombre nuevo
 * se ve en toda la app (incluidos los movimientos ya pagados) sin tocar
 * nada más.
 */
export default function NombreEditableConfig({
  id,
  nombre,
  activo,
  action,
}: {
  id: string;
  nombre: string;
  activo: boolean;
  action: (formData: FormData) => Promise<void>;
}) {
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);

  if (!editando) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className={`truncate ${activo ? 'text-ink' : 'text-ink-400 line-through'}`}>
          {nombre}
        </span>
        <button
          type="button"
          onClick={() => setEditando(true)}
          className="btn-row whitespace-nowrap text-ink-500 hover:bg-canvas"
        >
          Editar
        </button>
      </div>
    );
  }

  return (
    <form
      action={async (formData) => {
        setGuardando(true);
        try {
          await action(formData);
          setEditando(false);
        } catch (e) {
          alert(`No se pudo guardar el nombre: ${(e as Error).message}`);
        } finally {
          setGuardando(false);
        }
      }}
      className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <input
        name="nombre"
        defaultValue={nombre}
        required
        autoFocus
        aria-label="Nombre"
        className="field-sm min-w-0 flex-1"
        onKeyDown={(e) => {
          if (e.key === 'Escape') setEditando(false);
        }}
      />
      <div className="flex flex-nowrap items-center gap-1">
        <button
          disabled={guardando}
          className="btn-row whitespace-nowrap bg-pine-50 text-pine-700 hover:bg-pine-100 disabled:opacity-50"
        >
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button
          type="button"
          disabled={guardando}
          onClick={() => setEditando(false)}
          className="btn-row whitespace-nowrap text-ink-500 hover:bg-canvas"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
