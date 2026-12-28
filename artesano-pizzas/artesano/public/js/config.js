/* CONFIGURACIÓN TÉCNICA. Todo lo demás (textos, precios, colores...) se cambia desde admin.html */
self.ART_CONFIG = {
  firebase: {                       // Proyecto de Tinka: verde-bandito
    apiKey: 'AIzaSyCtSuzBd0O_v_uD4fdkneJX9gJNOAeJkMc',
    authDomain: 'verde-bandito.firebaseapp.com',
    databaseURL: 'https://verde-bandito-default-rtdb.firebaseio.com',
    projectId: 'verde-bandito'
  },
  adminUids: ['uRaC5mizzOe5OUmlzL37Jmfc3TE3'],   // cuenta palmacodes (también está en las reglas de Firebase)
  root: 'artesano',                 // nodo propio: no toca los datos de "tinka"
  vapidPublic: 'BEuSIjvDEFSNQkKOBfH_3rzPbBYISbEQZuBoMijPXoCdtE_PfVQQ3Acyj81WK5Sd_NqtKI2Zyc2hBGesMLU7k44',
  pushUrl: '/api/notify',
  cloudinary: { cloud: '', preset: '' }   // datos de Cloudinary de Tinka (también se pueden poner en Ajustes)
};
