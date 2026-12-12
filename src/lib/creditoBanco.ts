/**
 * Lectura del correo "Transferencia SPI" de Banco GNB (el que avisa que
 * entró un crédito a la cuenta). El banco no avisa por ningún otro medio
 * que se pueda captar —sus push solo llegan a su propia app—, así que un
 * Google Apps Script en el Gmail del titular manda el HTML del correo a
 * /api/avisos/credito-banco y acá se extraen los datos.
 *
 * Se parsea en el servidor y no en el script a propósito: si el banco
 * cambia el formato, se corrige acá con un deploy, sin tener que volver
 * a pegar el script en la cuenta de Google.
 */

export type CreditoBanco = {
  comprobante: string | null;
  importe: number | null;
  moneda: string | null;
  /** "20/11/26 11:22" tal como viene, hora de Paraguay */
  fechaHoraTexto: string | null;
  /** La misma fecha en ISO con el huso de Paraguay (UTC-3) */
  fechaHoraISO: string | null;
  enviadoPor: string | null;
  entidadPagadora: string | null;
  cuentaCredito: string | null;
  comentario: string | null;
};

const ENTIDADES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
  deg: '°',
  ordm: 'º',
  copy: '©',
};

/** HTML → texto plano en una sola línea, con las etiquetas como espacios. */
export function htmlATexto(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, nombre) => ENTIDADES[nombre] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Solo los correos de crédito recibido. El mismo remitente manda también
 * otros avisos (débitos, transferencias enviadas) que no tienen que
 * disparar una notificación de "entró plata".
 */
export function esCreditoRecibido(texto: string): boolean {
  return /registrado un cr[eé]dito/i.test(texto) || /transferencia interbancaria recibida/i.test(texto);
}

// Las etiquetas del correo, en el orden en que aparecen. El valor de cada
// una es lo que hay entre su etiqueta y la siguiente.
const ETIQUETAS = [
  'N° Comprobante',
  'Referencia',
  'Fecha y hora',
  'Enviado por',
  'Entidad Pagadora',
  'N° Cuenta Pagador',
  'Importe',
  'Cuenta crédito',
  'Denominación crédito',
  'Comentario',
] as const;

function escaparRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('°', '[°º]?');
}

function campo(texto: string, etiqueta: string): string | null {
  const otras = ETIQUETAS.filter((e) => e !== etiqueta).map(escaparRegex).join('|');
  const re = new RegExp(`${escaparRegex(etiqueta)}\\s*:\\s*(.*?)\\s*(?=(?:${otras})\\s*:|$)`, 'i');
  const valor = texto.match(re)?.[1]?.trim();
  return valor ? valor : null;
}

/**
 * "PYG 350000", "PYG 350.000", "PYG 1.250.000,00", "USD 1,250.50".
 * Toma como decimales solo un separador seguido de exactamente 1-2
 * dígitos al final; el resto son separadores de miles.
 */
export function parsearImporte(valor: string | null): { importe: number | null; moneda: string | null } {
  if (!valor) return { importe: null, moneda: null };
  const moneda = valor.match(/[A-Z]{3}/)?.[0] ?? null;
  const numero = valor.replace(/[^\d.,]/g, '');
  if (!numero) return { importe: null, moneda };

  const dec = numero.match(/[.,](\d{1,2})$/);
  const entero = (dec ? numero.slice(0, -dec[0].length) : numero).replace(/[.,]/g, '');
  const importe = Number(`${entero}${dec ? `.${dec[1]}` : ''}`);
  return { importe: Number.isFinite(importe) ? importe : null, moneda };
}

/** "20/11/26 11:22" → "2026-11-20T11:22:00-03:00" (Paraguay es UTC-3 todo el año). */
export function parsearFechaHora(valor: string | null): string | null {
  const m = valor?.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const [, d, mes, a, h, min] = m;
  const anio = a.length === 2 ? `20${a}` : a;
  const p = (s: string) => s.padStart(2, '0');
  return `${anio}-${p(mes)}-${p(d)}T${p(h)}:${min}:00-03:00`;
}

export function parsearCreditoBanco(html: string): CreditoBanco | null {
  const texto = htmlATexto(html);
  if (!esCreditoRecibido(texto)) return null;

  // Solo la parte de los datos: el pie del correo trae texto legal que
  // se pegaría al último campo (Comentario).
  const cuerpo = texto.split(/Seguinos en/i)[0];

  const fechaHoraTexto = campo(cuerpo, 'Fecha y hora');
  const { importe, moneda } = parsearImporte(campo(cuerpo, 'Importe'));

  return {
    comprobante: campo(cuerpo, 'N° Comprobante'),
    importe,
    moneda,
    fechaHoraTexto,
    fechaHoraISO: parsearFechaHora(fechaHoraTexto),
    enviadoPor: campo(cuerpo, 'Enviado por'),
    entidadPagadora: campo(cuerpo, 'Entidad Pagadora'),
    cuentaCredito: campo(cuerpo, 'Cuenta crédito'),
    comentario: campo(cuerpo, 'Comentario'),
  };
}

const fmtNumero = (n: number) => new Intl.NumberFormat('es-PY').format(Math.round(n));

/** Título y texto de la notificación push. */
export function mensajeCredito(c: CreditoBanco): { titulo: string; cuerpo: string } {
  const monto =
    c.importe == null
      ? 'monto sin leer'
      : c.moneda && c.moneda !== 'PYG'
        ? `${c.moneda} ${c.importe.toLocaleString('es-PY')}`
        : `₲ ${fmtNumero(c.importe)}`;

  const partes = [
    c.enviadoPor && c.entidadPagadora ? `De ${c.enviadoPor} (${c.entidadPagadora})` : c.enviadoPor,
    c.comentario,
    c.fechaHoraTexto,
    c.cuentaCredito ? `Cuenta …${c.cuentaCredito.slice(-4)}` : null,
  ].filter(Boolean);

  return { titulo: `Crédito recibido · ${monto}`, cuerpo: partes.join(' · ') };
}
