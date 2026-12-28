/* Convierte todos los <select> en botones (el select sigue guardando el valor) */
(() => {
  const proto = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  const pay = t => { const s = t.toLowerCase(), p = d => `<svg class="ico stroke" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    if(s.includes('efectivo')) return p('<rect x="2.500" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.800"/>');
    if(s.includes('tarjeta') || s.includes('débito') || s.includes('crédito')) return p('<rect x="2.500" y="5" width="19" height="14" rx="2"/><path d="M2.500 9.500h19M6 15h4"/>');
    if(s.includes('transfer')) return p('<path d="M4 8.500h15l-4-4M20 15.500H5l4 4"/>');
    return ''; };
  function enhance(sel){
    if(sel.dataset.ui) return; sel.dataset.ui = '1'; sel.classList.add('sr'); sel.tabIndex = -1;
    const box = document.createElement('div'); box.className = 'choices'; box.setAttribute('role', 'group'); sel.after(box);
    const paint = () => {
      const cur = proto.get.call(sel), scroll = box.scrollTop;
      box.classList.toggle('many', sel.options.length > 6);
      box.replaceChildren(...[...sel.options].filter(o => !o.dataset.hide).map(o => {
        const b = document.createElement('button'), txt = o.dataset.short || o.textContent;
        b.type = 'button'; b.className = o.value === cur ? 'on' : ''; b.setAttribute('aria-pressed', o.value === cur);
        b.innerHTML = (o.dataset.icon ? iconSVG(o.dataset.icon) : sel.name === 'pay' ? pay(txt) : '') + '<span></span>';
        b.lastChild.textContent = txt;
        b.onclick = () => { sel.value = o.value; sel.dispatchEvent(new Event('change', {bubbles:true})); };
        return b;
      }));
      box.scrollTop = scroll;
    };
    Object.defineProperty(sel, 'value', {configurable:true, get:() => proto.get.call(sel), set:v => { proto.set.call(sel, v); paint(); }});
    new MutationObserver(paint).observe(sel, {childList:true});
    paint();
  }
  const all = () => document.querySelectorAll('select:not([data-ui])').forEach(enhance);
  new MutationObserver(all).observe(document.documentElement, {childList:true, subtree:true});
  all();
})();
