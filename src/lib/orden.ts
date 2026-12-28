// Orden alfabético para combos. Se ordena acá y no con .order('nombre') porque
// el resultado de Postgres depende de la collation de la base, que puede
// mandar minúsculas y acentos al final.
export function ordenarPorNombre<T extends { nombre: string }>(filas: T[] | null | undefined): T[] {
  return [...(filas ?? [])].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
