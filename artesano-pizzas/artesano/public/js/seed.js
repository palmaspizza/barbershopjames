/* Carta inicial (se carga en Firebase la primera vez que entra el administrador) */
self.ART_SEED = (() => {
  const ing = {}, I = (id, nombre, med, fam) => ing[id] = {nombre, precios:{med, fam}, disponible:true, orden:Object.keys(ing).length+1};
  I('mozzarella','Mozzarella',1500,2200); I('albahaca','Albahaca fresca',800,1200);
  I('tomate','Tomate fresco',1000,1500); I('aceite-ajo','Aceite de ajo',600,900);
  I('pepperoni','Pepperoni',1800,2500); I('jamon','Jamón',1500,2200);
  I('serrano','Jamón serrano',2200,3000); I('rucula','Rúcula',800,1200);
  I('panceta','Panceta ahumada',1800,2500); I('queso-azul','Queso azul',1500,2200);
  I('chanco','Queso chanco',1500,2200); I('parmesano','Parmesano',1500,2200);
  I('cabra','Queso de cabra',1800,2500); I('mechada','Carne mechada',2200,3000);
  I('cerdo','Mechada de cerdo',2200,3000); I('pollo','Pollo desmenuzado',1800,2500);
  I('cebolla','Cebolla caramelizada',1000,1500); I('pimenton','Pimentón',1000,1500);
  I('aceitunas','Aceitunas',1000,1500); I('choclo','Choclo',900,1300);
  I('alcachofa','Corazones de alcachofa',1500,2200); I('alcaparras','Alcaparras',900,1300);
  I('pesto','Pesto',1000,1500);

  const prods = {}, add = (id, o) => prods[id] = Object.assign({disponible:true, destacado:false, foto:'', desc:'', orden:Object.keys(prods).length+1}, o);
  const pz = (id, nombre, precio, extra, ids, dest) => add(id, {cat:'pizzas', nombre, desc:'Salsa de tomate italiana, mozzarella' + extra + '.', precios:{med:precio, fam:0}, ingredientes:['mozzarella', ...ids], destacado:!!dest, foto:`img/${id}.jpg`});
  pz('artesano','El Artesano',11500,', jamón serrano y rúcula',['serrano','rucula'],true);
  pz('margherita','Margherita',7990,' y fresca albahaca',['albahaca']);
  pz('pepperoni','Pepperoni',8990,' y pepperoni',['pepperoni'],true);
  pz('granja','La Granja',8990,', tomate fresco, albahaca y aceite de ajo',['tomate','albahaca','aceite-ajo']);
  pz('bambino','Bambino',9390,', tomate fresco y jamón',['tomate','jamon']);
  pz('chanchito','Chanchito Azul',10400,', panceta ahumada y queso azul',['panceta','queso-azul']);
  pz('gallinero','El Gallinero',10480,' y pollo desmenuzado',['pollo']);
  pz('establo','El Establo',10480,', carne mechada y cebolla caramelizada',['mechada','cebolla'],true);
  pz('campo','Del Campo',10480,', tomate, jamón, queso de cabra, albahaca y aceite de ajo',['tomate','jamon','cabra','albahaca','aceite-ajo']);
  pz('quesos','Cuatro Quesos',11000,', queso azul, chanco y parmesano',['queso-azul','chanco','parmesano']);
  pz('corral','El Corral',11000,', mechada de cerdo, panceta ahumada y pimentón',['cerdo','panceta','pimenton']);
  pz('valle','Vista al Valle',11000,', jamón, pepperoni, aceitunas y choclo',['jamon','pepperoni','aceitunas','choclo']);
  pz('huerto','El Huerto',11000,', corazones de alcachofa, alcaparras y pesto',['alcachofa','alcaparras','pesto']);
  const s = (id, cat, nombre, precio, desc, more) => add(id, Object.assign({cat, nombre, precio, desc, foto:cat === 'promos' ? '' : `img/${id}.jpg`}, more));
  s('promo1','promos','Promoción 1',17500,'Pizza Margherita + Pizza El Corral',{incluye:['margherita','corral'], destacado:true});
  s('promo2','promos','Promoción 2',16000,'Pizza La Granja + Pizza Pepperoni',{incluye:['granja','pepperoni']});
  s('promo3','promos','Promoción 3',19000,'2 pizzas Pepperoni + bebida de litro y medio',{incluye:['pepperoni','pepperoni'], opciones:''});
  s('promo4','promos','Promoción 4',24000,'Pizza El Establo + Pizza La Granja + Palitos de ajo + bebida de litro y medio',{incluye:['establo','granja']});
  s('palitos','acompanar','Palitos de ajo',4500,'8 palitos de masa bañados en mantequilla con ajo, especias y sal de mar.');
  s('empanada','acompanar','Empanada italiana (calzone)',3990,'',{opciones:'Luco, Caprese'});
  s('bebida15','bebidas','Bebida de litro y medio',3000,'Consulta variedades disponibles.');
  s('lata','bebidas','Lata de bebida',1500,'Consulta variedades disponibles.');
  s('agua','bebidas','Agua mineral',1500,'',{opciones:'Sin gas, Con gas'});
  s('mousse','postres','Mousse de chocolate blanco y pistacho',3990,'');
  s('tiramisu','postres','Tiramisú',3990,'');
  s('helado','postres','Helado Anhelados',3000,'Consulta variedades disponibles.');

  const list = a => Object.fromEntries(a.map((o,i) => [o.id || 'x'+(i+1), Object.assign({orden:i+1}, o, {id:null})]));
  const day = {abierto:true, desde:'13:00', hasta:'23:00'};
  return {
    config: {
      nombre:'El Artesano', bajada:'Pizza a la piedra',
      titulo:'Pizza a la piedra, hecha al momento', subtitulo:'Pide desde tu celular y retira en el local. Sin filas y sin llamadas.',
      lema:'Del corazón al paladar', anuncio:'',
      direccion:'Av. Alejandro Fleming 8979, Las Condes', mapa:'https://www.google.com/maps/search/?api=1&query=Artesano+Pizzas+Alejandro+Fleming+8979+Las+Condes',
      telefono:'+56 9 9019 6491', instagram:'https://www.instagram.com/elartesanopizzeria_/', valoracion:'4,9 en Google (73 opiniones)',
      estado:'auto', prep:25, ultimo:15,
      horarios:{dom:day, lun:day, mar:day, mie:day, jue:day, vie:day, sab:day},
      pagos:'Efectivo, Tarjeta, Transferencia',
      sizes:[{id:'med', nombre:'Mediana', detalle:''}, {id:'fam', nombre:'Familiar', detalle:''}],
      mitades:{activo:true, regla:'mayor'},
      arma:{activo:true, base:{med:7000, fam:0}, max:6, titulo:'Arma tu pizza', texto:'Parte con salsa de tomate y marca los ingredientes que quieras.'},
      preciosRevisados:false,
      colores:{tomate:'#8F2A1F', verde:'#17201B', flama:'#A8845A', fondo:'#FAFAF8'},
      celebracion:true,
      logo:'logo.jpg', video:'video.mp4', cloud:'', preset:''
    },
    categories: {
      promos:{nombre:'Promociones', tipo:'promo', orden:1}, pizzas:{nombre:'Pizzas', tipo:'pizza', orden:2},
      acompanar:{nombre:'Para acompañar', tipo:'simple', orden:3}, bebidas:{nombre:'Bebidas', tipo:'simple', orden:4}, postres:{nombre:'Postres', tipo:'simple', orden:5}
    },
    products: prods, ingredients: ing,
    slides: list([
      {titulo:'Dos pizzas para compartir', texto:'Margherita + El Corral por $17.500', boton:'Pedir promoción', producto:'promo1', foto:'', activo:true},
      {titulo:'La mesa completa', texto:'2 pizzas, palitos de ajo y bebida por $24.000', boton:'Lo quiero', producto:'promo4', foto:'', activo:true},
      {titulo:'La de la casa', texto:'Jamón serrano y rúcula sobre masa a la piedra', boton:'Probar El Artesano', producto:'artesano', foto:'', activo:true}
    ]),
    faqs: list([
      {q:'¿Hacen delivery?', a:'Por ahora es solo retiro en el local. Pide aquí y pasa a buscarlo.', claves:'delivery, despacho, domicilio, envio, reparto'},
      {q:'¿Puedo cambiar un ingrediente?', a:'Sí. Al elegir tu pizza puedes quitar y agregar ingredientes. Si cambias uno por otro, solo pagas la diferencia cuando el nuevo es más caro.', claves:'cambiar, quitar, sin, ingrediente, reemplazar'},
      {q:'¿Hacen pizzas por mitades?', a:'Sí. Elige una pizza y toca "Mitad y mitad". Se cobra el precio de la mitad más cara.', claves:'mitad, mitades, dos sabores'},
      {q:'¿Cómo pago?', a:'Pagas al retirar: efectivo, tarjeta o transferencia.', claves:'pago, pagar, tarjeta, efectivo, transferencia, debito'},
      {q:'¿Cuánto demora mi pedido?', a:'Cerca de 25 minutos. Puedes ver cada paso en la pantalla de seguimiento.', claves:'demora, cuanto, tiempo, listo, espera'},
      {q:'¿Tienen sucursales?', a:'No. Estamos solo en Av. Alejandro Fleming 8979, Las Condes.', claves:'sucursal, otro local'}
    ])
  };
})();
