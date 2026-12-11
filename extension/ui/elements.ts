const paths = {
  asterisk: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9',
  close: 'M6 6l12 12M6 18 18 6',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  fold: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
};
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function icon(name: keyof typeof paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  for (const [k, v] of Object.entries({
    d: paths[name],
    stroke: 'currentColor',
    'stroke-width': 1.8,
    fill: 'none',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }))
    path.setAttribute(k, String(v));
  svg.append(path);
  return svg;
}
function btn(
  label: string,
  cls: string,
  fn: () => void,
  symbol?: keyof typeof paths | null,
  caption?: string,
) {
  const b = el('button', cls);
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  if (symbol) b.append(icon(symbol));
  if (caption) b.append(caption);
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', fn);
  return b;
}

export { el, icon, btn };
