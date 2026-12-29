import { Aviso } from '@/components/ui/Layout';
import FormularioAlta from '@/components/ui/FormularioAlta';
import ListaConfigOrdenable from '@/components/ListaConfigOrdenable';

type Item = { id: string; nombre: string; activo: boolean };

/**
 * Lista simple de configuración (categorías): alta rápida
 * arriba, listado con activar/desactivar debajo.
 */
export default function ConfigListaSimple({
  items,
  error,
  sinCuenta,
  placeholder,
  vacio,
  onAdd,
  onToggle,
  onRename,
}: {
  items: Item[];
  error?: string | null;
  sinCuenta?: boolean;
  placeholder: string;
  vacio: string;
  onAdd: (formData: FormData) => void;
  onToggle: (formData: FormData) => void;
  onRename: (formData: FormData) => Promise<void>;
}) {
  return (
    <div>
      {error && (
        <div className="mb-4">
          <Aviso tono="error">
            No pudimos leer los datos: {error}. Revisá que el esquema <code>finanzas_py</code> esté
            expuesto en Supabase (Project Settings → API → Exposed schemas).
          </Aviso>
        </div>
      )}
      {sinCuenta && (
        <div className="mb-4">
          <Aviso tono="alerta">
            No encontramos una cuenta vinculada a esta sesión. Cerrá sesión y volvé a entrar.
          </Aviso>
        </div>
      )}

      <FormularioAlta action={onAdd} className="mb-5 flex flex-col gap-2 sm:flex-row">
        <input name="nombre" placeholder={placeholder} className="field flex-1" required />
        <button className="btn-primary sm:w-auto">Agregar</button>
      </FormularioAlta>

      <ListaConfigOrdenable items={items} vacio={vacio} onToggle={onToggle} onRename={onRename} />
    </div>
  );
}
