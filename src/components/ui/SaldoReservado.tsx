import { formatFechaDMA } from '@/lib/period';
import type { SaldoConReservas } from '@/lib/fund';

const nf = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 });

/**
 * Línea bajo el saldo (en las tarjetas oscuras de Fondo y Dashboard) para
 * la plata que ya está en el fondo pero no se puede usar todavía (ingreso
 * cobrado antes de su fecha, ver saldoConReservas). El saldo grande es el
 * total —es lo que hay en la cuenta, pedido explícito del usuario—, y esto
 * avisa cuánto está bloqueado, hasta cuándo, y cuánto queda para usar.
 * Sin bloqueos no muestra nada.
 */
export default function SaldoReservado({ saldo }: { saldo: SaldoConReservas }) {
  if (saldo.reservado === 0) return null;
  return (
    <div className="mt-3 inline-flex max-w-full flex-col gap-0.5 rounded-lg bg-ochre-600/25 px-3 py-2 text-[13px] ring-1 ring-inset ring-ochre-600/40">
      <p className="font-medium text-ochre-100">
        <span aria-hidden>🔒 </span>₲ {nf.format(Math.round(saldo.reservado))} bloqueado
        {saldo.proximaLiberacionISO && ` hasta el ${formatFechaDMA(saldo.proximaLiberacionISO)}`}
      </p>
      <p className="text-ink-300">
        Disponible para usar:{' '}
        <span className="font-mono font-semibold text-white">₲ {nf.format(Math.round(saldo.disponible))}</span>
      </p>
    </div>
  );
}
