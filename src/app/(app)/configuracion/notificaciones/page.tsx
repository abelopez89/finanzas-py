import { headers } from 'next/headers';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getAuthUser, getCurrentAccountId } from '@/lib/supabase/account';
import { Section, EmptyState, Aviso } from '@/components/ui/Layout';
import NotificacionesPush from '@/components/NotificacionesPush';
import ScriptGmailBanco from '@/components/ScriptGmailBanco';
import { borrarDispositivo } from '@/lib/actions/push';
import { faltanClavesVapid, generarClavesVapid } from '@/lib/push';
import { formatFechaDMA } from '@/lib/period';

export const dynamic = 'force-dynamic';

const fmtGs = (n: number) => `₲ ${new Intl.NumberFormat('es-PY').format(Math.round(n))}`;

function fechaHora(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  const hora = new Intl.DateTimeFormat('es-PY', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Asuncion',
  }).format(d);
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(d);
  return `${formatFechaDMA(dia)} ${hora}`;
}

export default async function NotificacionesPage() {
  const [user, accountId] = await Promise.all([getAuthUser(), getCurrentAccountId()]);
  const supabase = createSupabaseServerClient();

  const [{ data: dispositivos }, { data: usuarios }, { data: clave }, { data: creditos }] = accountId
    ? await Promise.all([
        supabase
          .from('push_subscriptions')
          .select('id, auth_user_id, endpoint, dispositivo, created_at, ultimo_envio_at')
          .eq('account_id', accountId)
          .order('created_at'),
        supabase.from('account_users').select('auth_user_id, nombre, email').eq('account_id', accountId),
        supabase
          .from('bank_notice_keys')
          .select('created_at, ultimo_uso_at')
          .eq('account_id', accountId)
          .maybeSingle(),
        supabase
          .from('bank_credit_notices')
          .select('id, importe, moneda, fecha_hora, enviado_por, entidad_pagadora, comentario, dispositivos_avisados')
          .eq('account_id', accountId)
          .order('created_at', { ascending: false })
          .limit(10),
      ])
    : [{ data: [] }, { data: [] }, { data: null }, { data: [] }];

  const nombreDe = (authUserId: string) => {
    if (authUserId === user?.id) return 'Vos';
    const u = (usuarios ?? []).find((x) => x.auth_user_id === authUserId);
    return u?.nombre || u?.email || 'Otro usuario';
  };

  const h = headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'finanzas-py.vercel.app';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  const urlApp = `${proto}://${host}`;

  // Sin claves VAPID no se puede suscribir ni enviar nada. Se generan acá
  // (solo las ve un usuario con sesión) para no tener que instalar nada:
  // se copian a Vercel una vez y quedan fijas. Cambiarlas después
  // invalida todas las suscripciones existentes.
  const faltanClaves = faltanClavesVapid();
  const nuevasClaves = faltanClaves ? generarClavesVapid() : null;

  return (
    <div>
      <p className="mb-5 text-sm text-ink-500">
        Notificaciones push en el celular de cada uno, cuando Banco GNB acredita un depósito en la
        cuenta. Cada persona las activa en su propio iPhone, entrando con su Gmail.
      </p>

      {nuevasClaves && (
        <div className="mb-6">
        <Aviso tono="alerta">
          <p className="mb-2 font-medium">Falta configurar las claves de notificación</p>
          <p className="mb-2">
            Cargá estas tres variables en Vercel (Settings → Environment Variables, para Production y
            Preview) y hacé un redeploy. Se generan nuevas cada vez que abrís esta pantalla: usá
            las de una sola vez, las tres juntas.
          </p>
          <div className="space-y-1.5 break-all rounded-md bg-surface px-2.5 py-2 font-mono text-xs">
            <p>NEXT_PUBLIC_VAPID_PUBLIC_KEY={nuevasClaves.publicKey}</p>
            <p>VAPID_PRIVATE_KEY={nuevasClaves.privateKey}</p>
            <p>VAPID_SUBJECT=https://finanzas-py.vercel.app</p>
          </div>
        </Aviso>
        </div>
      )}

      <Section titulo="Este dispositivo">
        {faltanClaves ? (
          <p className="card p-4 text-sm text-ink-500">
            Disponible cuando estén cargadas las claves de arriba.
          </p>
        ) : (
          <NotificacionesPush
            clavePublica={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!}
            endpointsRegistrados={(dispositivos ?? []).map((d) => d.endpoint)}
          />
        )}
      </Section>

      <Section titulo="Dispositivos que reciben avisos">
        <ul className="card divide-y divide-line overflow-hidden">
          {(dispositivos ?? []).map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-ink">
                  {nombreDe(d.auth_user_id)} · {d.dispositivo ?? 'Dispositivo'}
                </p>
                <p className="mt-0.5 text-xs text-ink-400">
                  Activado el {fechaHora(d.created_at)}
                  {d.ultimo_envio_at && ` · último aviso ${fechaHora(d.ultimo_envio_at)}`}
                </p>
              </div>
              <form action={borrarDispositivo}>
                <input type="hidden" name="id" value={d.id} />
                <button className="btn-row whitespace-nowrap text-ink-500 hover:bg-canvas">Quitar</button>
              </form>
            </li>
          ))}
          {(dispositivos ?? []).length === 0 && (
            <EmptyState mensaje="Todavía nadie activó las notificaciones." />
          )}
        </ul>
      </Section>

      <Section titulo="Correo del banco → aviso">
        <div className="card p-4 text-sm text-ink-600">
          <p className="mb-3">
            El banco avisa los créditos por correo (remitente{' '}
            <span className="font-mono text-xs">noreply@bancognb.com.py</span>, asunto «Transferencia
            SPI»). Un script en la cuenta de Google del titular revisa el Gmail cada minuto y le pasa
            cada correo nuevo a la app, que manda la notificación.
          </p>
          <p className="mb-3">
            Estado:{' '}
            {clave ? (
              <span className="text-ink">
                clave generada el {fechaHora(clave.created_at)}
                {clave.ultimo_uso_at
                  ? ` · el script avisó por última vez el ${fechaHora(clave.ultimo_uso_at)}`
                  : ' · el script todavía no se comunicó'}
              </span>
            ) : (
              <span className="text-ochre-700">sin configurar</span>
            )}
          </p>

          <ol className="mb-4 list-decimal space-y-1 pl-5">
            <li>
              Generá el script acá abajo y copialo. Hacelo desde la app de producción, para que
              apunte a ella.
            </li>
            <li>
              Con la cuenta de Google que recibe los correos del banco, entrá a{' '}
              <span className="font-mono text-xs">script.google.com</span> → Nuevo proyecto, borrá
              lo que trae y pegá el script. Guardá.
            </li>
            <li>
              Elegí la función <span className="font-mono text-xs">instalar</span> y tocá Ejecutar.
              Google pide permiso para leer el Gmail: «Configuración avanzada» → «Ir a… (no
              seguro)» → Permitir. Es tu propio script, por eso aparece esa advertencia.
            </li>
            <li>Listo: desde ese momento revisa el correo cada minuto.</li>
          </ol>

          <ScriptGmailBanco urlApp={urlApp} tieneClave={Boolean(clave)} />
        </div>
      </Section>

      <Section titulo="Últimos créditos avisados">
        <ul className="card divide-y divide-line overflow-hidden">
          {(creditos ?? []).map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-ink">{c.enviado_por ?? 'Remitente sin leer'}</p>
                <p className="mt-0.5 text-xs text-ink-400">
                  {fechaHora(c.fecha_hora)}
                  {c.entidad_pagadora && ` · ${c.entidad_pagadora}`}
                  {c.comentario && ` · ${c.comentario}`}
                  {` · avisado a ${c.dispositivos_avisados} dispositivo${c.dispositivos_avisados === 1 ? '' : 's'}`}
                </p>
              </div>
              <p className="amount whitespace-nowrap font-medium text-pine-700">
                {c.importe == null
                  ? '—'
                  : c.moneda && c.moneda !== 'PYG'
                    ? `${c.moneda} ${Number(c.importe).toLocaleString('es-PY')}`
                    : fmtGs(Number(c.importe))}
              </p>
            </li>
          ))}
          {(creditos ?? []).length === 0 && <EmptyState mensaje="Todavía no llegó ningún crédito." />}
        </ul>
      </Section>
    </div>
  );
}
