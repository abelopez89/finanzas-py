export type FundMovement = { tipo: string; monto: number | string };

/**
 * Calcula el saldo del fondo sumando ingresos/intereses/saldo inicial y
 * restando egresos. El monto de "interes" puede ser negativo (si el saldo
 * informado resultó menor al esperado), por eso simplemente se suma.
 */
export function calcularSaldoFondo(movimientos: FundMovement[]): number {
  return movimientos.reduce((acc, m) => {
    const monto = Number(m.monto);
    return m.tipo === 'egreso' ? acc - monto : acc + monto;
  }, 0);
}

export type FundMovementConFecha = FundMovement & { fecha: string };

export type SaldoConReservas = {
  /** Lo que ya se puede usar: movimientos con fecha hasta hoy. */
  disponible: number;
  /** Ingresos ya en el fondo pero que se aplican más adelante. */
  reservado: number;
  /** Fecha más próxima en que se libera algo reservado. */
  proximaLiberacionISO: string | null;
  /** Total físico en el fondo (disponible + reservado). */
  total: number;
};

/**
 * Saldo separando lo reservado: un ingreso confirmado con fecha futura (ej. el
 * salario de diciembre que se cobra el 11/12 pero es para los gastos del ciclo
 * que arranca el 27/12) ya está en el fondo, pero no tiene que mostrarse como
 * plata disponible para el ciclo actual. Su movimiento queda fechado en el día
 * en que se aplica, y hasta entonces cuenta como reservado.
 *
 * El total sigue siendo la suma de todo: es lo que hay físicamente en la
 * cuenta, y contra eso se compara el saldo del banco al registrar intereses.
 */
export function saldoConReservas(movimientos: FundMovementConFecha[], hoyISO: string): SaldoConReservas {
  let disponible = 0;
  let reservado = 0;
  let proximaLiberacionISO: string | null = null;
  for (const m of movimientos) {
    const monto = m.tipo === 'egreso' ? -Number(m.monto) : Number(m.monto);
    if (m.fecha > hoyISO) {
      reservado += monto;
      if (!proximaLiberacionISO || m.fecha < proximaLiberacionISO) proximaLiberacionISO = m.fecha;
    } else {
      disponible += monto;
    }
  }
  return { disponible, reservado, proximaLiberacionISO, total: disponible + reservado };
}
