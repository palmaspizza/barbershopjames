/* Configuración compartida por index.html y dashboard.html */
window.AMARCE = {
  firebaseConfig: {
    apiKey: "AIzaSyDGKaUNwsZcbR-ZiX7EFaIe-GNJuMU4J1Y",
    authDomain: "comedorelnano.firebaseapp.com",
    databaseURL: "https://comedorelnano-default-rtdb.firebaseio.com",
    projectId: "comedorelnano",
    storageBucket: "comedorelnano.firebasestorage.app",
    messagingSenderId: "97043404893",
    appId: "1:97043404893:web:239bf2c53ae336519ed5b4",
    measurementId: "G-1MYL204D0P"
  },
  nuevas: ['objetivos','comparativa','recomendaciones'],
  ADMIN_UID: "87iV89QhA6Nwv0p3blzss5BQWFG2",
  EMAIL_RESERVAS: "joakyncampos2008@gmail.com", // recibe SIEMPRE cada reserva
  FB: "https://www.gstatic.com/firebasejs/10.12.2/",

  comunas: ["Alhué","Buin","Calera de Tango","Cerrillos","Cerro Navia","Colina","Conchalí","Curacaví","El Bosque","El Monte","Estación Central","Huechuraba","Independencia","Isla de Maipo","La Cisterna","La Florida","La Granja","La Pintana","La Reina","Lampa","Las Condes","Lo Barnechea","Lo Espejo","Lo Prado","Macul","Maipú","María Pinto","Melipilla","Ñuñoa","Padre Hurtado","Paine","Pedro Aguirre Cerda","Peñaflor","Peñalolén","Pirque","Providencia","Pudahuel","Puente Alto","Quilicura","Quinta Normal","Recoleta","Renca","San Bernardo","San Joaquín","San José de Maipo","San Miguel","San Pedro","San Ramón","Santiago","Talagante","Tiltil","Vitacura","Otra comuna (fuera de la RM)"],

  sonidos: {pajaro:"Pajarito (pío)",trino:"Ave cantora (trino)",picaflor:"Picaflor (zumbido)",rapaz:"Ave rapaz (chillido)",condor:"Cóndor (graznido)",gallo:"Gallo (quiquiriquí)",felino:"Felino (rugido)",zorro:"Zorro (ladrido)",roedor:"Roedor (chillidos)",siseo:"Serpiente (siseo)",insecto:"Insecto (aleteo)"},
  iconos: {book:"📖 Libro",brush:"🎨 Pincel",pup:"🎭 Títere",lotus:"🪷 Loto",ball:"⚽ Pelota",apple:"🍎 Manzana",heart:"❤️ Corazón",flag:"🚩 Bandera",hand:"🤝 Mano",smile:"😊 Sonrisa",shield:"🛡️ Escudo",users:"👫 Personas",star:"⭐ Estrella",bird:"🐦 Ave",paw:"🐾 Huella",clock:"⏰ Reloj"},
  colores: {sky:"Celeste",mint:"Menta",coral:"Coral",sun:"Amarillo",lav:"Lavanda"},

  defaults: {
    config: {
      inicializado: true,
      marca: "Amarce.cl",
      lema: "Psicopedagogía desde el amor",
      heroTitulo: "Funciones de convivencia escolar para niños de 5 a 7 años",
      heroTexto: "Un espacio para jugar, escuchar y crear, donde aprendemos a respetarnos y a cuidarnos entre todos. Cuentos, títeres, pintura, relajación y juego guiado para prevenir el bullying.",
      quienesTitulo: "Marcela Plaza Carrasco",
      quienesTexto1: "Psicopedagoga holística que acompaña procesos de aprendizaje y sanación desde una mirada integral y creativa. Desde 2014 camina junto a niños y niñas, guiando su desarrollo a través del juego, del asombro y del respeto por sus propios ritmos.",
      quienesTexto2: "Su enfoque une la psicopedagogía con el arte y el bienestar emocional, con herramientas como el canto de mantras, la sonoterapia, el baile, el dibujo, la lectura y la escritura terapéutica. Cree en el poder del arte, el sonido y el movimiento para despertar la creatividad y transformar la manera en que aprendemos.",
      fotoProfesional: "",
      queTitulo: "Una función para aprender jugando",
      queTexto: "Los niños viven una historia con animales y aves de la Región Metropolitana y la transforman en arte y sonido, para aprender a convivir con respeto.",
      benNinos: "Mejoran su bienestar emocional, reconocen emociones, aprenden a pedir ayuda, a poner límites con respeto y a incluir a otros.",
      benFamilias: "Reciben lenguaje común para conversar en casa sobre trato, conflictos y cuidado mutuo, y una breve guía con ideas para conversar.",
      benEscuelas: "Actividad alineada con la convivencia escolar, apta para cursos completos. Entregamos un certificado de participación a quien lo solicite.",
      precio: "Los valores se informan por correo o WhatsApp al confirmar tu reserva.",
      whatsapp: "", emailContacto: "joakyncampos2008@gmail.com", emailCC: "", instagram: "",
      direccion: "Farellones · También realizamos funciones en colegios",
      anuncioActivo: false, anuncioTexto: "",
      v2: true,
      cardGrupo: "Niños y niñas de 5 a 7 años.", cardDuracion: "Entre 60 y 90 minutos, con ritmo variado.", cardGrupos: "Hasta {max} niños por función de familias.", cardEnfoque: "Prevención del bullying con juego y expresión.",
      chip1: "60–90 min", chip2: "5 a 7 años", chip3: "Máx. {max} niños",
      objetivosTitulo: "Qué aprenden los niños", objetivosTexto: "Cada función trabaja una convivencia positiva y segura, con objetivos educativos claros que las familias y escuelas pueden reconocer.",
      terminos: `## 1. El servicio
Funciones educativas y lúdicas de 60 a 90 minutos para niños y niñas de 5 a 7 años sobre convivencia positiva, empatía, respeto y solidaridad. Es una actividad educativa y no reemplaza una terapia ni un tratamiento profesional.
## 2. Reservas
El formulario y el asistente registran una solicitud de reserva. La reserva queda confirmada solo cuando recibas una respuesta de confirmación por correo, teléfono o WhatsApp. Cada función de familias admite un máximo de niños según se indica al reservar.
## 3. Días y horarios
Familias: viernes, sábado y domingo (jornada diurna y tarde). Escuelas y jardines: martes y miércoles, jornada diurna. Los horarios exactos se informan al confirmar.
## 4. Valores y pagos
Los valores y medios de pago se informan al confirmar la reserva y antes de realizar cualquier pago.
## 5. Cambios y cancelaciones
Para reprogramar o cancelar sin costo, avisa con al menos 48 horas de anticipación. Si la función debe suspenderse por causas de fuerza mayor, se ofrecerá una nueva fecha.
## 6. Salud y seguridad
Informa con anticipación sobre alergias, restricciones alimentarias y necesidades especiales. Los niños deben ser entregados y retirados por un adulto responsable.
## 7. Imágenes
No se toman ni se publican fotografías o videos de los niños sin autorización escrita del adulto responsable.
## 8. Datos personales
Usamos tus datos solo para gestionar la reserva y comunicarnos contigo, conforme a la normativa chilena de protección de datos personales. No se venden ni se comparten con terceros. Puedes pedir su corrección o eliminación cuando quieras.`,
      maxFamilia: 12, maxEscuela: 35, anticipacion: 2,
      diasFamilia: "5,6,0", diasEscuela: "2,3",
      jornadasFamilia: "Jornada diurna, Tarde", jornadasEscuela: "Jornada diurna",
      secciones: {quienes:true,objetivos:true,que:true,actividades:true,valores:true,personajes:true,cuento:true,galeria:true,comparativa:true,faq:true,contacto:true}
    },
    actividades: {
      a1:{orden:1,icono:"book",color:"sky",titulo:"Introducción y cuento",minutos:"15–20 min",descripcion:"Un cuento con animales y aves de la RM abre el tema del respeto y la amabilidad.",visible:true},
      a2:{orden:2,icono:"brush",color:"coral",titulo:"Pintar el cuento",minutos:"20 min",descripcion:"Los niños dibujan y pintan con colores lo que sintieron y aprendieron.",visible:true},
      a3:{orden:3,icono:"pup",color:"lav",titulo:"Títeres de valores",minutos:"10 min",descripcion:"Los títeres muestran situaciones de trato amable y cómo resolverlas.",visible:true},
      a4:{orden:4,icono:"lotus",color:"mint",titulo:"Relajación y cuencos tibetanos",minutos:"10 min",descripcion:"Respiración y calma al ritmo de sonidos suaves que ayudan a escuchar las emociones.",visible:true},
      a5:{orden:5,icono:"ball",color:"sun",titulo:"Juego libre guiado",minutos:"15 min",descripcion:"Jugar juntos, compartir y turnarse.",visible:true},
      a6:{orden:6,icono:"apple",color:"coral",titulo:"Colación",minutos:"10 min",descripcion:"Compartir la comida refuerza la solidaridad.",visible:true},
      a7:{orden:7,icono:"flag",color:"sky",titulo:"Conclusión final",minutos:"5 min",descripcion:"Cada niño dice qué se lleva de la función.",visible:true}
    },
    valores: {
      v1:{orden:1,icono:"hand",color:"sky",titulo:"Respeto",descripcion:"Valorar derechos y diferencias.",visible:true},
      v2:{orden:2,icono:"heart",color:"coral",titulo:"Empatía",descripcion:"Comprender lo que el otro siente.",visible:true},
      v3:{orden:3,icono:"smile",color:"sun",titulo:"Amabilidad",descripcion:"Tratar a otros con afecto.",visible:true},
      v4:{orden:4,icono:"users",color:"mint",titulo:"Solidaridad",descripcion:"Apoyar a quienes nos necesitan.",visible:true},
      v5:{orden:5,icono:"shield",color:"lav",titulo:"Prevención del bullying",descripcion:"Construir relaciones basadas en la dignidad: reconocer, frenar y pedir ayuda.",visible:true}
    },
    personajes: (()=>{
      const P=[
       ["puma","Puma","Mamíferos","El gran felino de la precordillera. Camina en silencio entre cerros y quebradas, y se mueve con mucha agilidad.",1,"felino"],
       ["zorro","Zorro","Mamíferos","Alberto, el protagonista del cuento, es un zorro. En la precordillera viven el zorro culpeo y el zorro gris.",1,"zorro"],
       ["cururo","Cururo","Mamíferos","Un roedor que cava túneles bajo la tierra y vive en familia. Es muy trabajador.",1,"roedor"],
       ["degu","Degú","Mamíferos","Un roedor pequeño y curioso que vive en grupo y sale a buscar semillas durante el día.",1,"roedor"],
       ["vizcacha","Vizcacha","Mamíferos","De cola larga y peluda, vive entre las rocas y se asolea en grupo.",1,"roedor"],
       ["halcon","Halcón peregrino","Aves","Un ave de vista muy aguda que vuela a gran velocidad por el cielo del valle.",1,"rapaz"],
       ["condor","Cóndor","Aves","La gran ave de los Andes. Sus alas abiertas son enormes y planea durante horas.",0,"condor"],
       ["tenca","Tenca","Aves","Un ave cantora que imita los cantos de otras aves.",0,"trino"],
       ["mirlo","Mirlo","Aves","Un ave de plumaje oscuro con brillos azulados que canta desde los árboles.",0,"trino"],
       ["zorzal","Zorzal","Aves","Un ave de vientre anaranjado que busca lombrices en el suelo después de la lluvia.",0,"pajaro"],
       ["picaflor","Picaflor","Aves","La más pequeña de las aves. Mueve sus alas muy rápido para beber néctar de las flores.",0,"picaflor"],
       ["gallo","Gallo","Aves","Un ave de cresta roja que canta al amanecer para despertar a todos.",0,"gallo"],
       ["culebra","Culebra de cola corta","Reptiles","Una serpiente nativa que se mueve entre los matorrales y se alimenta de lagartijas y ratones.",0,"siseo"],
       ["mariposa","Mariposa colorada","Insectos","Una mariposa de alas naranjas que viaja de flor en flor.",0,"insecto"],
       ["libelula","Libélula","Insectos","Un insecto de alas transparentes que vuela cerca del agua.",0,"insecto"]];
      const o={};P.forEach((p,i)=>o[p[0]]={orden:i+1,nombre:p[1],grupo:p[2],descripcion:p[3],imagen:"img/personajes/"+p[0]+".jpg",enCuento:!!p[4],sonido:p[5],sonidoUrl:"",visible:true});
      return o;
    })(),
    objetivos: {
      o1:{orden:1,icono:"heart",color:"coral",titulo:"Reconocer y nombrar emociones",descripcion:"Los niños aprenden a identificar lo que sienten y lo que sienten los demás."},
      o2:{orden:2,icono:"smile",color:"sun",titulo:"Practicar la empatía y la amabilidad",descripcion:"Ponerse en el lugar del otro y tratar a todos con afecto."},
      o3:{orden:3,icono:"hand",color:"sky",titulo:"Pedir y dar ayuda",descripcion:"Saber a quién acudir y cómo apoyar a quien lo necesita."},
      o4:{orden:4,icono:"shield",color:"lav",titulo:"Poner límites con respeto",descripcion:"Decir «no» sin herir y reconocer cuándo algo no está bien."},
      o5:{orden:5,icono:"users",color:"mint",titulo:"Incluir a otros y prevenir el bullying",descripcion:"Construir relaciones basadas en la dignidad dentro del curso."}
    },
    comparativa: {
      c1:{orden:1,criterio:"Explica objetivos educativos",me:"y",gen:"m",red:"n",plat:"n"},
      c2:{orden:2,criterio:"Reserva con reglas propias (cupo, días)",me:"y",gen:"m",red:"n",plat:"m"},
      c3:{orden:3,criterio:"Formulario separado para escuelas",me:"y",gen:"n",red:"n",plat:"n"},
      c4:{orden:4,criterio:"Fichas de personajes y contenido infantil",me:"y",gen:"m",red:"m",plat:"n"},
      c5:{orden:5,criterio:"Respuestas inmediatas (asistente)",me:"y",gen:"n",red:"m",plat:"n"},
      c6:{orden:6,criterio:"Control total de marca y datos",me:"y",gen:"y",red:"n",plat:"n"}
    },
    recomendaciones: {
      r1:{orden:1,titulo:"Privacidad de menores",texto:"Se piden solo datos del adulto y edades de los niños; hay términos y casilla de consentimiento."},
      r2:{orden:2,titulo:"Reservas reales",texto:"Cada reserva se guarda al instante en el panel y llega por correo, para confirmar cupos sin sobreventas."},
      r3:{orden:3,titulo:"Prueba social",texto:"Sumar testimonios de apoderados y colegios con autorización y fotos sin rostros identificables."},
      r4:{orden:4,titulo:"Accesibilidad",texto:"Contraste, textos alternativos, navegación por teclado y movimiento reducido."}
    },
    faq: {
      f1:{orden:1,pregunta:"¿Mi hijo/a debe saber leer?",respuesta:"No. Todo se basa en cuentos orales, arte, juego y movimiento."},
      f2:{orden:2,pregunta:"¿Pueden asistir niños con necesidades especiales?",respuesta:"Sí. Cuéntanos al reservar (o escríbenos antes) y adaptamos la actividad a las necesidades de tu hijo/a."},
      f3:{orden:3,pregunta:"¿Hay que llevar algo?",respuesta:"La colación es parte de la función. Avísanos por alergias o restricciones alimentarias."},
      f4:{orden:4,pregunta:"¿Los apoderados se quedan?",respuesta:"En la modalidad de familias, un adulto puede acompañar durante la bienvenida y luego esperar en la zona de espera. En escuelas, el docente a cargo permanece con el curso."}
    },
    cuento: {
      titulo: "Alberto, el zorro de la precordillera",
      intro: "Este es el cuento con el que comienza la función.",
      texto: "Había una vez un zorro llamado Alberto. Este zorro vivía en la precordillera de la Región Metropolitana, en Santiago de Chile.\n\nSu flora era de bosques de boldos, litres, espinos y flores silvestres, dispersos entre cerros y quebradas de un imponente valle.\n\nSu fauna estaba compuesta por mamíferos como el puma y los zorros culpeo y gris. No podían faltar tres roedores muy conocidos: el cururo, el degú y la vizcacha. También había aves, en especial el aguilucho y el halcón peregrino, entre otras.\n\nAlberto estudiaba en una escuela muy grande. Un día, en el recreo, este zorrito vio a una compañera, una hermosa lagartija que parecía muy triste porque se había caído y se había hecho un raspón en la pierna.\n\nÉl se acercó y le preguntó: ¿Cómo te llamas?, ¿cómo te sientes?, ¿estás bien?\n\n—Me llamo Amanda —respondió con una voz muy tímida—. Ahora me siento mejor gracias a tu amabilidad. Muchas gracias. ¿Y cuál es tu nombre?\n\n—Soy Alberto —dijo con voz clara, fuerte y muy sonriente—. Sabes, yo antes era muy tímido y tenía miedo de que se rieran de mí, pero cambié. Un día mi abuelita me dijo: «Escucha lo que dice tu corazón. Adentro tienes una voz, esa es tu intuición. Ahí está la respuesta».\n\n—Le hice caso a mi abuelita, escuché mi corazón y una voz dentro de mí dijo: el miedo es una creación de tu mente, el poder está dentro de ti.\n\n—¡Wow! —dijo Amanda—. ¡Qué maravilloso!"
    }
  },

  /* Sonidos sintetizados (Web Audio) para cada animal. Si el dashboard define sonidoUrl, se usa ese audio. */
  sonar(p){
    if(p.sonidoUrl){try{new Audio(p.sonidoUrl).play();return}catch(e){}}
    const C=this._ac||(this._ac=new (window.AudioContext||window.webkitAudioContext)());C.resume();
    const T=C.currentTime;
    const tone=(type,f0,f1,t,d,v=.25,lp)=>{const o=C.createOscillator(),g=C.createGain();o.type=type;o.frequency.setValueAtTime(f0,T+t);o.frequency.exponentialRampToValueAtTime(f1,T+t+d);
      g.gain.setValueAtTime(0,T+t);g.gain.linearRampToValueAtTime(v,T+t+d*.15);g.gain.exponentialRampToValueAtTime(.001,T+t+d);let n=o;if(lp){const f=C.createBiquadFilter();f.type='lowpass';f.frequency.value=lp;o.connect(f);n=f}n.connect(g).connect(C.destination);o.start(T+t);o.stop(T+t+d+.05);return o};
    const am=(o,hz,depth,t,d)=>{const l=C.createOscillator(),g=C.createGain();l.frequency.value=hz;g.gain.value=depth;l.connect(g).connect(o.frequency);l.start(T+t);l.stop(T+t+d+.05)};
    const noise=(t,d,f,v=.3,type='bandpass')=>{const b=C.createBuffer(1,C.sampleRate*d,C.sampleRate),a=b.getChannelData(0);for(let i=0;i<a.length;i++)a[i]=Math.random()*2-1;
      const s=C.createBufferSource(),fl=C.createBiquadFilter(),g=C.createGain();s.buffer=b;fl.type=type;fl.frequency.value=f;g.gain.setValueAtTime(0,T+t);g.gain.linearRampToValueAtTime(v,T+t+d*.2);g.gain.linearRampToValueAtTime(0,T+t+d);s.connect(fl).connect(g).connect(C.destination);s.start(T+t)};
    switch(p.sonido){
      case 'pajaro':[0,.18,.36].forEach((t,i)=>tone('sine',3200+i*300,4400,t,.12));break;
      case 'trino':for(let i=0;i<9;i++)tone('sine',2400+Math.random()*1800,2600+Math.random()*2200,i*.11,.1,.2);break;
      case 'picaflor':{const o=tone('sine',5200,5200,0,.7,.15);am(o,38,900,0,.7);break}
      case 'rapaz':tone('sawtooth',2600,1500,0,.7,.15,3500);tone('sawtooth',2300,1300,.8,.6,.12,3500);break;
      case 'condor':{const o=tone('sawtooth',260,120,0,.9,.25,700);am(o,14,25,0,.9);noise(0,.9,500,.08);break}
      case 'gallo':[[500,800,0,.18],[600,900,.2,.18],[550,1000,.4,.2],[800,500,.65,.9]].forEach(a=>tone('sawtooth',a[0],a[1],a[2],a[3],.2,1800));break;
      case 'felino':{const o=tone('sawtooth',150,70,0,1.1,.4,550);am(o,24,18,0,1.1);noise(0,1.1,300,.12,'lowpass');break}
      case 'zorro':[0,.28].forEach(t=>{tone('square',900,450,t,.18,.15,1600)});tone('sine',1200,700,.6,.5,.1);break;
      case 'roedor':for(let i=0;i<4;i++)tone('sine',2600,3600,i*.14,.07,.2);break;
      case 'siseo':noise(0,1.1,6000,.35,'highpass');break;
      default:{const o=tone('sawtooth',180,200,0,.9,.1,900);am(o,45,40,0,.9);noise(0,.9,3000,.06)}
    }
  }
};
