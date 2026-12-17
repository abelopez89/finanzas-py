import type { AvisoPush } from '@/lib/push';

const fmtGs = (n: number) => `₲ ${new Intl.NumberFormat('es-PY').format(Math.round(n))}`;

const diaAsuncion = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(d);

/**
 * Push de la tarde con lo rescatado del fondo en el día, sumado por cuenta
 * de rescate (la cuenta a la que se transfirió), para cotejarlo contra los
 * créditos que avisa el banco.
 *
 * "Rescatado hoy" = movimientos de egreso de gastos cuyo created_at cae
 * hoy en Asunción: es cuando se marcó el gasto, que es lo que se quiere
 * repasar. No se usa fund_movements.fecha porque admite una fecha elegida
 * a mano (cargar con atraso algo que pasó otro día). Un gasto que salta de
 * pendiente a pagado también crea ese movimiento y entra: la plata salió
 * del fondo igual. Si se revirtió a pendiente, el movimiento ya no existe.
 *
 * La cuenta se lee en vivo del método de pago, igual que el dashboard.
 * Recibe el cliente de Supabase por parámetro: lo llama el cron, sin sesión.
 * Devuelve null si hoy no se rescató nada (no se manda push).
 */
export async function construirAvisoRescatesDelDia(
  supabase: any,
  accountId: string,
  ahora: Date = new Date()
): Promise<AvisoPush | null> {
  const hoy = diaAsuncion(ahora);
  // Margen de sobra para cubrir el día completo en Asunción sin depender
  // del offset horario; el filtro exacto es el de diaAsuncion de abajo.
  const desde = new Date(ahora.getTime() - 36 * 60 * 60 * 1000).toISOString();

  const { data: movs, error } = await supabase
    .from('fund_movements')
    .select('referencia_id, monto, created_at')
    .eq('account_id', accountId)
    .eq('tipo', 'egreso')
    .eq('referencia_tipo', 'expense_entries')
    .gte('created_at', desde);
  if (error) throw new Error(`Consultando movimientos del fondo: ${error.message}`);

  const deHoy = (movs ?? []).filter(
    (m: { created_at: string }) => diaAsuncion(new Date(m.created_at)) === hoy
  ) as Array<{ referencia_id: string; monto: number }>;
  if (deHoy.length === 0) return null;

  const { data: gastos, error: errorGastos } = await supabase
    .from('expense_entries')
    .select('id, payment_methods(nombre, rescue_accounts(id, nombre, banco))')
    .eq('account_id', accountId)
    .in('id', deHoy.map((m) => m.referencia_id));
  if (errorGastos) throw new Error(`Consultando gastos: ${errorGastos.message}`);

  const gastoPorId = new Map<string, any>((gastos ?? []).map((g: any) => [g.id, g]));

  // Mismo agrupamiento que el aviso diario y PanelRescateHoy: una cuenta
  // por renglón, y un método sin cuenta asignada como su propio renglón.
  const grupos = new Map<string, { nombre: string; banco: string | null; conCuenta: boolean; total: number; cantidad: number }>();
  for (const m of deHoy) {
    const pm = gastoPorId.get(m.referencia_id)?.payment_methods;
    const cuenta = pm?.rescue_accounts ?? null;
    const metodo = pm?.nombre ?? 'Sin método';
    const key = cuenta ? `cuenta:${cuenta.id}` : `metodo:${metodo}`;
    const grupo = grupos.get(key) ?? {
      nombre: cuenta?.nombre ?? metodo,
      banco: cuenta?.banco ?? null,
      conCuenta: !!cuenta,
      total: 0,
      cantidad: 0,
    };
    grupo.total += Number(m.monto);
    grupo.cantidad++;
    grupos.set(key, grupo);
  }

  const total = deHoy.reduce((s, m) => s + Number(m.monto), 0);
  const lineas = Array.from(grupos.values())
    .sort((a, b) => Number(b.conCuenta) - Number(a.conCuenta) || b.total - a.total)
    .map((g) => {
      const etiqueta = g.conCuenta
        ? g.banco ? `${g.nombre} (${g.banco})` : g.nombre
        : `${g.nombre} · sin cuenta de rescate`;
      return `• ${etiqueta}: ${fmtGs(g.total)}`;
    });

  const cantidad = deHoy.length === 1 ? '1 gasto' : `${deHoy.length} gastos`;
  return {
    titulo: `Rescatado hoy: ${fmtGs(total)}`,
    cuerpo: `${lineas.join('\n')}\n${cantidad}`,
    url: '/fondo',
    // Si el cron se dispara dos veces el mismo día, el segundo reemplaza
    // al primero en el celular en vez de apilarse.
    tag: `rescates-${hoy}`,
  };
}
