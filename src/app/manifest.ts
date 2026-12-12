import type { MetadataRoute } from 'next';

// Sin manifest con display "standalone", iOS no ofrece notificaciones
// push a la app agregada a la pantalla de inicio (iOS 16.4+). El ícono es
// el mismo que genera apple-icon.tsx.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'finanzas-py',
    short_name: 'finanzas-py',
    description: 'Control del fondo mutuo familiar',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F4F6F8',
    theme_color: '#F4F6F8',
    lang: 'es',
    icons: [{ src: '/apple-icon', sizes: '180x180', type: 'image/png', purpose: 'any' }],
  };
}
