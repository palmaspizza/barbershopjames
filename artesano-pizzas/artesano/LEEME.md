# El Artesano · Pedidos para retiro + Panel

    public/                      ← lo que se sube a Cloudflare Pages
    firebase-reglas-artesano.json← reglas de seguridad
    SECRETOS-no-publicar.txt     ← claves para Cloudflare (no subir a la web ni a GitHub)

Vista previa sin tocar datos reales: servir `public/` y abrir `index.html?demo` y `admin.html?demo`
(cualquier correo y contraseña). Los datos quedan solo en ese navegador.

## 1. Tus archivos
Copia `logo.jpg` (cuadrado) y `video.mp4` (menos de 25 MB, ideal menos de 10) dentro de `public/`.

## 2. Firebase (proyecto `verde-bandito`, el de Tinka)
1. Authentication > Método de acceso: activa **Anónimo** y **Correo/contraseña**.
2. Authentication > Usuarios: crea la cuenta del dueño y la cuenta `avisos@artesano.cl`
   (contraseña = BOT_PASSWORD de SECRETOS). Copia el UID de ambas.
3. Realtime Database > Datos: crea `artesano/admins/<UID del dueño>` = `true` y
   `artesano/admins/<UID de avisos>` = `true` (tipo boolean, no texto).
4. Realtime Database > Reglas: agrega SOLO el bloque `"artesano"` dentro de tu `"rules"` actual.
   No reemplaces todo: se rompería Tinka.

**Revisa antes de publicar:**
- Si tus reglas tienen `".read": true` o `".write": true` directamente bajo `"rules"`, las de Artesano
  no protegen nada (en Firebase el permiso de arriba manda). Muévelos dentro de `"tinka"`.
- Si alguna regla de Tinka usa solo `auth != null`, al activar el acceso anónimo cualquier visitante
  la cumpliría. Cámbiala por una lista de UID permitidos.

**Cuenta palmacodes** (`uRaC5mizzOe5OUmlzL37Jmfc3TE3`): ya está como administradora en las reglas, no hay que crear nada
en `admins`. Si usas esa misma cuenta en BOT_EMAIL y BOT_PASSWORD, tampoco necesitas crear `avisos`.

**¿No deja pedir?** Abre `https://TU-SITIO.pages.dev/diagnostico.html`, entra con la cuenta
administradora y revisa qué línea sale con ✕.

## 3. Cloudflare Pages
1. Workers & Pages > Create > Pages > Upload assets. Arrastra la carpeta `public`
   (el archivo `_worker.js` funciona con arrastrar y soltar).
2. Settings > Variables and Secrets: agrega las 5 de SECRETOS como *Secret*.
   Cambia VAPID_SUBJECT por `mailto:` tu correo.
3. Vuelve a subir la carpeta: las variables se aplican en el siguiente despliegue.

Alternativa: `npx wrangler pages deploy public --project-name artesano`

## 4. Primer ingreso
1. Abre `https://TU-SITIO.pages.dev/admin.html` y entra. La primera vez se carga la carta.
   Si ya habías entrado con la versión anterior, borra el nodo `artesano/public` en Firebase y vuelve
   a entrar, para cargar las fotos y los colores nuevos.
2. Toca la barra amarilla **"activar el sonido y las notificaciones"** y permite los avisos.
   Hay que tocarla cada vez que se vuelve a abrir el panel.
3. Instalar en el celular:
   - Android (Chrome): menú ⋮ > Agregar a la pantalla principal.
   - iPhone (Safari): Compartir > Agregar a inicio. Abrir desde ese ícono y recién ahí activar avisos.
4. Ajustes > Cloudinary: pon el *cloud name* y el *upload preset sin firma* de Tinka.
5. Carta / Ingredientes: revisa precios, ingredientes y fotos.

En el Android de la empresa: en Ajustes del teléfono, deja Chrome sin restricción de batería
y sus notificaciones con sonido.

## Cómo suena
| Situación | Qué pasa |
|---|---|
| Panel abierto | Alarma repetida hasta aceptar o rechazar |
| Panel en otra pestaña o segundo plano | Alarma (el sistema puede pausarla tras un rato) + notificación |
| Panel cerrado o celular bloqueado | Notificación con el sonido del teléfono |

## Prueba antes de abrir al público
1. Pide desde otro celular: debe sonar el panel.
2. Cierra el panel y pide otra vez: debe llegar la notificación.
3. Marca cada estado: el cliente lo ve y, en Android/PC, recibe el aviso si tocó "Avisarme".
4. Escribe por el chat en ambos sentidos.

Si no llegan notificaciones: revisa las 5 variables, que `avisos@artesano.cl` esté en `admins`,
y los registros en Cloudflare (Functions > Logs). Si la clave de Firebase tiene restricción por
sitio web en Google Cloud, el inicio de sesión de `avisos` desde Cloudflare será rechazado.
