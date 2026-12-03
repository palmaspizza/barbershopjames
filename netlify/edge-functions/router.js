// Router de Barbería James — Palma Codes
// Entrega bot.html o calendario.html según config/asistente en Firebase.
// La URL que ven los clientes NO cambia (rewrite, no redirect).

const DB = "https://jeisonstyle-1530f-default-rtdb.firebaseio.com/config/asistente.json";

export default async (request, context) => {
  const url = new URL(request.url);
  const rutaAlberto = url.pathname.startsWith("/alberto/");
  const tokenAlberto = Netlify.env.get("JB_ALBERTO_QR_TOKEN") || "";
  const esRutaAlberto = rutaAlberto && Boolean(tokenAlberto) &&
    url.pathname === `/alberto/${tokenAlberto}`;

  if (rutaAlberto && !esRutaAlberto) {
    const response = new Response("Este acceso QR no está disponible.", {
      status: tokenAlberto ? 404 : 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  }

  let usarBot = true; // si Firebase falla, se mantiene el bot para no romper la página

  try {
    const r = await fetch(DB, { cache: "no-store" });
    const lic = await r.json();
    const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Santiago" });

    if (lic && (lic.activo === false || (lic.vencimiento && hoy > lic.vencimiento))) {
      usarBot = false;
    }
  } catch (e) {
    // sin cambios: queda el bot
  }

  const destino = usarBot && esRutaAlberto
    ? `/bot%20%2828%29.html?barbero=alberto&qr=${encodeURIComponent(tokenAlberto)}`
    : usarBot
      ? "/bot.html"
      : "/calendario.html";
  const res = await context.rewrite(destino);
  res.headers.set("Cache-Control", "no-store");
  if (rutaAlberto) {
    res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    res.headers.set("Referrer-Policy", "no-referrer");
  }
  return res;
};

export const config = {
  path: ["/", "/index.html", "/alberto/*"]
};
