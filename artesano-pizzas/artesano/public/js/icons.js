/* Iconos SVG de ingredientes (24x24) */
self.ICONS = (() => {
  const L = 'stroke="#3A2A20" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"';
  const g = s => `<g ${L}>${s}</g>`;
  const wedge = (c, extra) => g(`<path d="M3 17 17 5c3 1 4 4 4 7v5Z" fill="${c}"/><path d="M3 17h18v2.5H3Z" fill="${c}"/>${extra}`);
  const leaf = c => g(`<path d="M4 20C3 10 10 4 20 4c1 10-5 17-16 16Z" fill="${c}"/><path d="M5 19 16 8M9 15H6.500M12 12H9M11.500 13v3" fill="none"/>`);
  const jar = c => g(`<path d="M7 8h10l1 3v9a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 6 20v-9Z" fill="${c}"/><path d="M7 4h10v4H7Z" fill="#B9B4A8"/><path d="M8.500 13.500h7v4h-7Z" fill="#FFF8E6"/>`);
  return {
    queso: ['Queso', wedge('#F5CE55', '<circle cx="14" cy="11" r="1.600" fill="#D9A62E"/><circle cx="17.500" cy="14.500" r="1" fill="#D9A62E"/><circle cx="10" cy="14.500" r="1" fill="#D9A62E"/>')],
    mozzarella: ['Mozzarella', g('<circle cx="9" cy="13" r="6.500" fill="#FFFBEF"/><circle cx="16.500" cy="15" r="5" fill="#FFF6DC"/><path d="M6 11c.5-1.500 1.500-2.500 3-2.800" fill="none" stroke="#C9BFA4"/>')],
    azul: ['Queso azul', wedge('#EEE9D6', '<circle cx="14" cy="11" r="1.400" fill="#4F7894"/><circle cx="17.500" cy="14.500" r="1.200" fill="#4F7894"/><circle cx="10" cy="14.500" r="1" fill="#4F7894"/>')],
    parmesano: ['Parmesano', g('<path d="M4 15 13 4l7 9-4 7Z" fill="#EFD38A"/><path d="M13 4l-1 12-8-1M12 16l4 4M12 16l8-3" fill="none"/>')],
    cabra: ['Queso de cabra', g('<path d="M5 8c0-2 3-3 7-3s7 1 7 3v8c0 2-3 3-7 3s-7-1-7-3Z" fill="#FBF8EE"/><ellipse cx="12" cy="8" rx="7" ry="3" fill="#FFF"/>')],
    hoja: ['Albahaca', leaf('#4F9A3F')], rucula: ['Rúcula', g('<path d="M11 22c0-4-6-3-5-6s-3-3-1-5 3 1 3-2 2-7 5-7 1 5 4 5 4 1 2 3-3 1-1 3 0 4-3 3-3 2-3 6Z" fill="#5C9438"/><path d="M11 21 13 7" fill="none"/>')],
    tomate: ['Tomate', g('<circle cx="12" cy="13.500" r="8.500" fill="#D83A2C"/><path d="M12 7 9 3.500l3 1.500 3-1.500-1 3 4 .5-5 2-5-2 4-.5Z" fill="#4F8A35"/>')],
    aceite: ['Aceite de ajo', g('<path d="M10 2.500h4V7l3 3.500V20a1.500 1.500 0 0 1-1.500 1.500h-7A1.500 1.500 0 0 1 7 20v-9.500L10 7Z" fill="#E6C445"/><path d="M9 13h6v4.500H9Z" fill="#FFF8E6"/>')],
    pepperoni: ['Pepperoni', g('<circle cx="12" cy="12" r="9" fill="#B73323"/><circle cx="9" cy="9" r="1.500" fill="#E58E6E" stroke="none"/><circle cx="15" cy="11" r="1.200" fill="#E58E6E" stroke="none"/><circle cx="10.500" cy="15.500" r="1.300" fill="#E58E6E" stroke="none"/><circle cx="15" cy="16" r=".9" fill="#7E1F15" stroke="none"/>')],
    jamon: ['Jamón', g('<path d="M4 9c2-5 12-6 16-1s0 12-7 12S2 15 4 9Z" fill="#EE9C98"/><path d="M7 10c2-3 8-3 10 0s-1 7-4.500 7-7-3.500-5.500-7Z" fill="#F6C0BB" stroke="none"/><path d="M9 12c2-1 3 1 6-1" fill="none" stroke="#FFF"/>')],
    serrano: ['Jamón serrano', g('<path d="M3 7c4-4 8 3 12 0s6 0 6 2-2 2-3 5-5 6-8 4-2-2-5-3-3-6-2-8Z" fill="#AE3E3A"/><path d="M5 9c4-2 6 4 10 1M7 13c3 0 4 2 8 0" fill="none" stroke="#F4D3C8" stroke-width="1.500"/>')],
    panceta: ['Panceta', g('<path d="M3 5c3-2 5 2 9 0s6-1 9 0v5c-3-1-5-2-9 0s-6-2-9 0Z" fill="#B8483A"/><path d="M3 13c3-2 5 2 9 0s6-1 9 0v5c-3-1-5-2-9 0s-6-2-9 0Z" fill="#B8483A"/><path d="M4 7.500c3-2 5 2 8 0s5-1 8 0M4 15.500c3-2 5 2 8 0s5-1 8 0" fill="none" stroke="#F6DCCB" stroke-width="1.400"/>')],
    mechada: ['Carne mechada', g('<path d="M3 14c0-4 4-8 9-8s9 3 9 7-4 6-9 6-9-1-9-5Z" fill="#7A4024"/><path d="M6 13c3-3 6-1 9-4M8 16c3-2 6 0 10-4M11 18c2-1 4 0 6-2" fill="none" stroke="#C98A5E"/>')],
    cerdo: ['Mechada de cerdo', g('<path d="M4 15c-2-4 3-9 9-9s9 4 8 8-5 6-9 5-6-1-8-4Z" fill="#B4713F"/><path d="M7 11c3 1 5-2 8-1M6 15c4 1 6-2 11-1M10 17c2 0 4-1 6-1" fill="none" stroke="#F0C493"/>')],
    pollo: ['Pollo', g('<path d="M9 15c-4-3-4-9 1-11s11 1 10 6-6 8-11 5Z" fill="#D9954B"/><path d="M9 15l-3 3" stroke="#3A2A20" stroke-width="3.500"/><path d="M9 15l-3 3" stroke="#FFF6E4" stroke-width="2"/><circle cx="4.500" cy="18" r="1.800" fill="#FFF6E4"/><circle cx="6" cy="19.800" r="1.800" fill="#FFF6E4"/>')],
    cebolla: ['Cebolla', g('<path d="M12 3c1 3 9 6 9 11s-4 7-9 7-9-2-9-7 8-8 9-11Z" fill="#C58435"/><path d="M12 6c-2 4-5 5-5 9s2 6 5 6M12 6c2 4 5 5 5 9s-2 6-5 6M12 6v15" fill="none" stroke="#F3D09A"/>')],
    pimenton: ['Pimentón', g('<path d="M12 8c3-2 8-1 8 4s-3 10-5 9-2-1-3-1-1 2-3 1-5-4-5-9 5-6 8-4Z" fill="#D9402B"/><path d="M12 8c0-3 1-5 3-5.500" fill="none" stroke="#4F8A35" stroke-width="2.200"/>')],
    aceituna: ['Aceitunas', g('<ellipse cx="9" cy="14" rx="6" ry="7" fill="#3B3A2E"/><ellipse cx="9" cy="10" rx="2" ry="1.600" fill="#B9402E"/><ellipse cx="17.500" cy="11" rx="4.500" ry="5.500" fill="#6E7A2C"/><ellipse cx="17.500" cy="8" rx="1.500" ry="1.200" fill="#B9402E"/>')],
    choclo: ['Choclo', g('<path d="M12 2c4 2 5 9 3 16H9C7 11 8 4 12 2Z" fill="#F4C51D"/><path d="M9 7h6M8.500 10.500h7M9 14h6M12 3v15" fill="none" stroke="#B98F0C"/><path d="M9 21c-5-2-6-7-5-11 2 4 6 4 8 12 2-8 6-8 8-12 1 4 0 9-5 11Z" fill="#6E9B3A"/>')],
    alcachofa: ['Alcachofa', g('<path d="M12 2c6 4 9 9 7 14s-4 5-7 5-5 0-7-5 1-10 7-14Z" fill="#8FA254"/><path d="M5 12c3 1 5 3 7 6 2-3 4-5 7-6M8 8c2 1 3 3 4 5 1-2 2-4 4-5" fill="none"/>')],
    alcaparra: ['Alcaparras', g('<circle cx="8" cy="9" r="4" fill="#66742B"/><circle cx="16" cy="11" r="4.500" fill="#75843A"/><circle cx="10" cy="17" r="4" fill="#5A6826"/>')],
    pesto: ['Pesto', jar('#4E7F2C')],
    champinon: ['Champiñón', g('<path d="M3 12c0-5 4-8 9-8s9 3 9 8c0 1-1 1.500-2 1.500H5C4 13.500 3 13 3 12Z" fill="#C9A079"/><path d="M9.500 13.500h5l1 6c0 1-1.500 1.500-3.500 1.500s-3.500-.5-3.500-1.500Z" fill="#F3E7D3"/>')],
    pina: ['Piña', g('<ellipse cx="12" cy="15" rx="6" ry="7" fill="#EDB92E"/><path d="M8 11l8 8M16 11l-8 8M7 15l5-6 5 6-5 6Z" fill="none" stroke="#A87711"/><path d="M12 8 8 3l3 2 1-3 1 3 3-2Z" fill="#4F8A35"/>')],
    huevo: ['Huevo', g('<path d="M5 6c3-3 7 0 10 0s7 4 5 8-4 7-9 6-9-3-8-7 0-5 2-7Z" fill="#FFF"/><circle cx="12" cy="12.500" r="4" fill="#F2A71B"/>')],
    aji: ['Ají', g('<path d="M16 6c4 2 2 9-3 12s-8 3-10 2c5-1 7-4 8-8s2-7 5-6Z" fill="#C92A1C"/><path d="M16 6c0-2 1-3 3-4" fill="none" stroke="#4F8A35" stroke-width="2"/>')],
    otro: ['Otro', g('<circle cx="12" cy="12" r="9" fill="#E9B567"/><circle cx="12" cy="12" r="6.500" fill="#C9462A"/><circle cx="10" cy="11" r="1.500" fill="#F8E3A0"/><circle cx="14.500" cy="13.500" r="1.800" fill="#F8E3A0"/>')]
  };
})();
(() => {
  const BY_ID = {mozzarella:'mozzarella', albahaca:'hoja', tomate:'tomate', 'aceite-ajo':'aceite', pepperoni:'pepperoni', jamon:'jamon', serrano:'serrano', rucula:'rucula', panceta:'panceta', 'queso-azul':'azul', chanco:'queso', parmesano:'parmesano', cabra:'cabra', mechada:'mechada', cerdo:'cerdo', pollo:'pollo', cebolla:'cebolla', pimenton:'pimenton', aceitunas:'aceituna', choclo:'choclo', alcachofa:'alcachofa', alcaparras:'alcaparra', pesto:'pesto'};
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  self.iconKey = (id, ing) => ing?.icono && ICONS[ing.icono] ? ing.icono : BY_ID[id] || Object.keys(ICONS).find(k => norm(ing?.nombre).includes(norm(ICONS[k][0]))) || 'otro';
  self.iconSVG = key => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${(ICONS[key] || ICONS.otro)[1]}</svg>`;
})();
