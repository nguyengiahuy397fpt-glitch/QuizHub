import { h } from './dom.js';

const NAMESPACE = 'http://www.w3.org/1998/Math/MathML';
const NODES = new Set(['math', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'mtext', 'mfrac', 'msup', 'msub', 'msubsup', 'msqrt', 'mroot', 'munder', 'mover', 'munderover', 'mtable', 'mtr', 'mtd', 'mspace', 'mpadded', 'mphantom', 'menclose', 'mmultiscripts', 'mprescripts', 'none', 'mstyle']);
const ATTRIBUTES = new Set(['display', 'mathvariant', 'stretchy', 'fence', 'separator', 'accent', 'accentunder', 'linethickness', 'lspace', 'rspace', 'minsize', 'maxsize', 'rowspacing', 'columnspacing', 'rowalign', 'columnalign', 'displaystyle', 'scriptlevel', 'width', 'height', 'depth', 'voffset', 'notation']);

function copyMath(node) {
  if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
  if (node.namespaceURI !== NAMESPACE || !NODES.has(node.localName)) return null;
  const element = document.createElementNS(NAMESPACE, node.localName);
  for (const attribute of node.attributes) {
    if (ATTRIBUTES.has(attribute.name) && /^[a-z0-9. +%()-]{1,80}$/i.test(attribute.value)) {
      element.setAttribute(attribute.name, attribute.value);
    }
  }
  for (const child of node.childNodes) {
    const copy = copyMath(child);
    if (copy) element.append(copy);
  }
  return element;
}

function renderFormula(source, display, fallback) {
  if (source.length > 1000 || !globalThis.katex) return document.createTextNode(fallback);
  try {
    const rendered = globalThis.katex.renderToString(source, {
      displayMode:display, output:'mathml', trust:false, throwOnError:true, strict:'error', maxExpand:200, maxSize:15,
    });
    const parsed = new DOMParser().parseFromString(rendered, 'application/xml');
    const math = parsed.getElementsByTagNameNS(NAMESPACE, 'math')[0];
    return math ? copyMath(math) : document.createTextNode(fallback);
  } catch {
    return document.createTextNode(fallback);
  }
}

export function quizText(text, tag = 'span', attributes = {}) {
  const result = h(tag, { class:'quiz-text', ...attributes });
  const source = String(text ?? '');
  const delimiters = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|(?<!\\)\$([^\n$]+?)(?<!\\)\$/g;
  let cursor = 0;
  for (const match of source.matchAll(delimiters)) {
    result.append(document.createTextNode(source.slice(cursor, match.index)));
    result.append(renderFormula(match[1] ?? match[2] ?? match[3] ?? match[4], Boolean(match[1] ?? match[2]), match[0]));
    cursor = match.index + match[0].length;
  }
  result.append(document.createTextNode(source.slice(cursor)));
  return result;
}
