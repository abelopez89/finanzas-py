import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getCurrentAccountId } from '@/lib/supabase/account';
import MontoInput from '@/components/MontoInput';
import FechaInput from '@/components/FechaInput';
import AvisoReemplazo from '@/components/AvisoReemplazo';
import ExtrasList from '@/components/ExtrasList';
import NuevoPanel from '@/components/ui/NuevoPanel';
import FormularioAlta from '@/components/ui/FormularioAlta';
import FiltrosPanel from '@/components/ui/FiltrosPanel';
import { PageHeader, Section, Aviso } from '@/components/ui/Layout';
import { estaVencido, getInicioPeriodoActual, toISODate } from '@/lib/period';
import {
  addExpenseExtra,
  addIncomeExtra,
  deleteExpenseExtra,
  deleteIncomeExtra,
  updateExpenseExtra,
  updateIncomeExtra,
  cambiarEstadoGasto,
  cambiarEstadoIngreso,
} from '@/lib/actions/entries';
import { ordenarPorNombre } from '@/lib/orden';

type Filtros = { estado?: string; desde?: string; hasta?: string };

export default async function ExtrasPage({ searchParams }: { searchParams: Filtros }) {
  const accountId = await getCurrentAccountId();
  const supabase = createSupabaseServerClient();

  let gastosQuery = accountId
    ? supabase
        .from('expense_entries')
        .select('*, payment_methods(nombre)')
        .eq('account_id', accountId)
        .eq('es_extra', true)
    : null;
  let ingresosQuery = accountId
    ? supabase.from('income_entries').select('*').eq('account_id', accountId).eq('es_extra', true)
    : null;

  const estado = searchParams.estado ?? '';

  if (gastosQuery && ingresosQuery) {
    // Por defecto solo lo que queda por resolver. Lo pagado/confirmado se
    // trae solo si se pide explícitamente.
    if (estado === '') {
      gastosQuery = gastosQuery.in('estado', ['pendiente', 'rescatado']);
      ingresosQuery = ingresosQuery.eq('estado', 'pendiente');
    } else if (estado !== 'todos') {
      gastosQuery = gastosQuery.eq('estado', estado);
      ingresosQuery = ingresosQuery.eq('estado', estado);
    }
    if (searchParams.desde) {
      gastosQuery = gastosQuery.gte('fecha_vencimiento', searchParams.desde);
      ingresosQuery = ingresosQuery.gte('fecha_aplicacion', searchParams.desde);
    }
    if (searchParams.hasta) {
      gastosQuery = gastosQuery.lte('fecha_vencimiento', searchParams.hasta);
      ingresosQuery = ingresosQuery.lte('fecha_aplicacion', searchParams.hasta);
    }
  }

  const [
    { data: metodosSinOrden },
    { data: categoriasSinOrden },
    { data: gastos },
    { data: ingresos },
    { data: plantillasIngreso },
    { data: ingresosPlantillaConfirmados },
  ] = accountId
    ? await Promise.all([
        supabase.from('payment_methods').select('*').eq('account_id', accountId).eq('activo', true),
        supabase.from('categories').select('*').eq('account_id', accountId).eq('activo', true),
        gastosQuery!,
        ingresosQuery!,
        supabase
          .from('income_templates')
          .select('id, nombre')
          .eq('account_id', accountId)
          .eq('activo', true)
          .order('nombre'),
        // Para AvisoReemplazo: ingresos de plantilla ya confirmados desde el
        // ciclo actual, que un «Reemplaza a» ya no puede reemplazar.
        supabase
          .from('income_entries')
          .select('template_id, periodo')
          .eq('account_id', accountId)
          .eq('estado', 'confirmado')
          .not('template_id', 'is', null)
          .gte('periodo', toISODate(getInicioPeriodoActual())),
      ])
    : [
        { data: [] as any[] },
        { data: [] as any[] },
        { data: [] as any[] },
        { data: [] as any[] },
        { data: [] as any[] },
        { data: [] as any[] },
      ];
  const metodos = ordenarPorNombre(metodosSinOrden);
  const categorias = ordenarPorNombre(categoriasSinOrden);

  // Orden: por fecha ascendente (lo que vence primero, arriba), después
  // por método de pago y por nombre. Los que no tienen fecha van al final.
  const gastosOrdenados = [...(gastos ?? [])].sort((a, b) => {
    const fa = a.fecha_vencimiento ?? '9999-12-31';
    const fb = b.fecha_vencimiento ?? '9999-12-31';
    if (fa !== fb) return fa.localeCompare(fb);
    const mA = (a as any).payment_methods?.nombre ?? '';
    const mB = (b as any).payment_methods?.nombre ?? '';
    const porMetodo = mA.localeCompare(mB, 'es');
    if (porMetodo !== 0) return porMetodo;
    return a.nombre.localeCompare(b.nombre, 'es');
  });

  const ingresosOrdenados = [...(ingresos ?? [])].sort((a, b) => {
    const fa = a.fecha_aplicacion ?? '9999-12-31';
    const fb = b.fecha_aplicacion ?? '9999-12-31';
    if (fa !== fb) return fa.localeCompare(fb);
    return a.nombre.localeCompare(b.nombre, 'es');
  });

  const hayFiltros = Boolean(searchParams.estado || searchParams.desde || searchParams.hasta);

  const vencidosExtra = gastosOrdenados.filter(
    (g) => g.estado !== 'pagado' && estaVencido(g.periodo, g.dia)
  );

  return (
    <div>
      <PageHeader
        titulo="Extras"
        descripcion="Gastos e ingresos puntuales, fuera de las plantillas mensuales."
      />

      <FiltrosPanel hayFiltrosActivos={hayFiltros}>
        <form method="GET" className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:items-end">
          <div className="col-span-2 sm:col-span-1">
            <label className="label" htmlFor="estado">
              Estado
            </label>
            <select id="estado" name="estado" defaultValue={estado} className="field">
              <option value="">Pendientes y rescatados</option>
              <option value="todos">Todos</option>
              <option value="pendiente">Solo pendientes</option>
              <option value="rescatado">Solo rescatados</option>
              <option value="pagado">Solo pagados</option>
              <option value="confirmado">Solo confirmados</option>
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
          <div className="col-span-2 flex gap-2 sm:col-span-1">
            <button className="btn-primary flex-1">Aplicar</button>
            {hayFiltros && (
              <a href="/extras" className="btn-secondary">
                Limpiar
              </a>
            )}
          </div>
        </form>
      </FiltrosPanel>

      {vencidosExtra.length > 0 && (
        <div className="mb-6">
          <Aviso tono="error">
            {vencidosExtra.length === 1
              ? 'Hay 1 gasto extra vencido sin pagar.'
              : `Hay ${vencidosExtra.length} gastos extra vencidos sin pagar.`}{' '}
            Están marcados en rojo más abajo.
          </Aviso>
        </div>
      )}

      {/* ---------------- Gastos extra ---------------- */}
      <Section titulo="Gastos extra">
        <NuevoPanel etiqueta="Nuevo gasto extra">
          <FormularioAlta action={addExpenseExtra} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="g-nombre">
                Nombre
              </label>
              <input
                id="g-nombre"
                name="nombre"
                placeholder="Ej: Reparación del auto"
                className="field"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="g-monto">
                Monto
              </label>
              <MontoInput name="monto" placeholder="0" />
            </div>
            <div>
              <label className="label" htmlFor="g-venc">
                Vencimiento
              </label>
              <FechaInput id="g-venc" name="fecha_vencimiento" tamano="base" required />
            </div>
            <div>
              <label className="label" htmlFor="g-metodo">
                Método de pago
              </label>
              <select id="g-metodo" name="payment_method_id" className="field">
                <option value="">Sin método</option>
                {metodos.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="g-cat">
                Categoría
              </label>
              <select id="g-cat" name="category_id" className="field">
                <option value="">Sin categoría</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <button className="btn-primary w-full sm:w-auto">Agregar gasto</button>
            </div>
          </FormularioAlta>
        </NuevoPanel>

        <ExtrasList
          tipo="gasto"
          metodos={metodos}
          items={gastosOrdenados.map((g) => ({
            id: g.id,
            nombre: g.nombre,
            monto: g.monto,
            estado: g.estado,
            fecha: g.fecha_vencimiento,
            metodoId: g.payment_method_id,
            metodoNombre: (g as any).payment_methods?.nombre ?? null,
            periodo: g.periodo,
            dia: g.dia,
          }))}
          cambiarEstado={cambiarEstadoGasto}
          updateExtra={updateExpenseExtra}
          deleteEntry={deleteExpenseExtra}
        />
      </Section>

      {/* ---------------- Ingresos extra ---------------- */}
      <Section titulo="Ingresos extra">
        <NuevoPanel etiqueta="Nuevo ingreso extra">
          <FormularioAlta action={addIncomeExtra} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="i-nombre">
                Nombre
              </label>
              <input
                id="i-nombre"
                name="nombre"
                placeholder="Ej: Aguinaldo"
                className="field"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="i-monto">
                Monto
              </label>
              <MontoInput name="monto" placeholder="0" />
            </div>
            <div>
              <label className="label" htmlFor="i-fecha">
                Fecha
              </label>
              <FechaInput id="i-fecha" name="fecha_aplicacion" tamano="base" required />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="i-reemplaza">
                Reemplaza a (opcional)
              </label>
              <select id="i-reemplaza" name="reemplaza_template_id" className="field">
                <option value="">No reemplaza a ningún ingreso mensual</option>
                {(plantillasIngreso ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-ink-400">
                Para un ingreso mensual que este mes llega antes (ej. el salario cobrado el 11/12
                pero que es para el ciclo que arranca el 27/12): poné como fecha el día en que se usa
                (27/12), no el del cobro. Ese ciclo no se genera el de la plantilla, y si lo confirmás
                ahora queda en el fondo, bloqueado hasta esa fecha.
              </p>
              <AvisoReemplazo
                confirmados={(ingresosPlantillaConfirmados ?? []).map(
                  (e) => `${e.template_id}|${e.periodo}`
                )}
                nombres={Object.fromEntries((plantillasIngreso ?? []).map((t) => [t.id, t.nombre]))}
              />
            </div>
            <div className="sm:col-span-2">
              <button className="btn-primary w-full sm:w-auto">Agregar ingreso</button>
            </div>
          </FormularioAlta>
        </NuevoPanel>

        <ExtrasList
          tipo="ingreso"
          items={ingresosOrdenados.map((i) => ({
            id: i.id,
            nombre: i.nombre,
            monto: i.monto,
            estado: i.estado,
            fecha: i.fecha_aplicacion,
            metodoId: null,
            metodoNombre: null,
            periodo: i.periodo,
            dia: i.dia,
          }))}
          cambiarEstado={cambiarEstadoIngreso}
          updateExtra={updateIncomeExtra}
          deleteEntry={deleteIncomeExtra}
        />
      </Section>
    </div>
  );
}
