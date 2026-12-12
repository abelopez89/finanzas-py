'use client';

import { useEffect, useRef, useState } from 'react';
import { formatFechaDMA, getInicioPeriodoActual, getFinPeriodo, toISODate } from '@/lib/period';

/**
 * Aviso dentro del alta de ingreso extra: si «Reemplaza a» apunta a una
 * plantilla cuyo ingreso de ese ciclo ya está confirmado, el reemplazo no
 * tiene efecto (la omisión no borra un confirmado) y el ingreso termina
 * contado dos veces. Pasó con el salario de diciembre: se cargó con la
 * fecha del cobro (12/12) en vez de la del ciclo al que corresponde
 * (27/12), y la proyección siguió sumando el salario de enero.
 *
 * Lee los campos del formulario que lo contiene (fecha y plantilla) en
 * cada cambio, en vez de convertir todo el formulario en Client Component.
 */
export default function AvisoReemplazo({
  confirmados,
  nombres,
}: {
  /** "templateId|periodoISO" de los ingresos de plantilla ya confirmados */
  confirmados: string[];
  nombres: Record<string, string>;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const form = ref.current?.closest('form');
    if (!form) return;
    const set = new Set(confirmados);

    const revisar = () => {
      // El ISO de FechaInput se escribe en un campo oculto en el mismo
      // render del cambio: se lee en el siguiente tick.
      setTimeout(() => {
        const datos = new FormData(form);
        const fecha = String(datos.get('fecha_aplicacion') ?? '');
        const plantilla = String(datos.get('reemplaza_template_id') ?? '');
        if (!plantilla || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return setAviso(null);

        const inicio = getInicioPeriodoActual(new Date(`${fecha}T12:00:00`));
        if (!set.has(`${plantilla}|${toISODate(inicio)}`)) return setAviso(null);

        const siguiente = new Date(getFinPeriodo(inicio));
        siguiente.setDate(siguiente.getDate() + 1);
        const nombre = nombres[plantilla] ?? 'ese ingreso';
        setAviso(
          `El ${nombre} del ciclo del ${formatFechaDMA(toISODate(inicio))} ya está confirmado: ` +
            `con esta fecha el reemplazo no tiene efecto y se contaría dos veces. ` +
            `Si es el del ciclo siguiente, poné como fecha el ${formatFechaDMA(toISODate(siguiente))} ` +
            `(el día en que se usa, no el del cobro).`
        );
      }, 0);
    };

    form.addEventListener('input', revisar);
    form.addEventListener('change', revisar);
    form.addEventListener('reset', revisar);
    return () => {
      form.removeEventListener('input', revisar);
      form.removeEventListener('change', revisar);
      form.removeEventListener('reset', revisar);
    };
  }, [confirmados, nombres]);

  return (
    <p
      ref={ref}
      role={aviso ? 'alert' : undefined}
      className={
        aviso
          ? 'mt-2 rounded-lg bg-ochre-50 px-3 py-2 text-xs text-ochre-700 ring-1 ring-inset ring-ochre-100'
          : 'hidden'
      }
    >
      {aviso}
    </p>
  );
}
