import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { enviarPush, faltanClavesVapid } from '@/lib/push';
import { construirAvisoRescatesDelDia } from '@/lib/avisoRescates';

// Sin caché: cada llamada tiene que leer el estado real del día.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Push con los rescates del día, sumados por cuenta de rescate. Va aparte
 * del aviso de la mañana (notificar-vencimientos) porque tiene otro
 * horario: a la tarde, cuando los rescates del día ya se marcaron.
 * Los días sin rescates no manda nada.
 *
 * Configuración en cron-job.org (un trabajo nuevo, además del de la mañana):
 *   URL:      https://<tu-dominio>.vercel.app/api/cron/aviso-rescates
 *   Horario:  14:00, con zona horaria America/Asuncion
 *   Auth:     header  Authorization: Bearer <CRON_SECRET>
 *             o bien  ?token=<CRON_SECRET> en la URL.
 *
 * Usa service role porque corre sin sesión de usuario, así que NO pasa por
 * RLS: filtra explícitamente por cada account_id.
 */
export async function GET(request: NextRequest) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) {
    return NextResponse.json({ error: 'Falta CRON_SECRET en las variables de entorno' }, { status: 500 });
  }

  const authHeader = request.headers.get('authorization');
  const tokenQuery = request.nextUrl.searchParams.get('token');
  if (authHeader !== `Bearer ${secreto}` && tokenQuery !== secreto) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('Falta SUPABASE_SERVICE_ROLE_KEY en las variables de entorno');
    }
    if (faltanClavesVapid()) {
      throw new Error('Faltan NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY en las variables de entorno');
    }

    const supabase = createSupabaseServiceClient();

    // Solo las cuentas con algún dispositivo activado: sin eso no hay a
    // quién avisar y no vale la pena consultar sus movimientos.
    const { data: subs, error: errorSubs } = await supabase
      .from('push_subscriptions')
      .select('account_id');
    if (errorSubs) throw new Error(`Consultando dispositivos: ${errorSubs.message}`);

    const cuentas = Array.from(new Set((subs ?? []).map((s) => s.account_id as string)));
    const resumen: Array<Record<string, unknown>> = [];

    for (const accountId of cuentas) {
      try {
        const aviso = await construirAvisoRescatesDelDia(supabase, accountId);
        if (aviso === null) {
          resumen.push({ accountId, omitido: true, motivo: 'sin rescates hoy' });
          continue;
        }
        const resultado = await enviarPush(supabase, accountId, aviso);
        resumen.push({ accountId, ...resultado });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Error desconocido';
        console.error(`Error con aviso de rescates, cuenta ${accountId}:`, err);
        resumen.push({ accountId, error: message });
      }
    }

    return NextResponse.json({ ok: true, ejecutado: new Date().toISOString(), cuentas: cuentas.length, resumen });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error en cron aviso-rescates:', err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
