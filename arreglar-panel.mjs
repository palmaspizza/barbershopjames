import { readFileSync, writeFileSync } from 'node:fs';

let html = readFileSync('admin.html', 'utf8');

html = html.replace(/staff-features\.js(\?v=[^"']*)?/g, 'staff-features.js?v=20261224');

if (!html.includes('admin.webmanifest')) {
  if (!/<\/head>/i.test(html)) throw new Error('No encontré </head> en admin.html. No cambié nada.');
  const etiquetas = [
    '<link rel="manifest" href="/admin.webmanifest">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="Panel James">',
    '<link rel="apple-touch-icon" href="/favicon-192.png">'
  ].join('\n');
  html = html.replace(/<\/head>/i, `${etiquetas}\n</head>`);
}

const manifest = {
  id: '/admin',
  name: 'Panel Barbería James',
  short_name: 'Panel James',
  start_url: '/admin',
  scope: '/',
  display: 'standalone',
  background_color: '#101114',
  theme_color: '#101114',
  icons: [{ src: '/favicon-192.png', sizes: '192x192', type: 'image/png' }]
};

writeFileSync('admin.html', html);
writeFileSync('admin.webmanifest', JSON.stringify(manifest, null, 2) + '\n');
console.log('Listo: admin.html actualizado y admin.webmanifest creado.');
