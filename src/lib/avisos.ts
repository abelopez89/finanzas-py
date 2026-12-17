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
  cuenta: { id: string; nombre: string; banco: string | null; numero: string | null } | null;
};

/**
 * Totales a rescatar por cuenta de rescate, con el mismo criterio que el
 * panel "Para rescatar" del dashboard (PanelRescateHoy): una cuenta por
 * renglón con los métodos que junta, y un método sin cuenta asignada como
 * su propio renglón. Así el aviso dice directo cuánto pedir al fondo y a
 * qué cuenta, sin tener que sumar a mano la lista de arriba.
 */
function bloqueRescatePorCuenta(gastos: GastoAviso[]): string | null {
  // Si ningún método tiene cuenta, el bloque repetiría el total de arriba
  // sin agregar nada.
  if (!gastos.some((g) => g.cuenta)) return null;

  const grupos = new Map<
    string,
    { cuenta: GastoAviso['cuenta']; nombre: string; metodos: Set<string>; total: number }
  >();
  for (const g of gastos) {
    const metodo = g.metodo ?? 'Sin método';
    const key = g.cuenta ? `cuenta:${g.cuenta.id}` : `metodo:${metodo}`;
    const grupo = grupos.get(key) ?? {
      cuenta: g.cuenta,
      nombre: g.cuenta?.nombre ?? metodo,
      metodos: new Set<string>(),
      total: 0,
    };
    grupo.metodos.add(metodo);
    grupo.total += g.monto;
    grupos.set(key, grupo);
  }

  const lineas = Array.from(grupos.values())
    .sort((a, b) => Number(!a.cuenta) - Number(!b.cuenta) || b.total - a.total)
    .map((gr) => {
      if (!gr.cuenta) {
        return `• <b>${escapeHtml(gr.nombre)}</b> — ${fmtGs(gr.total)} · <i>sin cuenta de rescate</i>`;
      }
      const detalle = [
        gr.cuenta.banco && escapeHtml(gr.cuenta.banco),
        // <code>: en Telegram se copia con un toque.
        gr.cuenta.numero && `Nº <code>${escapeHtml(gr.cuenta.numero)}</code>`,
        escapeHtml(Array.from(gr.metodos).join(', ')),
      ].filter(Boolean);
      return `• <b>${escapeHtml(gr.nombre)}</b> — <b>${fmtGs(gr.total)}</b>\n   ${detalle.join(' · ')}`;
    });

  return `\n💸 <b>Rescate por cuenta</b>\n${lineas.join('\n')}`;
}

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
      .select('nombre, monto, estado, dia, periodo, es_extra, fecha_vencimiento, payment_methods(nombre, rescue_accounts(id, nombre, banco, numero_cuenta))')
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
    cuenta: g.payment_methods?.rescue_accounts
      ? {
          id: g.payment_methods.rescue_accounts.id,
          nombre: g.payment_methods.rescue_accounts.nombre,
          banco: g.payment_methods.rescue_accounts.banco ?? null,
          numero: g.payment_methods.rescue_accounts.numero_cuenta ?? null,
        }
      : null,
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

  // Lo mismo que suma el panel del dashboard: pendientes de hoy + atrasados.
  const porCuenta = bloqueRescatePorCuenta([...porRescatarHoy, ...atrasados]);
  if (porCuenta) bloques.push(porCuenta);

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
