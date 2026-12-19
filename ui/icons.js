const icons = {
  brand: ['M3 4.5h5.2a3.8 3.8 0 0 1 3.8 3.8v12a3.8 3.8 0 0 0-3.8-3.8H3zM21 4.5h-5.2A3.8 3.8 0 0 0 12 8.3v12a3.8 3.8 0 0 1 3.8-3.8H21z', 'm15 10.8 1.7 1.7 3-3.2'],
  overview: ['M3.5 3.5h6v6h-6zm11 0h6v6h-6zm-11 11h6v6h-6zm11 0h6v6h-6z'],
  subjects: ['M4 5.7A2.7 2.7 0 0 1 6.7 3H20v17H6.7A2.7 2.7 0 0 1 4 17.3z', 'M4.3 16.4H20M8.5 7H15M8.5 10H13'],
  bank: ['M4 8h16v12H4zM3 4h18v4H3zM10 12h4'],
  active: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M11 8.5v7l5-3.5z'],
  history: ['M3 12a9 9 0 1 1 2.3 6', 'M3 5v7h7M12 7v5l3 2'],
  analytics: ['M4 19.5h16.5M6.5 15.5v-4m5.5 4v-8m5.5 8v-11'],
  mistakes: ['M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM4 16.5h15M9 8l5 5m0-5-5 5'],
  review: ['M5 4.5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2Z', 'M8 3v4m8-4v4M3 10h18m-12 5 2 2 4-4'],
  settings: ['m9.5 3-.8 2.1-2 .9-2.1-.8-1.8 3.1 1.7 1.6v2.2l-1.7 1.6 1.8 3.1 2.1-.8 2 .9.8 2.1h3.6l.8-2.1 2-.9 2.1.8 1.8-3.1-1.7-1.6V9.9l1.7-1.6-1.8-3.1-2.1.8-2-.9-.8-2.1z', 'M11.3 13.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z'],
  plus: ['M5 12h14M12 5v14'],
  upload: ['M12 16V4m-4 4 4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4'],
  download: ['M12 4v12m-4-4 4 4 4-4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3'],
  arrow: ['M4 12h15m-6-6 6 6-6 6'],
  diagonal: ['M6 18 18 6M8 6h10v10'],
  chevron: ['m9 5 7 7-7 7'],
  down: ['m6 9 6 6 6-6'],
  collapse: ['M4 4h16v16H4zM9 4v16m7-11-3 3 3 3'],
  menu: ['M4 6h16M4 12h16M4 18h16'],
  close: ['m6 6 12 12M18 6 6 18'],
  sun: ['M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z', 'M12 2v2m0 16v2m10-10h-2M4 12H2m17.1-7.1-1.4 1.4M6.3 17.7l-1.4 1.4m14.2 0-1.4-1.4M6.3 6.3 4.9 4.9'],
  moon: ['M20.4 14.4A8.7 8.7 0 0 1 9.6 3.6 8.8 8.8 0 1 0 20.4 14.4Z'],
  storage: ['M4 8 6 4h12l2 4v11H4zM4 13h16m-12 3h.01m4 0h.01'],
  success: ['m5 12 4 4L19 6'],
  checkCircle: ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z', 'm7 12 3 3 7-7'],
  target: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z'],
  lineChart: ['M4 4v16h16M7 15l4-4 3 3 5-7'],
  time: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3 2'],
  search: ['M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm5-1.5 4 4'],
  filter: ['M4 7h16M7 12h10m-7 5h4'],
  flag: ['M5 21V4h14l-3.5 4L19 12H5'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v5m0-8h.01'],
  offline: ['M10 17a3.2 3.2 0 0 1 4 0M7 14a7 7 0 0 1 10 0M4 11a11.5 11.5 0 0 1 16 0m-8 9h.01'],
};

export function icon(name, size = 20, extraClass) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.65');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (extraClass) svg.setAttribute('class', extraClass);
  for (const definition of icons[name] ?? icons.info) {
    const path = document.createElementNS(namespace, 'path');
    path.setAttribute('d', definition);
    svg.append(path);
  }
  return svg;
}
