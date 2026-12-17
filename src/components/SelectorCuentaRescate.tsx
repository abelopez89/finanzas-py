'use client';

import { useRef, useState } from 'react';

/**
 * Selector de la cuenta de rescate de un método de pago. Guarda al
 * cambiar (sin botón aparte): es un dato de configuración que se toca
 * pocas veces, y un Guardar por fila en la lista de métodos la cargaba.
 */
export default function SelectorCuentaRescate({
  metodoId,
  valor,
  cuentas,
  action,
}: {
  metodoId: string;
  valor: string | null;
  cuentas: { id: string; nombre: string; activo: boolean }[];
  action: (formData: FormData) => Promise<void>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [guardando, setGuardando] = useState(false);

  return (
    <form
      ref={formRef}
      action={async (formData) => {
        setGuardando(true);
        try {
          await action(formData);
        } catch (e) {
          alert(`No se pudo guardar la cuenta de rescate: ${(e as Error).message}`);
        } finally {
          setGuardando(false);
        }
      }}
      className="flex items-center gap-2"
    >
      <input type="hidden" name="id" value={metodoId} />
      <select
        name="rescue_account_id"
        defaultValue={valor ?? ''}
        disabled={guardando}
        onChange={() => formRef.current?.requestSubmit()}
        aria-label="Cuenta de rescate"
        className="field-sm max-w-[14rem]"
      >
        <option value="">Sin cuenta de rescate</option>
        {cuentas
          // Una cuenta desactivada sigue apareciendo si es la que ya tiene
          // asignada este método, para no perder el dato al mirar la lista.
          .filter((c) => c.activo || c.id === valor)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
              {!c.activo ? ' (inactiva)' : ''}
            </option>
          ))}
      </select>
      {guardando && <span className="text-[11px] text-ink-400">Guardando…</span>}
    </form>
  );
}
