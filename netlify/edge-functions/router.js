// Router de Barberia James - Palma Codes
// Entrega siempre la pagina oficial de reservas (agendar.html).
// La URL que ven los clientes NO cambia (rewrite, no redirect).
// (Se quito el calendario alternativo: escribia reservas de forma paralela.)

export default async (request, context) => {
  const res = await context.rewrite('/agendar.html');
  res.headers.set('Cache-Control', 'no-store');
  return res;
};

export const config = { path: ['/', '/index.html'] };
