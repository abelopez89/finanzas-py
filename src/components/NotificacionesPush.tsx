'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { guardarSuscripcion, borrarSuscripcion, enviarPushPrueba } from '@/lib/actions/push';

type Estado =
  | 'cargando'
  | 'ios-sin-instalar'
  | 'no-soportado'
  | 'denegado'
  | 'inactivo'
  | 'activo';

function esIOS() {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    // iPadOS se presenta como Mac
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function esStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function nombreDispositivo() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Navegador';
}

function claveABytes(base64: string) {
  const relleno = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + relleno).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/**
 * Activa/desactiva las notificaciones push en el dispositivo actual.
 *
 * "Activo" exige las dos puntas: que el navegador tenga la suscripción y
 * que esté guardada en la base (endpointsRegistrados). Si alguien la
 * borró desde la lista en otro dispositivo, acá aparece como inactiva y
 * "Activar" la vuelve a registrar.
 */
export default function NotificacionesPush({
  clavePublica,
  endpointsRegistrados,
}: {
  clavePublica: string;
  endpointsRegistrados: string[];
}) {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>('cargando');
  const [error, setError] = useState<string | null>(null);
  const [prueba, setPrueba] = useState<{ ok: boolean; mensaje: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // Sin useTransition: en React 18 no sigue las esperas de una función
  // async, y el botón quedaba habilitado mientras se suscribía. La
  // función se invoca en el mismo toque (lo que iOS exige para pedir
  // permiso) y el estado se libera al terminar.
  async function ejecutar(tarea: () => Promise<void>) {
    setOcupado(true);
    try {
      await tarea();
    } finally {
      setOcupado(false);
    }
  }
  const registradosClave = endpointsRegistrados.join('|');

  useEffect(() => {
    let cancelado = false;
    (async () => {
      if (esIOS() && !esStandalone()) return setEstado('ios-sin-instalar');
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        return setEstado('no-soportado');
      }
      if (Notification.permission === 'denied') return setEstado('denegado');
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        const sub = await reg.pushManager.getSubscription();
        if (cancelado) return;
        setEstado(sub && registradosClave.split('|').includes(sub.endpoint) ? 'activo' : 'inactivo');
      } catch (e) {
        if (!cancelado) {
          setError(e instanceof Error ? e.message : String(e));
          setEstado('no-soportado');
        }
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [registradosClave]);

  function activar() {
    setError(null);
    setPrueba(null);
    ejecutar(async () => {
      try {
        // En iOS el pedido de permiso tiene que salir directo del toque:
        // por eso va primero, antes de cualquier otra espera.
        const permiso = await Notification.requestPermission();
        if (permiso !== 'granted') {
          setEstado(permiso === 'denied' ? 'denegado' : 'inactivo');
          return;
        }
        const reg = await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: claveABytes(clavePublica),
          }));
        await guardarSuscripcion(sub.toJSON() as Parameters<typeof guardarSuscripcion>[0], nombreDispositivo());
        setEstado('activo');
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  function desactivar() {
    setError(null);
    setPrueba(null);
    ejecutar(async () => {
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await borrarSuscripcion(sub.endpoint);
          await sub.unsubscribe();
        }
        setEstado('inactivo');
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  function probar() {
    setPrueba(null);
    ejecutar(async () => setPrueba(await enviarPushPrueba()));
  }

  return (
    <div className="card p-4">
      {estado === 'cargando' && <p className="text-sm text-ink-400">Revisando este dispositivo…</p>}

      {estado === 'ios-sin-instalar' && (
        <div className="text-sm text-ink-600">
          <p className="mb-2 font-medium text-ink">Primero agregá la app a la pantalla de inicio</p>
          <p className="mb-2">
            En iPhone, Apple solo permite notificaciones a las apps web agregadas a la pantalla de
            inicio (iOS 16.4 o posterior):
          </p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>En Safari, tocá el botón Compartir (el cuadrado con la flecha).</li>
            <li>Elegí «Agregar a inicio» y confirmá.</li>
            <li>Abrí finanzas-py desde ese ícono, iniciá sesión y volvé a esta pantalla.</li>
          </ol>
        </div>
      )}

      {estado === 'no-soportado' && (
        <p className="text-sm text-ink-600">
          Este navegador no admite notificaciones push. En iPhone, abrí la app desde el ícono de la
          pantalla de inicio (iOS 16.4 o posterior).
        </p>
      )}

      {estado === 'denegado' && (
        <p className="text-sm text-ink-600">
          Las notificaciones están bloqueadas para esta app. En iPhone: Ajustes → Notificaciones →
          finanzas-py → Permitir notificaciones, y después volvé a esta pantalla.
        </p>
      )}

      {(estado === 'inactivo' || estado === 'activo') && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium text-ink">
              {estado === 'activo' ? 'Activadas en este dispositivo' : 'Desactivadas en este dispositivo'}
            </p>
            <p className="mt-0.5 text-sm text-ink-500">
              {estado === 'activo'
                ? 'Te va a llegar un aviso cada vez que el banco acredite un depósito.'
                : 'Activalas para recibir el aviso de cada depósito del banco.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {estado === 'activo' ? (
              <>
                <button className="btn-secondary" onClick={probar} disabled={ocupado}>
                  Enviar prueba
                </button>
                <button className="btn-ghost" onClick={desactivar} disabled={ocupado}>
                  Desactivar
                </button>
              </>
            ) : (
              <button className="btn-primary" onClick={activar} disabled={ocupado}>
                {ocupado ? 'Activando…' : 'Activar notificaciones'}
              </button>
            )}
          </div>
        </div>
      )}

      {prueba && (
        <p
          className={`mt-3 rounded-lg px-3.5 py-3 text-sm ring-1 ring-inset ${
            prueba.ok ? 'bg-pine-50 text-pine-700 ring-pine-100' : 'bg-brick-50 text-brick-700 ring-brick-100'
          }`}
        >
          {prueba.mensaje}
        </p>
      )}
      {error && (
        <p className="mt-3 rounded-lg bg-brick-50 px-3.5 py-3 text-sm text-brick-700 ring-1 ring-inset ring-brick-100">
          No se pudo completar: {error}
        </p>
      )}
    </div>
  );
}
