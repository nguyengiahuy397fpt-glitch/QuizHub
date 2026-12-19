const SVG = 'http://www.w3.org/2000/svg';
const svgTags = new Set(['svg', 'path', 'line', 'circle', 'ellipse', 'rect', 'polyline', 'polygon', 'g', 'defs', 'pattern', 'linearGradient', 'stop']);

export function h(tag, attributes = {}, ...children) {
  const element = svgTags.has(tag) ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [name, value] of Object.entries(attributes ?? {})) {
    if (value === null || value === undefined) continue;
    if (name === 'className' || name === 'class') {
      element.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : value);
    } else if (name === 'dataset') {
      Object.assign(element.dataset, value);
    } else if (name === 'style' && typeof value === 'object') {
      for (const [property, entry] of Object.entries(value)) {
        if (property.startsWith('--')) element.style.setProperty(property, entry);
        else element.style[property] = entry;
      }
    } else if (name.startsWith('on') && typeof value === 'function') {
      element.addEventListener(name.slice(2).toLowerCase(), value);
    } else if (!svgTags.has(tag) && ['checked', 'selected', 'disabled', 'required', 'multiple', 'hidden', 'readOnly', 'open', 'indeterminate'].includes(name)) {
      element[name] = Boolean(value);
    } else if (value !== false || name.startsWith('aria-') || name.startsWith('data-')) {
      element.setAttribute(name === 'htmlFor' ? 'for' : name, value === true && !name.startsWith('aria-') ? '' : String(value));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child instanceof Node) element.append(child);
    else if (child !== null && child !== undefined && child !== false) element.append(document.createTextNode(String(child)));
  }
  if (tag === 'select' && attributes.value !== undefined) element.value = attributes.value;
  return element;
}

export function button(label, onClick, variant = 'secondary', attributes = {}) {
  return h('button', { type:'button', class:'btn btn-' + variant, onClick, ...attributes }, label);
}

export function heading(title, detail, ...actions) {
  return h('div', { class:'page-head heading-row' },
    h('div', {}, h('h1', { tabindex:'-1' }, title), detail && h('p', { class:'muted' }, detail)),
    actions.length > 0 && h('div', { class:'form-actions' }, actions));
}

export function empty(title, detail, action) {
  return h('div', { class:'panel blank' }, h('h2', {}, title), detail && h('p', { class:'muted' }, detail), action);
}

export function field(label, node, note) {
  return h('label', { class:'field' }, h('span', {}, label), node, note && h('small', { class:'muted' }, note));
}

export function input(attributes) {
  return h('input', { class:'control', ...attributes });
}

export function select(options, attributes = {}) {
  return h('select', { class:'control', ...attributes },
    options.map(([value, label]) => h('option', { value }, label)));
}

const formatDate = new Intl.DateTimeFormat('vi-VN', { dateStyle:'short' });
const formatDateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle:'short', timeStyle:'short' });
const formatNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits:2 });

export function dateLabel(value, withTime = false) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(+date) ? (withTime ? formatDateTime : formatDate).format(date) : '—';
}

export function numberLabel(value) {
  return Number.isFinite(value) ? formatNumber.format(value) : '—';
}

export function preciseNumber(value) {
  return Number.isFinite(value) ? String(value).replace('.', ',') : '—';
}

export function durationLabel(ms) {
  if (!Number.isFinite(ms)) return '—';
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return (hours ? hours + ' giờ ' : '') + (minutes ? minutes + ' phút ' : '') + (seconds % 60) + ' giây';
}

export function badge(label, tone = '') {
  return h('span', { class:['badge', tone && 'badge-' + tone] }, label);
}

export function table(columns, rows) {
  return h('div', { class:'table-wrap' }, h('table', { class:'data-table' },
    h('thead', {}, h('tr', {}, columns.map(name => h('th', { scope:'col' }, name)))),
    h('tbody', {}, rows.map(row => h('tr', {}, row.map(cell => h('td', {}, cell)))))));
}

export function optionLabel(question, answer) {
  if (answer === null || answer === undefined || answer === '') return 'Bỏ qua';
  if (question.type === 'numeric') return preciseNumber(answer) + (question.unit ? ' ' + question.unit : '');
  const keys = Array.isArray(answer) ? answer : [answer];
  return keys.map(key => question.options.find(option => option.id === key)?.text ?? key).join(' / ');
}

export function download(name, body, type) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = h('a', { href:url, download:name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
