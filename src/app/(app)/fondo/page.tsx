import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getCurrentAccountId } from '@/lib/supabase/account';
import { calcularSaldoFondo, saldoConReservas } from '@/lib/fund';
import { getMovimientosUnificados, SIN_CATEGORIA, type FiltrosMovimientos } from '@/lib/movimientos';
import { toISODate, getPeriodosAnteriores, formatPeriodoCorto, formatFechaDMA } from '@/lib/period';
import { construirExtractoMensual, construirBufferExtracto } from '@/lib/extractoMensual';
import { sendTelegramDocumentBroadcast } from '@/lib/telegram';
import ExtractoMensualPanel from '@/components/ExtractoMensualPanel';
import type { ResultadoPrueba } from '@/components/TestTelegramButton';
import MontoInput from '@/components/MontoInput';
import FechaInput from '@/components/FechaInput';
import Money from '@/components/ui/Money';
import MovimientosList from '@/components/MovimientosList';
import ChequeosHistorial from '@/components/ChequeosHistorial';
import Paginador from '@/components/ui/Paginador';
import FiltrosPanel from '@/components/ui/FiltrosPanel';
import SeccionPlegable from '@/components/ui/SeccionPlegable';
import SaldoReservado from '@/components/ui/SaldoReservado';
import { PageHeader, Section, Aviso } from '@/components/ui/Layout';
import { revalidatePath } from 'next/cache';
import { updateCategoriaMovimiento } from '@/lib/actions/entries';
import { ordenarPorNombre } from '@/lib/orden';

async function registrarChequeoSaldo(formData: FormData) {
  'use server';
  const accountId = await getCurrentAccountId();
  if (!accountId) throw new Error('No se encontró la cuenta del usuario');

  const montoInformado = Number(formData.get('monto_informado'));
  const fecha = String(formData.get('fecha') ?? '');
  if (!montoInformado || !fecha) return;

  const supabase = createSupabaseServerClient();

  const { data: movimientos } = await supabase
    .from('fund_movements')
    .select('tipo, monto')
    .eq('account_id', accountId);

  // Contra el TOTAL, reservado incluido: un ingreso reservado (fechado a
  // futuro) ya está físicamente en la cuenta, y dejarlo afuera haría que la
  // diferencia se anotara como un interés que no existe.
  const saldoEsperado = calcularSaldoFondo(movimientos ?? []);
  const interesCalculado = montoInformado - saldoEsperado;

  const { data: check, error } = await supabase
    .from('fund_balance_checks')
    .insert({
      account_id: accountId,
      fecha,
      monto_informado: montoInformado,
      saldo_esperado_sistema: saldoEsperado,
      interes_calculado: interesCalculado,
    })
    .select('id')
    .single();
  if (error) throw error;

  if (interesCalculado !== 0) {
    await supabase.from('fund_movements').insert({
      account_id: accountId,
      tipo: 'interes',
      monto: interesCalculado,
      fecha,
      referencia_tipo: 'fund_balance_checks',
      referencia_id: check.id,
      descripcion: 'Interés calculado por diferencia de saldo',
    });
  }

  revalidatePath('/fondo');
}

async function enviarExtractoPorTelegram(
  _prev: ResultadoPrueba,
  formData: FormData
): Promise<ResultadoPrueba> {
  'use server';

  try {
    const accountId = await getCurrentAccountId();
    if (!accountId) {
      return { ok: false, mensaje: 'No se encontró la cuenta de tu sesión.' };
    }

    const periodoISO = String(formData.get('periodo') ?? '');
    if (!periodoISO) {
      return { ok: false, mensaje: 'Falta elegir un período.' };
    }

    if (!process.env.TELEGRAM_BOT_TOKEN) {
      return {
        ok: false,
        mensaje: 'Falta TELEGRAM_BOT_TOKEN en las variables de entorno de Vercel.',
      };
    }

    const supabase = createSupabaseServerClient();
    const { data: destinatarios } = await supabase
      .from('telegram_recipients')
      .select('chat_id')
      .eq('account_id', accountId)
      .eq('activo', true);

    const chatIds = (destinatarios ?? []).map((d) => d.chat_id);
    if (chatIds.length === 0) {
      return { ok: false, mensaje: 'No hay destinatarios de Telegram activos.' };
    }

    const extracto = await construirExtractoMensual(supabase, accountId, periodoISO);
    const buffer = construirBufferExtracto(extracto);
    const caption =
      `<b>Extracto — ${extracto.periodoLabel}</b>\n` +
      `Saldo anterior: ₲ ${extracto.saldoAnterior.toLocaleString('es-PY')}\n` +
      `Saldo final: ₲ ${extracto.saldoFinal.toLocaleString('es-PY')}`;

    const { enviados, fallidos } = await sendTelegramDocumentBroadcast(
      chatIds,
      buffer,
      `extracto_${periodoISO}.xlsx`,
      caption
    );

    if (fallidos.length > 0) {
      return {
        ok: false,
        mensaje: `Enviado a ${enviados} de ${chatIds.length}. Falló: ${fallidos
          .map((f) => `${f.chatId} — ${f.error}`)
          .join(' · ')}`,
      };
    }

    return {
      ok: true,
      mensaje: `Extracto enviado a ${enviados} destinatario${enviados === 1 ? '' : 's'}.`,
    };
  } catch (err) {
    const detalle = err instanceof Error ? err.message : String(err);
    return { ok: false, mensaje: `No se pudo enviar: ${detalle}` };
  }
}

const POR_PAGINA = 25;

export default async function FondoPage({
  searchParams,
}: {
  searchParams: FiltrosMovimientos & { pagina?: string };
}) {
  const accountId = await getCurrentAccountId();
  const supabase = createSupabaseServerClient();

  if (!accountId) {
    return (
      <Aviso tono="alerta">
        No encontramos una cuenta vinculada a esta sesión. Cerrá sesión y volvé a entrar.
      </Aviso>
    );
  }

  const [
    { data: movimientosFondo },
    { data: chequeos },
    movimientos,
    { data: destinatariosTelegram },
    { data: categoriasSinOrden },
    { data: rescatados },
  ] = await Promise.all([
    supabase.from('fund_movements').select('*').eq('account_id', accountId),
    supabase
      .from('fund_balance_checks')
      .select('*')
      .eq('account_id', accountId)
      .order('fecha', { ascending: false })
      .limit(24),
    getMovimientosUnificados(accountId, searchParams),
    supabase
      .from('telegram_recipients')
      .select('id')
      .eq('account_id', accountId)
      .eq('activo', true),
    supabase.from('categories').select('id, nombre').eq('account_id', accountId),
    // La lista de abajo solo trae gastos pagados, pero la plata sale del
    // fondo al rescatar: sin esto la cuenta contra el saldo no cerraría.
    supabase
      .from('expense_entries')
      .select('monto')
      .eq('account_id', accountId)
      .eq('estado', 'rescatado'),
  ]);
  const categorias = ordenarPorNombre(categoriasSinOrden);

  // El número grande es el total físico (el mismo de la conciliación de
  // abajo); lo bloqueado hasta su fecha y el disponible van aparte.
  const saldo = saldoConReservas(movimientosFondo ?? [], toISODate(new Date()));
  const saldoActual = saldo.total;
  const totalGastos = movimientos.filter((m) => m.tipo === 'Gasto').reduce((a, m) => a + m.monto, 0);
  const totalIngresos = movimientos
    .filter((m) => m.tipo === 'Ingreso')
    .reduce((a, m) => a + m.monto, 0);
  const totalIntereses = movimientos
    .filter((m) => m.tipo === 'Interés')
    .reduce((a, m) => a + m.monto, 0);
  const saldoInicial = movimientos
    .filter((m) => m.tipo === 'Saldo inicial')
    .reduce((a, m) => a + m.monto, 0);
  const haySaldoInicial = movimientos.some((m) => m.tipo === 'Saldo inicial');
  // Antes se mostraba "Neto" = ingresos − egresos: dejaba afuera intereses
  // y saldo inicial, así que nunca coincidía con el saldo del fondo y
  // confundía. La variación suma todo lo que mueve el saldo, y sin filtros
  // saldo inicial + variación = saldo actual.
  const variacion = totalIngresos + totalIntereses - totalGastos;
  const rescatadoSinPagar = (rescatados ?? []).reduce((a, g) => a + Number(g.monto), 0);
  const ultimoChequeo = (chequeos ?? [])[0];

  const paginaActual = Math.max(1, Number(searchParams.pagina) || 1);
  const totalPaginas = Math.max(1, Math.ceil(movimientos.length / POR_PAGINA));
  const paginaSegura = Math.min(paginaActual, totalPaginas);
  const movimientosPagina = movimientos.slice(
    (paginaSegura - 1) * POR_PAGINA,
    paginaSegura * POR_PAGINA
  );

  const periodosDisponibles = getPeriodosAnteriores(12)
    .slice()
    .reverse()
    .map((p) => ({ iso: toISODate(p), label: formatPeriodoCorto(p) }));

  const hayFiltros = Boolean(
    searchParams.q ||
      searchParams.tipo ||
      searchParams.origen ||
      searchParams.categoria ||
      searchParams.desde ||
      searchParams.hasta
  );
  const queryString = new URLSearchParams(
    Object.entries(searchParams).filter(([, v]) => v) as [string, string][]
  ).toString();

  return (
    <div>
      <PageHeader titulo="Fondo mutuo" />

      {/* ---------- Saldo ---------- */}
      <section className="mb-6 overflow-hidden rounded-card bg-ink px-5 py-5 text-white sm:px-6">
        <p className="text-[11px] uppercase tracking-[0.14em] text-ink-300">
          Saldo actual
        </p>
        <p className="mt-1.5 font-mono text-[32px] font-semibold leading-none tracking-tight sm:text-[38px]">
          <span className="mr-2 text-[0.5em] font-normal text-ink-300">₲</span>
          {new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 }).format(Math.round(saldo.total))}
        </p>
        <SaldoReservado saldo={saldo} />
      </section>

      {/* ---------- Registrar saldo real / interés ----------
          Plegada por defecto: se usa de vez en cuando. El último registro
          se ve igual en el resumen, sin abrirla. */}
      <SeccionPlegable
        titulo="Registrar saldo real"
        resumen={
          ultimoChequeo && (
            <>
              Último: {formatFechaDMA(ultimoChequeo.fecha)} ·{' '}
              <Money value={ultimoChequeo.monto_informado} size="sm" className="text-ink-500" />
            </>
          )
        }
      >
        <div className="card p-4">
          <p className="mb-3 text-sm text-ink-500">
            La diferencia contra el saldo calculado se registra como interés.
          </p>
          <form action={registrarChequeoSaldo} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <div>
              <label className="label" htmlFor="saldo-real">
                Saldo del banco
              </label>
              <MontoInput name="monto_informado" placeholder="0" required />
            </div>
            <div>
              <label className="label" htmlFor="fecha-chequeo">
                Fecha
              </label>
              <FechaInput
                id="fecha-chequeo"
                name="fecha"
                tamano="base"
                defaultValue={new Date().toISOString().slice(0, 10)}
                required
              />
            </div>
            <button className="btn-primary">Registrar</button>
          </form>

          <ChequeosHistorial chequeos={chequeos ?? []} />

        </div>
      </SeccionPlegable>

      {/* ---------- Extracto mensual (plegado: uso ocasional) ---------- */}
      <SeccionPlegable titulo="Extracto mensual" resumen="Excel o Telegram por período">
        <ExtractoMensualPanel
          periodos={periodosDisponibles}
          hayDestinatarios={(destinatariosTelegram ?? []).length > 0}
          enviarPorTelegram={enviarExtractoPorTelegram}
        />
      </SeccionPlegable>

      {/* ---------- Movimientos ---------- */}
      <Section titulo="Movimientos confirmados">
        <div className="card mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-2 px-4 py-3">
          {haySaldoInicial && (
            <span className="text-sm text-ink-400">
              Saldo inicial <Money value={saldoInicial} size="sm" className="font-semibold text-ink" />
            </span>
          )}
          <span className="text-sm text-ink-400">
            Egresos <Money value={totalGastos} size="sm" className="font-semibold text-brick-600" />
          </span>
          <span className="text-sm text-ink-400">
            Ingresos{' '}
            <Money value={totalIngresos} size="sm" className="font-semibold text-pine-700" />
          </span>
          <span className="text-sm text-ink-400">
            Intereses{' '}
            <Money
              value={Math.abs(totalIntereses)}
              signo={totalIntereses < 0 ? 'egreso' : 'ingreso'}
              size="sm"
              className={`font-semibold ${totalIntereses < 0 ? 'text-brick-600' : 'text-pine-700'}`}
            />
          </span>
          <span
            className="text-sm text-ink-400"
            title="Ingresos + intereses − egresos de los movimientos listados"
          >
            Variación{' '}
            <Money
              value={Math.abs(variacion)}
              signo={variacion >= 0 ? 'ingreso' : 'egreso'}
              size="sm"
              className={`font-semibold ${variacion >= 0 ? 'text-pine-700' : 'text-brick-600'}`}
            />
          </span>
          {!hayFiltros && rescatadoSinPagar > 0 && (
            <span
              className="text-sm text-ink-400"
              title="Gastos rescatados (la plata ya salió del fondo) que todavía no se marcaron pagados: no figuran en esta lista"
            >
              Rescatado sin pagar{' '}
              <Money value={rescatadoSinPagar} signo="egreso" size="sm" className="font-semibold text-ochre-700" />
            </span>
          )}
          {/* Solo si la cuenta cierra de verdad (sin filtros y con saldo
              inicial cargado): mejor no mostrar nada que una igualdad falsa. */}
          {haySaldoInicial &&
            !hayFiltros &&
            Math.abs(saldoInicial + variacion - rescatadoSinPagar - saldoActual) < 1 && (
              <p className="w-full text-xs text-ink-400">
                Saldo inicial + variación
                {rescatadoSinPagar > 0 && ' − rescatado sin pagar'} = saldo actual (
                <Money value={saldoActual} size="sm" className="text-ink-500" />
                ).
              </p>
            )}
        </div>

        <FiltrosPanel hayFiltrosActivos={hayFiltros}>
          <form method="GET" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-3">
              <label className="label" htmlFor="q">
                Buscar
              </label>
              <input
                id="q"
                name="q"
                defaultValue={searchParams.q ?? ''}
                placeholder="Nombre del movimiento"
                className="field"
              />
            </div>
            <div>
              <label className="label" htmlFor="tipo">
                Tipo
              </label>
              <select id="tipo" name="tipo" defaultValue={searchParams.tipo ?? ''} className="field">
                <option value="">Todos</option>
                <option value="Gasto">Gasto</option>
                <option value="Ingreso">Ingreso</option>
                <option value="Interés">Interés</option>
                <option value="Saldo inicial">Saldo inicial</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="origen">
                Origen
              </label>
              <select id="origen" name="origen" defaultValue={searchParams.origen ?? ''} className="field">
                <option value="">Todos</option>
                <option value="Regular">Regular</option>
                <option value="Extra">Extra</option>
                <option value="Fondo">Fondo</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="categoria">
                Categoría
              </label>
              <select
                id="categoria"
                name="categoria"
                defaultValue={searchParams.categoria ?? ''}
                className="field"
              >
                <option value="">Todas</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
                <option value={SIN_CATEGORIA}>Sin categoría</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="desde">
                Desde
              </label>
              <FechaInput
                id="desde"
                name="desde"
                tamano="base"
                defaultValue={searchParams.desde ?? ''}
              />
            </div>
            <div>
              <label className="label" htmlFor="hasta">
                Hasta
              </label>
              <FechaInput
                id="hasta"
                name="hasta"
                tamano="base"
                defaultValue={searchParams.hasta ?? ''}
              />
            </div>
            <div className="col-span-2 flex flex-wrap gap-2 sm:col-span-3">
              <button className="btn-primary flex-1 sm:flex-none">Aplicar</button>
              {hayFiltros && (
                <a href="/fondo" className="btn-secondary">
                  Limpiar
                </a>
              )}
              <a
                href={`/api/movimientos/export${queryString ? `?${queryString}` : ''}`}
                className="btn-secondary sm:ml-auto"
              >
                Descargar Excel
              </a>
            </div>
          </form>
        </FiltrosPanel>

        <MovimientosList
          movimientos={movimientosPagina.map((m) => ({
            id: m.id,
            tipo: m.tipo,
            origen: m.origen,
            nombre: m.nombre,
            fecha: toISODate(m.fecha),
            monto: m.monto,
            categoriaId: m.categoriaId,
            categoriaNombre: m.categoriaNombre,
          }))}
          categorias={categorias}
          actualizarCategoria={updateCategoriaMovimiento}
        />

        <Paginador
          paginaActual={paginaSegura}
          totalPaginas={totalPaginas}
          totalItems={movimientos.length}
          basePath="/fondo"
          baseParams={{
            q: searchParams.q,
            tipo: searchParams.tipo,
            origen: searchParams.origen,
            categoria: searchParams.categoria,
            desde: searchParams.desde,
            hasta: searchParams.hasta,
          }}
        />
      </Section>
    </div>
  );
}
