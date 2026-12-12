// Service worker de finanzas-py: solo notificaciones push. No cachea
// nada a propósito — la app depende de datos en vivo y un caché viejo
// mostraría saldos desactualizados.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let datos = {};
  try {
    datos = event.data ? event.data.json() : {};
  } catch {
    datos = { cuerpo: event.data ? event.data.text() : '' };
  }

  // iOS revoca el permiso si un push llega y no se muestra ninguna
  // notificación: por eso siempre se muestra algo, aunque venga vacío.
  event.waitUntil(
    self.registration.showNotification(datos.titulo || 'finanzas-py', {
      body: datos.cuerpo || '',
      tag: datos.tag,
      icon: '/apple-icon',
      badge: '/icon',
      data: { url: datos.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      for (const v of ventanas) {
        if ('focus' in v) {
          v.navigate(url);
          return v.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
