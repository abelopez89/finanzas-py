import { fechaDeEntry, formatFechaDMA, toISODate } from '@/lib/period';
import { saldoConReservas } from '@/lib/fund';
import { escapeHtml } from '@/lib/telegram';
import { obtenerPendientesSalario } from '@/lib/salario';

const fmtGs = (n: number) => `₲ ${new Intl.NumberFormat('es-PY').format(Math.round(n))}`;

function fmtFechaCorta(iso: string) {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

type GastoAviso = {
  nombre: string;
  monto: number;
  estado: string;
  fechaISO: string;
  metodo: string | null;
};

/**
 * Arma el aviso diario de una cuenta: gastos que vencen hoy, los que ya
 * quedaron atrás sin pagar, los descuentos de salario pendientes cuyo
 * cobro ya llegó, y el saldo del fondo.
 *
 * Si no hay nada pendiente de rescatar (ni vence hoy ni quedó atrasado) ni
 * ningún descuento de salario por registrar, devuelve `null` y no arma mensaje: un aviso diario que siempre llega se
 * vuelve ruido que se termina ignorando. `forzar` salta ese corte, para el
 * botón de prueba en Configuración → Telegram (ahí interesa confirmar que
 * el token/chat_id funcionan aunque no haya nada que rescatar).
 */
export async function construirAvisoDiario(
  // Acepta cualquiera de los dos clientes (sesión de usuario o service
  // role): ambos apuntan al esquema finanzas_py, pero TypeScript los tipa
  // distinto y acá solo se usan métodos comunes.
  supabase: any,
  accountId: string,
  opciones: { forzar?: boolean } = {}
): Promise<string | null> {
  const hoyISO = toISODate(new Date());

  const [{ data: gastos }, { data: movimientos }, pendientesSalario] = await Promise.all([
    supabase
      .from('expense_entries')
      .select('nombre, monto, estado, dia, periodo, es_extra, fecha_vencimiento, payment_methods(nombre)')
      .eq('account_id', accountId)
      .neq('estado', 'pagado'),
    supabase.from('fund_movements').select('tipo, monto, fecha').eq('account_id', accountId),
    // Mismo cliente que llegó por parámetro: desde el cron es el de service
    // role, sin sesión (ver nota en construirResumenSalarios).
    obtenerPendientesSalario(supabase, accountId),
  ]);

  // Disponible, con lo reservado para el ciclo que viene aparte (fund.ts).
  const saldo = saldoConReservas(movimientos ?? [], hoyISO);

  // Fecha real de cada gasto: los extras la tienen explícita, los regulares
  // se derivan del período (ciclo 27-26) y el día.
  const conFecha: GastoAviso[] = (gastos ?? []).map((g: any) => ({
    nombre: g.nombre,
    monto: Number(g.monto),
    estado: g.estado,
    fechaISO:
      g.es_extra && g.fecha_vencimiento
        ? g.fecha_vencimiento
        : toISODate(fechaDeEntry(g.periodo, g.dia)),
    metodo: g.payment_methods?.nombre ?? null,
  }));

  const vencenHoy = conFecha.filter((g) => g.fechaISO === hoyISO);
  // Solo los pendientes cuentan como atrasados: si ya está rescatado, la
  // plata salió del fondo y no requiere acción antes del mediodía.
  const atrasados = conFecha
    .filter((g) => g.fechaISO < hoyISO && g.estado === 'pendiente')
    .sort((a, b) => a.fechaISO.localeCompare(b.fechaISO));

  // Lo único que realmente requiere acción es lo pendiente: un vencimiento
  // de hoy ya rescatado no necesita que nadie haga nada.
  const porRescatarHoy = vencenHoy.filter((g) => g.estado === 'pendiente');

  // Descuentos de salario: solo los que ya se pueden pagar, o sea cuya
  // fecha de cobro del período llegó. Uno que se cobra el 25 no tiene
  // sentido avisarlo el 28 del mes anterior.
  const salarioPendiente = pendientesSalario
    .filter((p) => p.fechaCobroISO <= hoyISO)
    .sort((a, b) => a.fechaCobroISO.localeCompare(b.fechaCobroISO));

  if (
    !opciones.forzar &&
    porRescatarHoy.length === 0 &&
    atrasados.length === 0 &&
    salarioPendiente.length === 0
  ) {
    return null;
  }

  const linea = (g: GastoAviso, mostrarFecha = false) => {
    const partes = [`• <b>${escapeHtml(g.nombre)}</b> — ${fmtGs(g.monto)}`];
    if (g.metodo) partes.push(escapeHtml(g.metodo));
    if (mostrarFecha) partes.push(`venció el ${fmtFechaCorta(g.fechaISO)}`);
    if (g.estado === 'rescatado') partes.push('ya rescatado');
    return partes.join(' · ');
  };

  const bloques: string[] = [];
  bloques.push('<b>finanzas·py — vencimientos</b>');

  if (vencenHoy.length > 0) {
    bloques.push(
      `\n📅 <b>Vencen hoy (${vencenHoy.length})</b>\n` +
        vencenHoy.map((g) => linea(g)).join('\n')
    );
    if (porRescatarHoy.length > 0) {
      const total = porRescatarHoy.reduce((a, g) => a + g.monto, 0);
      bloques.push(`\n💧 A rescatar antes del mediodía: <b>${fmtGs(total)}</b>`);
    }
  }

  if (atrasados.length > 0) {
    const totalAtrasado = atrasados.reduce((a, g) => a + g.monto, 0);
    bloques.push(
      `\n⚠️ <b>Atrasados sin rescatar (${atrasados.length})</b>\n` +
        atrasados.map((g) => linea(g, true)).join('\n') +
        `\nTotal: <b>${fmtGs(totalAtrasado)}</b>`
    );
  }

  if (vencenHoy.length === 0 && atrasados.length === 0) {
    bloques.push('\n✅ No hay vencimientos para hoy ni pendientes atrasados.');
  }

  if (salarioPendiente.length > 0) {
    bloques.push(
      `\n💼 <b>Pendientes del salario (${salarioPendiente.length})</b>\n` +
        salarioPendiente
          .map((p) => {
            const partes = [
              `• <b>${escapeHtml(p.nombre)}</b> — ${fmtGs(p.monto)}`,
              escapeHtml(p.salarioNombre),
            ];
            if (p.cuotasRestantes !== null) {
              partes.push(`quedan ${p.cuotasRestantes} cuota${p.cuotasRestantes === 1 ? '' : 's'}`);
            }
            return partes.join(' · ');
          })
          .join('\n')
    );
  }

  bloques.push(
    `\n🏦 Saldo del fondo: <b>${fmtGs(saldo.total)}</b>` +
      (saldo.reservado !== 0
        ? `\n🔒 ${fmtGs(saldo.reservado)} bloqueado` +
          (saldo.proximaLiberacionISO ? ` hasta el ${formatFechaDMA(saldo.proximaLiberacionISO)}` : '') +
          `\nDisponible para usar: <b>${fmtGs(saldo.disponible)}</b>`
        : '')
  );

  return bloques.join('\n');
}
