'use server';

import { createHash, randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getAuthUser, getCurrentAccountId } from '@/lib/supabase/account';
import { enviarPush } from '@/lib/push';

const RUTA = '/configuracion/notificaciones';

export type SuscripcionJSON = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

async function sesion() {
  const [user, accountId] = await Promise.all([getAuthUser(), getCurrentAccountId()]);
  if (!user || !accountId) throw new Error('No se encontró la cuenta de tu sesión. Cerrá sesión y volvé a entrar.');
  return { userId: user.id, accountId };
}

export async function guardarSuscripcion(sub: SuscripcionJSON, dispositivo: string) {
  const { userId, accountId } = await sesion();
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('Suscripción inválida');

  const supabase = createSupabaseServerClient();
  // upsert por endpoint: el mismo iPhone puede volver a suscribirse (ej.
  // después de reinstalar la app en la pantalla de inicio) y Apple le
  // devuelve la misma dirección o una nueva; en ambos casos queda uno.
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      account_id: accountId,
      auth_user_id: userId,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      dispositivo: dispositivo.slice(0, 200),
    },
    { onConflict: 'endpoint' }
  );
  if (error) throw new Error(error.message);
  revalidatePath(RUTA);
}

export async function borrarSuscripcion(endpoint: string) {
  await sesion();
  const supabase = createSupabaseServerClient();
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) throw new Error(error.message);
  revalidatePath(RUTA);
}

export async function borrarDispositivo(formData: FormData) {
  await sesion();
  const id = String(formData.get('id') ?? '');
  const supabase = createSupabaseServerClient();
  const { error } = await supabase.from('push_subscriptions').delete().eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath(RUTA);
}

/** Prueba solo a los dispositivos de quien la toca, no a toda la familia. */
export async function enviarPushPrueba(): Promise<{ ok: boolean; mensaje: string }> {
  try {
    const { userId, accountId } = await sesion();
    const supabase = createSupabaseServerClient();
    const r = await enviarPush(
      supabase,
      accountId,
      {
        titulo: 'Prueba de finanzas·py',
        cuerpo: 'Si ves esto, los avisos de crédito del banco te van a llegar a este dispositivo.',
        url: RUTA,
        tag: 'prueba',
      },
      { soloUsuario: userId }
    );
    revalidatePath(RUTA);
    if (r.enviados === 0) {
      return {
        ok: false,
        mensaje:
          r.borrados > 0
            ? 'Tu dispositivo ya no acepta avisos (se desactivó el permiso). Volvé a activarlas.'
            : 'No se pudo enviar a ningún dispositivo tuyo.',
      };
    }
    return {
      ok: true,
      mensaje: `Enviada a ${r.enviados} dispositivo${r.enviados === 1 ? '' : 's'}. Puede tardar unos segundos.`,
    };
  } catch (err) {
    return { ok: false, mensaje: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Genera (o regenera) la clave con la que el script de Gmail se
 * identifica. Se devuelve en claro una única vez; en la base queda solo
 * el hash. Regenerarla invalida la anterior: el script viejo deja de
 * funcionar hasta pegar el nuevo.
 */
export async function generarClaveScript(): Promise<{ clave: string }> {
  const { accountId } = await sesion();
  const clave = randomBytes(24).toString('base64url');
  const keyHash = createHash('sha256').update(clave).digest('hex');

  const supabase = createSupabaseServerClient();
  const { error } = await supabase
    .from('bank_notice_keys')
    .upsert(
      { account_id: accountId, key_hash: keyHash, created_at: new Date().toISOString(), ultimo_uso_at: null },
      { onConflict: 'account_id' }
    );
  if (error) throw new Error(error.message);
  revalidatePath(RUTA);
  return { clave };
}
