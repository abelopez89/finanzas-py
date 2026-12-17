'use client';

import { useState } from 'react';

type Cuenta = {
  id: string;
  nombre: string;
  banco: string | null;
  numero_cuenta: string | null;
  titular: string | null;
  activo: boolean;
};

/**
 * Fila de una cuenta de rescate en Configuración → Métodos de pago. Los
 * datos se corrigen detrás de "Editar" (mismo gesto que el nombre de los
 * métodos y categorías, ver NombreEditableConfig). Los métodos apuntan a la
 * cuenta por id, así que el dashboard y el aviso de Telegram muestran los
 * datos nuevos sin tocar nada más.
 */
export default function CuentaRescateFila({
  cuenta,
  metodos,
  onEdit,
  onToggle,
}: {
  cuenta: Cuenta;
  metodos: string[];
  onEdit: (formData: FormData) => Promise<void>;
  onToggle: (formData: FormData) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);

  if (editando) {
    return (
      <li className="px-4 py-3">
        <form
          action={async (formData) => {
            setGuardando(true);
            try {
              await onEdit(formData);
              setEditando(false);
            } catch (e) {
              alert(`No se pudo guardar la cuenta: ${(e as Error).message}`);
            } finally {
              setGuardando(false);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditando(false);
          }}
          className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]"
        >
          <input type="hidden" name="id" value={cuenta.id} />
          <input
            name="nombre"
            defaultValue={cuenta.nombre}
            placeholder="Nombre"
            aria-label="Nombre"
            required
            autoFocus
            className="field-sm"
          />
          <input
            name="banco"
            defaultValue={cuenta.banco ?? ''}
            placeholder="Banco"
            aria-label="Banco"
            className="field-sm"
          />
          <input
            name="numero_cuenta"
            defaultValue={cuenta.numero_cuenta ?? ''}
            placeholder="Nº de cuenta"
            aria-label="Nº de cuenta"
            className="field-sm"
          />
          <input
            name="titular"
            defaultValue={cuenta.titular ?? ''}
            placeholder="Titular"
            aria-label="Titular"
            className="field-sm"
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
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className={cuenta.activo ? 'text-ink' : 'text-ink-400 line-through'}>{cuenta.nombre}</p>
        <p className="text-xs text-ink-400">
          {[cuenta.banco, cuenta.numero_cuenta && `Nº ${cuenta.numero_cuenta}`, cuenta.titular]
            .filter(Boolean)
            .join(' · ') || 'Sin datos bancarios'}
        </p>
        {metodos.length > 0 && (
          <p className="text-xs text-ink-500">Métodos: {metodos.join(', ')}</p>
        )}
      </div>
      <div className="flex flex-nowrap items-center gap-1">
        <button
          type="button"
          onClick={() => setEditando(true)}
          className="btn-row whitespace-nowrap text-ink-500 hover:bg-canvas"
        >
          Editar
        </button>
        <form action={onToggle}>
          <input type="hidden" name="id" value={cuenta.id} />
          <input type="hidden" name="activo" value={String(cuenta.activo)} />
          <button className="btn-row whitespace-nowrap text-ink-500 hover:bg-canvas">
            {cuenta.activo ? 'Desactivar' : 'Activar'}
          </button>
        </form>
      </div>
    </li>
  );
}
