import { formatFechaDMA } from '@/lib/period';
import type { SaldoConReservas } from '@/lib/fund';

const nf = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 });

/**
 * Línea bajo el saldo (en las tarjetas oscuras de Fondo y Dashboard) con lo
 * que ya está en el fondo pero se aplica más adelante: el saldo grande es
 * el disponible, y esto aclara que hay plata reservada para el ciclo que
 * viene (ver saldoConReservas). Sin reservas no muestra nada.
 */
export default function SaldoReservado({ saldo }: { saldo: SaldoConReservas }) {
  if (saldo.reservado === 0) return null;
  return (
    <p className="mt-2 text-[13px] text-ochre-100">
      + ₲ {nf.format(Math.round(saldo.reservado))} reservado
      {saldo.proximaLiberacionISO && ` · se aplica desde el ${formatFechaDMA(saldo.proximaLiberacionISO)}`}
      <span className="text-ink-300"> · total en el fondo ₲ {nf.format(Math.round(saldo.total))}</span>
    </p>
  );
}
