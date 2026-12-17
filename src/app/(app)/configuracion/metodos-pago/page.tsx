import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getCurrentAccountId } from '@/lib/supabase/account';
import { revalidatePath } from 'next/cache';
import { Aviso, EmptyState, Section } from '@/components/ui/Layout';
import FormularioAlta from '@/components/ui/FormularioAlta';
import SelectorCuentaRescate from '@/components/SelectorCuentaRescate';
import NombreEditableConfig from '@/components/NombreEditableConfig';

function revalidar() {
  revalidatePath('/configuracion/metodos-pago');
  // El dashboard agrupa "Para rescatar" por la cuenta de cada método.
  revalidatePath('/');
}

async function addPaymentMethod(formData: FormData) {
  'use server';
  const accountId = await getCurrentAccountId();
  if (!accountId) throw new Error('No se encontró la cuenta del usuario');

  const nombre = String(formData.get('nombre') ?? '').trim();
  if (!nombre) return;
  const rescueAccountId = String(formData.get('rescue_account_id') ?? '') || null;

  const supabase = createSupabaseServerClient();
  const { error } = await supabase
    .from('payment_methods')
    .insert({ account_id: accountId, nombre, rescue_account_id: rescueAccountId });
  if (error) throw new Error(error.message);
  revalidar();
}

async function togglePaymentMethod(formData: FormData) {
  'use server';
  const id = String(formData.get('id'));
  const activo = formData.get('activo') === 'true';

  const supabase = createSupabaseServerClient();
  const { error } = await supabase.from('payment_methods').update({ activo: !activo }).eq('id', id);
  if (error) throw new Error(error.message);
  revalidar();
}

async function renamePaymentMethod(formData: FormData) {
  'use server';
  const id = String(formData.get('id'));
  const nombre = String(formData.get('nombre') ?? '').trim();
  if (!nombre) throw new Error('El nombre no puede quedar vacío');

  const supabase = createSupabaseServerClient();
  const { error } = await supabase.from('payment_methods').update({ nombre }).eq('id', id);
  if (error) throw new Error(error.message);
  revalidar();
}

async function setRescueAccount(formData: FormData) {
  'use server';
  const id = String(formData.get('id'));
  const rescueAccountId = String(formData.get('rescue_account_id') ?? '') || null;

  const supabase = createSupabaseServerClient();
  const { error } = await supabase
    .from('payment_methods')
    .update({ rescue_account_id: rescueAccountId })
    .eq('id', id);
  if (error) throw new Error(error.message);
  revalidar();
}

async function addRescueAccount(formData: FormData) {
  'use server';
  const accountId = await getCurrentAccountId();
  if (!accountId) throw new Error('No se encontró la cuenta del usuario');

  const texto = (campo: string) => String(formData.get(campo) ?? '').trim() || null;
  const nombre = texto('nombre');
  if (!nombre) return;

  const supabase = createSupabaseServerClient();
  const { error } = await supabase.from('rescue_accounts').insert({
    account_id: accountId,
    nombre,
    banco: texto('banco'),
    numero_cuenta: texto('numero_cuenta'),
    titular: texto('titular'),
  });
  if (error) throw new Error(error.message);
  revalidar();
}

async function toggleRescueAccount(formData: FormData) {
  'use server';
  const id = String(formData.get('id'));
  const activo = formData.get('activo') === 'true';

  const supabase = createSupabaseServerClient();
  const { error } = await supabase.from('rescue_accounts').update({ activo: !activo }).eq('id', id);
  if (error) throw new Error(error.message);
  revalidar();
}

export default async function MetodosPagoPage() {
  const accountId = await getCurrentAccountId();
  const supabase = createSupabaseServerClient();

  const [{ data: metodos, error }, { data: cuentas, error: errorCuentas }] = accountId
    ? await Promise.all([
        supabase
          .from('payment_methods')
          .select('*')
          .eq('account_id', accountId)
          .order('created_at'),
        supabase
          .from('rescue_accounts')
          .select('*')
          .eq('account_id', accountId)
          .order('created_at'),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];

  const listaCuentas = cuentas ?? [];
  const cuentasActivas = listaCuentas.filter((c) => c.activo);

  return (
    <div>
      {error && (
        <div className="mb-4">
          <Aviso tono="error">
            No pudimos leer los datos: {error.message}. Revisá que el esquema{' '}
            <code>finanzas_py</code> esté expuesto en Supabase (Project Settings → API → Exposed
            schemas).
          </Aviso>
        </div>
      )}
      {errorCuentas && (
        <div className="mb-4">
          <Aviso tono="error">
            No pudimos leer las cuentas de rescate: {errorCuentas.message}. ¿Ya se corrió{' '}
            <code>supabase/cuentas_rescate.sql</code>?
          </Aviso>
        </div>
      )}
      {!accountId && (
        <div className="mb-4">
          <Aviso tono="alerta">
            No encontramos una cuenta vinculada a esta sesión. Cerrá sesión y volvé a entrar.
          </Aviso>
        </div>
      )}

      <Section titulo="Métodos de pago">
        <FormularioAlta action={addPaymentMethod} className="mb-5 flex flex-col gap-2 sm:flex-row">
          <input
            name="nombre"
            placeholder="Ej: Tarjeta familiar, Efectivo, Transferencia"
            className="field flex-1"
            required
          />
          {cuentasActivas.length > 0 && (
            <select name="rescue_account_id" defaultValue="" className="field sm:w-56">
              <option value="">Sin cuenta de rescate</option>
              {cuentasActivas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          )}
          <button className="btn-primary sm:w-auto">Agregar</button>
        </FormularioAlta>

        <ul className="card divide-y divide-line overflow-hidden">
          {(metodos ?? []).map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <NombreEditableConfig
                id={m.id}
                nombre={m.nombre}
                activo={m.activo}
                action={renamePaymentMethod}
              />
              <div className="flex flex-wrap items-center gap-2">
                {listaCuentas.length > 0 && (
                  <SelectorCuentaRescate
                    // defaultValue del select solo se lee al montar: la key
                    // lo remonta cuando el dato guardado cambia.
                    key={m.rescue_account_id ?? 'ninguna'}
                    metodoId={m.id}
                    valor={m.rescue_account_id ?? null}
                    cuentas={listaCuentas}
                    action={setRescueAccount}
                  />
                )}
                <form action={togglePaymentMethod}>
                  <input type="hidden" name="id" value={m.id} />
                  <input type="hidden" name="activo" value={String(m.activo)} />
                  <button className="btn-row whitespace-nowrap text-ink-500 hover:bg-canvas">
                    {m.activo ? 'Desactivar' : 'Activar'}
                  </button>
                </form>
              </div>
            </li>
          ))}
          {(metodos ?? []).length === 0 && (
            <EmptyState mensaje="Todavía no cargaste métodos de pago." />
          )}
        </ul>
      </Section>

      <Section titulo="Cuentas de rescate del fondo">
        <p className="mb-3 text-sm text-ink-500">
          Las cuentas a las que el fondo puede transferir un rescate. Asignale una a cada método de
          pago y el dashboard te va a sumar, por cuenta, cuánto rescatar.
        </p>
        <FormularioAlta
          action={addRescueAccount}
          className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]"
        >
          <input name="nombre" placeholder="Nombre (ej: Itaú caja de ahorro)" className="field" required />
          <input name="banco" placeholder="Banco" className="field" />
          <input name="numero_cuenta" placeholder="Nº de cuenta" className="field" />
          <input name="titular" placeholder="Titular" className="field" />
          <button className="btn-primary sm:w-auto">Agregar</button>
        </FormularioAlta>

        <ul className="card divide-y divide-line overflow-hidden">
          {listaCuentas.map((c) => {
            const metodosDeCuenta = (metodos ?? []).filter((m) => m.rescue_account_id === c.id);
            return (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className={c.activo ? 'text-ink' : 'text-ink-400 line-through'}>{c.nombre}</p>
                  <p className="text-xs text-ink-400">
                    {[c.banco, c.numero_cuenta && `Nº ${c.numero_cuenta}`, c.titular]
                      .filter(Boolean)
                      .join(' · ') || 'Sin datos bancarios'}
                  </p>
                  {metodosDeCuenta.length > 0 && (
                    <p className="text-xs text-ink-500">
                      Métodos: {metodosDeCuenta.map((m) => m.nombre).join(', ')}
                    </p>
                  )}
                </div>
                <form action={toggleRescueAccount}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="activo" value={String(c.activo)} />
                  <button className="btn-row whitespace-nowrap text-ink-500 hover:bg-canvas">
                    {c.activo ? 'Desactivar' : 'Activar'}
                  </button>
                </form>
              </li>
            );
          })}
          {listaCuentas.length === 0 && (
            <EmptyState mensaje="Todavía no cargaste cuentas de rescate." />
          )}
        </ul>
      </Section>
    </div>
  );
}
