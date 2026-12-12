import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { parsearCreditoBanco, mensajeCredito } from '@/lib/creditoBanco';
import { enviarPush } from '@/lib/push';

export const dynamic = 'force-dynamic';

/**
 * Recibe los correos del banco que reenvía el Google Apps Script del
 * Gmail del titular (ver Configuración → Notificaciones) y, si es un
 * crédito recibido, manda una notificación push a todos los dispositivos
 * de la cuenta.
 *
 * Auth: header "Authorization: Bearer <clave>", la clave que se genera en
 * esa pantalla. Se guarda solo su hash, y el hash identifica la cuenta.
 *
 * Usa service role porque corre sin sesión de usuario (server-to-server,
 * igual que el cron), así que NO pasa por RLS: todo se filtra por el
 * account_id que resuelve la clave.
 *
 * Responde 200 también para los correos que no son créditos y los
 * repetidos: el script solo reintenta ante un error, y esos casos no lo son.
 */
export async function POST(request: NextRequest) {
  const clave = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!clave) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('Falta SUPABASE_SERVICE_ROLE_KEY en las variables de entorno');
    }
    const supabase = createSupabaseServiceClient();

    const keyHash = createHash('sha256').update(clave).digest('hex');
    const { data: registro, error: errorClave } = await supabase
      .from('bank_notice_keys')
      .select('account_id')
      .eq('key_hash', keyHash)
      .maybeSingle();
    if (errorClave) throw new Error(`Verificando la clave: ${errorClave.message}`);
    if (!registro) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

    const accountId: string = registro.account_id;
    await supabase
      .from('bank_notice_keys')
      .update({ ultimo_uso_at: new Date().toISOString() })
      .eq('account_id', accountId);

    const body = await request.json().catch(() => null);
    const html = typeof body?.html === 'string' ? body.html : '';
    const idMensaje = typeof body?.id === 'string' ? body.id : null;
    if (!html) return NextResponse.json({ error: 'Falta el HTML del correo' }, { status: 400 });

    const credito = parsearCreditoBanco(html);
    if (!credito) return NextResponse.json({ ok: true, resultado: 'no es un crédito' });

    const comprobante = credito.comprobante ?? (idMensaje ? `gmail:${idMensaje}` : null);
    if (!comprobante) {
      return NextResponse.json({ error: 'El correo no trae comprobante ni id de mensaje' }, { status: 400 });
    }

    // Primero se anota y después se avisa: si el script reintenta (o dos
    // ejecuciones se pisan), el unique (account_id, comprobante) frena el
    // segundo aviso.
    const { data: nuevo, error: errorInsert } = await supabase
      .from('bank_credit_notices')
      .upsert(
        {
          account_id: accountId,
          comprobante,
          importe: credito.importe,
          moneda: credito.moneda,
          fecha_hora: credito.fechaHoraISO,
          enviado_por: credito.enviadoPor,
          entidad_pagadora: credito.entidadPagadora,
          cuenta_credito: credito.cuentaCredito,
          comentario: credito.comentario,
        },
        { onConflict: 'account_id,comprobante', ignoreDuplicates: true }
      )
      .select('id');
    if (errorInsert) throw new Error(`Guardando el crédito: ${errorInsert.message}`);
    if (!nuevo || nuevo.length === 0) {
      return NextResponse.json({ ok: true, resultado: 'ya avisado' });
    }

    const { titulo, cuerpo } = mensajeCredito(credito);
    let resultado;
    try {
      resultado = await enviarPush(supabase, accountId, {
        titulo,
        cuerpo,
        url: '/configuracion/notificaciones',
        tag: `credito-${comprobante}`,
      });
    } catch (err) {
      // No se pudo ni intentar (ej. faltan las claves VAPID): se borra la
      // marca para que el reintento del script vuelva a avisar.
      await supabase.from('bank_credit_notices').delete().eq('id', nuevo[0].id);
      throw err;
    }

    await supabase
      .from('bank_credit_notices')
      .update({ dispositivos_avisados: resultado.enviados })
      .eq('id', nuevo[0].id);

    return NextResponse.json({ ok: true, resultado: 'avisado', ...resultado });
  } catch (err) {
    const detalle = err instanceof Error ? err.message : String(err);
    console.error('[credito-banco]', detalle);
    return NextResponse.json({ error: detalle }, { status: 500 });
  }
}
