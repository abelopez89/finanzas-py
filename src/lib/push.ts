import webpush from 'web-push';

/**
 * Envío de notificaciones push (Web Push con claves VAPID) a los
 * dispositivos suscritos de una cuenta. En iPhone solo funciona con la
 * app agregada a la pantalla de inicio (iOS 16.4+): ver el README.
 *
 * Recibe el cliente de Supabase por parámetro, como avisos.ts: lo llama
 * tanto una Server Action (sesión del usuario) como el endpoint que
 * recibe el aviso del script de Gmail (service role, sin sesión).
 */

export type AvisoPush = {
  titulo: string;
  cuerpo: string;
  /** Ruta de la app que se abre al tocar la notificación */
  url?: string;
  /** Avisos con el mismo tag se reemplazan en vez de apilarse */
  tag?: string;
};

export type ResultadoPush = { enviados: number; fallidos: number; borrados: number };

export function faltanClavesVapid(): boolean {
  return !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY;
}

function configurar() {
  if (faltanClavesVapid()) {
    throw new Error('Faltan NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY en las variables de entorno');
  }
  // Apple rechaza el envío si el "subject" no es un mailto: o https:
  // válido. Si no se configura, alcanza con la dirección de la app.
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'https://finanzas-py.vercel.app',
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!
  );
}

export function generarClavesVapid() {
  return webpush.generateVAPIDKeys();
}

export async function enviarPush(
  supabase: any,
  accountId: string,
  aviso: AvisoPush,
  opciones: { soloUsuario?: string } = {}
): Promise<ResultadoPush> {
  configurar();

  let consulta = supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('account_id', accountId);
  if (opciones.soloUsuario) consulta = consulta.eq('auth_user_id', opciones.soloUsuario);

  const { data: subs, error } = await consulta;
  if (error) throw new Error(`Consultando dispositivos: ${error.message}`);

  const payload = JSON.stringify({
    titulo: aviso.titulo,
    cuerpo: aviso.cuerpo,
    url: aviso.url ?? '/',
    tag: aviso.tag,
  });

  const resultado: ResultadoPush = { enviados: 0, fallidos: 0, borrados: 0 };
  const vencidas: string[] = [];
  const ok: string[] = [];

  await Promise.all(
    (subs ?? []).map(async (s: { id: string; endpoint: string; p256dh: string; auth: string }) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          // Si el iPhone está apagado, que el aviso espere hasta un día.
          { TTL: 24 * 60 * 60, urgency: 'high' }
        );
        resultado.enviados++;
        ok.push(s.id);
      } catch (err: any) {
        // 404/410: el dispositivo desactivó el permiso o borró la app de
        // la pantalla de inicio. La suscripción ya no sirve: se limpia
        // para no seguir contándola como "dispositivo activo".
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          vencidas.push(s.id);
        } else {
          resultado.fallidos++;
          console.error('[push] fallo enviando', err?.statusCode, err?.body ?? err?.message);
        }
      }
    })
  );

  if (vencidas.length > 0) {
    await supabase.from('push_subscriptions').delete().in('id', vencidas);
    resultado.borrados = vencidas.length;
  }
  if (ok.length > 0) {
    await supabase
      .from('push_subscriptions')
      .update({ ultimo_envio_at: new Date().toISOString() })
      .in('id', ok);
  }

  return resultado;
}
