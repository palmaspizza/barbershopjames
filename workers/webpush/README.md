# Web Push: clientes y equipo

El Worker envía recordatorios a clientes alrededor de tres horas antes de la
reserva y avisos inmediatos al personal. La ejecución cada cinco minutos es
respaldo para los avisos inmediatos; Firebase se consulta por intervalos de
fecha o marcas de tiempo, no se descarga la base completa. Solo se consulta
la agenda del barbero correspondiente. Las marcas de entrega protegen contra
duplicados; para clientes se conserva la suscripción activada más recientemente
por reserva y para el personal la más reciente por barbero.

El Worker vuelve a verificar la reserva antes de enviar. Una cancelación no
recibe recordatorio; al reagendar se usa la nueva hora y se reinicia la marca.
Después de que el servicio Push acepta el recordatorio, Firebase queda marcado
como enviado. Si no consta enviado, se intenta avisar al barbero después de
intentar el Push del cliente. Los endpoints que respondan 404/410 se eliminan.
La zona horaria es `America/Santiago`.

El Worker limita los intentos Push por ejecución y está configurado con el
límite de CPU Free de 10 ms. Las consultas y la cantidad de intentos están
acotadas para quedar bajo el límite Free de 50 subsolicitudes. Debe confirmarse
el consumo real con `wrangler tail` tras desplegar; una prueba local no demuestra
que Cloudflare entregó una notificación a un dispositivo.

## Conexiones y plataformas

`firebase-connection-lifecycle.js` pausa Realtime Database si la web queda
oculta por 30 segundos y la reconecta al volver al frente. Espera escrituras y
la confirmación de reserva, y no elimina los listeners al reconectar. El envío
Push se ejecuta en el Worker y no depende de la conexión abierta de la página.

La APK que se encontró es un WebView normal: no recibe Web Push. Sus avisos
nativos existentes dependen del servicio Android y no se cambian aquí. Para
probar Web Push en Android usa Chrome o la TWA instalada. Para iPhone, James
debe añadir `/admin.html` a la pantalla de inicio y abrirla desde el icono;
Safari/Web Push requiere la web instalada y un manifiesto.

No se encontró el proyecto fuente de la TWA ni su keystore/versionCode. El
package visible en `assetlinks.json` es `jamesbarber.app.reservas`; no se debe
generar otra clave ni firmar un AAB con un package/versionCode supuesto.

## Preparación segura

No se han publicado reglas, desplegado el Worker ni cambiado recursos remotos.
Antes de publicar reglas, en Firebase Console → Realtime Database → Rules,
descarga y guarda una copia fechada de las reglas actualmente publicadas.
Compara esa copia con `firebaserules.json`; despliega solo después de recibir
confirmación. Las reglas locales indexan `fecha`, `createdAt`,
`rescheduledAt` y `cancelledAt` para las consultas del Worker, y niegan acceso
de clientes a suscripciones y marcas privadas.

1. En tu computador, desde la raíz del proyecto, genera el par VAPID:

   ```powershell
   node .\workers\webpush\scripts\generate-vapid-keys.mjs
   ```

   Guarda la clave pública para Pages y el Worker. Conserva la privada solo
   para el secreto Worker. Nunca pegues la clave privada o las credenciales en
   el chat, el código, ni en Git.

2. Revisa en Cloudflare Pages → Settings → Variables and Secrets las variables
   necesarias. Configura `VAPID_PUBLIC_KEY`, `FIREBASE_API_KEY`,
   `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` y
   `WEBPUSH_WORKER_URL` (esta última después del primer despliegue). Conserva
   `DEVICE_COOKIE_SECRET` y las credenciales Firebase que ya usa Pages; no las
   reemplaces por valores nuevos sin respaldo.

3. En PowerShell, desde la raíz, ejecuta las pruebas locales antes de publicar:

   ```powershell
   node --test .\booking-policy.test.js .\firebase-connection-lifecycle.test.js .\firebaserules.test.js .\functions\api\push-subscriptions.test.js
   Set-Location .\workers\webpush
   node --test
   ```

4. Después de confirmar los respaldos y estar listo para desplegar, desde
   `workers\webpush` configura secretos. Los comandos pedirán los valores en
   terminal:

   ```powershell
   npx.cmd wrangler login
   npx.cmd wrangler secret put VAPID_PUBLIC_KEY
   npx.cmd wrangler secret put VAPID_PRIVATE_KEY
   npx.cmd wrangler secret put FIREBASE_API_KEY
   npx.cmd wrangler secret put FIREBASE_CLIENT_EMAIL
   npx.cmd wrangler secret put FIREBASE_PRIVATE_KEY
   ```

   `FIREBASE_PRIVATE_KEY` es el campo `private_key` de la cuenta de servicio.
   No guardes ese JSON ni la clave privada en el repositorio. La URL de la
   Realtime Database y el asunto VAPID ya están en `wrangler.jsonc`.

5. Solo tras tu confirmación, despliega las reglas respaldadas y aprobadas y
   luego desde `workers\webpush` publica el Worker:

   ```powershell
   npx.cmd wrangler deploy
   ```

   Copia la URL HTTPS del Worker y configúrala como `WEBPUSH_WORKER_URL` en
   Pages. A continuación publica los archivos web y Functions con el flujo
   habitual de Pages. No ejecutes estos pasos sin confirmar primero el respaldo
   de reglas y la publicación.

## Activar y comprobar

1. James y Alberto inician sesión en `/admin.html` desde el dispositivo que
   recibirá avisos y pulsan **Activar avisos Push del equipo**. Cada cuenta se
   suscribe solo a su propia agenda. En iPhone, primero añadir `/admin.html` a
   inicio y abrir desde ese icono.
2. Para una prueba inmediata del personal, crea una reserva de prueba desde
   la web de clientes y confirma que llegó la notificación a la cuenta correcta.
   Prueba reagendar y cancelar; no deben avisarse reservas de la otra agenda.
3. Para el aviso de cliente, crea una reserva futura de prueba con un dispositivo
   propio, abre su enlace privado y pulsa **Activar recordatorio 3 horas antes**.
   Autoriza notificaciones. El Worker debe ejecutarse dentro de la ventana
   alrededor de las tres horas antes de la nueva hora.
4. Ejecuta `npx.cmd wrangler tail` desde `workers\webpush`. `sent: 1` indica que
   el proveedor Push aceptó el mensaje, no que el dispositivo lo mostró.
   Confirma además que apareció en el dispositivo. Para demostrar la ruta de
   reconexión, repite mientras la página está cerrada o Firebase en segundo
   plano; Web Push no depende de esa conexión.
5. Repite desde Chrome Android, TWA Android disponible, y web instalada en
   iPhone. No uses la APK WebView como prueba de Web Push.

Si una prueba falla, desactiva el Cron o revierte la versión del Worker en
Cloudflare y restaura la copia de reglas solo con autorización. No borres
suscripciones ni reservas como método de diagnóstico. El envío de WhatsApp se
marca al pulsar el botón de envío manual; esto registra la acción iniciada, no
confirma que el cliente recibió o leyó el mensaje.
