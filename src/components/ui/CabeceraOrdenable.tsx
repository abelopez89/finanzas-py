'use client';

export type Orden<C extends string> = { columna: C; desc: boolean };

/** Primer clic en una columna: ascendente. Clic en la que ya ordena: invierte. */
export function alternarOrden<C extends string>(actual: Orden<C>, columna: C): Orden<C> {
  return { columna, desc: actual.columna === columna && !actual.desc };
}

/** Compara textos dejando los vacíos siempre al final, en los dos sentidos. */
export function compararTexto(a: string, b: string, desc: boolean) {
  if (!a || !b) return Number(!a) - Number(!b);
  return a.localeCompare(b, 'es') * (desc ? -1 : 1);
}

export default function CabeceraOrdenable<C extends string>({
  columna,
  orden,
  onOrdenar,
  children,
}: {
  columna: C;
  orden: Orden<C>;
  onOrdenar: (columna: C) => void;
  children: string;
}) {
  const activa = orden.columna === columna;
  const sentido = orden.desc ? 'descendente' : 'ascendente';
  return (
    <button
      type="button"
      onClick={() => onOrdenar(columna)}
      aria-label={activa ? `${children}, orden ${sentido}. Invertir` : `Ordenar por ${children}`}
      className={`flex items-center gap-1 text-left text-[11px] font-semibold uppercase tracking-wider hover:text-ink ${
        activa ? 'text-ink' : ''
      }`}
    >
      {children}
      {activa && <span aria-hidden="true">{orden.desc ? '↓' : '↑'}</span>}
    </button>
  );
}
