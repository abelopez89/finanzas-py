'use client';

import { useState } from 'react';
import { generarClaveScript } from '@/lib/actions/push';

function armarScript(urlApp: string, clave: string) {
  return `// finanzas-py · aviso de créditos de Banco GNB
// Revisa el Gmail cada minuto y, por cada correo nuevo del banco, avisa a
// la app, que manda la notificación push si es un crédito recibido.
// Instalación: pegar todo, guardar y ejecutar "instalar" una vez.

const URL_APP = '${urlApp}/api/avisos/credito-banco';
const CLAVE = '${clave}';
const REMITENTE = 'noreply@bancognb.com.py';

function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarCreditos').timeBased().everyMinutes(1).create();
  // Arranca desde ahora: no avisa los créditos viejos de la bandeja.
  PropertiesService.getScriptProperties().setProperty('desde', String(Date.now()));
}

function revisarCreditos() {
  const props = PropertiesService.getScriptProperties();
  const desde = Number(props.getProperty('desde') || Date.now());
  const despuesDe = Math.floor(desde / 1000) - 600;

  const mensajes = [];
  GmailApp.search('from:' + REMITENTE + ' after:' + despuesDe).forEach(function (hilo) {
    hilo.getMessages().forEach(function (m) {
      if (m.getDate().getTime() > desde) mensajes.push(m);
    });
  });
  mensajes.sort(function (a, b) { return a.getDate() - b.getDate(); });

  for (var i = 0; i < mensajes.length; i++) {
    const m = mensajes[i];
    const r = UrlFetchApp.fetch(URL_APP, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + CLAVE },
      payload: JSON.stringify({ id: m.getId(), html: m.getBody() }),
      muteHttpExceptions: true,
    });
    if (r.getResponseCode() !== 200) {
      // Se corta acá sin avanzar: el próximo minuto lo reintenta.
      console.error(r.getResponseCode() + ' ' + r.getContentText());
      return;
    }
    props.setProperty('desde', String(m.getDate().getTime()));
  }
}
`;
}

/**
 * Genera la clave y muestra el Apps Script listo para pegar, con la
 * clave y la dirección de la app ya cargadas. La clave se ve una sola
 * vez: si se pierde, se genera otra (y hay que volver a pegar el script).
 */
export default function ScriptGmailBanco({
  urlApp,
  tieneClave,
}: {
  urlApp: string;
  tieneClave: boolean;
}) {
  const [script, setScript] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generar() {
    if (
      tieneClave &&
      !confirm('Ya hay un script funcionando. Generar uno nuevo invalida la clave anterior: vas a tener que reemplazar el script en Google. ¿Seguir?')
    ) {
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      const { clave } = await generarClaveScript();
      setScript(armarScript(urlApp, clave));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  }

  async function copiar() {
    if (!script) return;
    try {
      await navigator.clipboard.writeText(script);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setError('No se pudo copiar: seleccioná el texto y copialo a mano.');
    }
  }

  return (
    <div>
      {!script && (
        <button className={tieneClave ? 'btn-secondary' : 'btn-primary'} onClick={generar} disabled={ocupado}>
          {ocupado ? 'Generando…' : tieneClave ? 'Generar un script nuevo' : 'Generar el script'}
        </button>
      )}

      {script && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-600">
              Copialo ahora: la clave que lleva adentro no se vuelve a mostrar.
            </p>
            <button className="btn-primary" onClick={copiar}>
              {copiado ? 'Copiado' : 'Copiar script'}
            </button>
          </div>
          <pre className="max-h-80 overflow-auto rounded-lg bg-surface p-3 font-mono text-[11px] leading-relaxed text-ink-600 ring-1 ring-inset ring-line">
            {script}
          </pre>
        </div>
      )}

      {error && (
        <p className="mt-3 rounded-lg bg-brick-50 px-3.5 py-3 text-sm text-brick-700 ring-1 ring-inset ring-brick-100">
          {error}
        </p>
      )}
    </div>
  );
}
