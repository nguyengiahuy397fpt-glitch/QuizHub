import { h } from './dom.js';
import { icon } from './icons.js';

const sections = [
  ['Học tập', [
    ['overview', 'Tổng quan'], ['subjects', 'Môn học'], ['bank', 'Ngân hàng Quiz'], ['active', 'Đang làm'],
  ]],
  ['Theo dõi', [
    ['history', 'Lịch sử'], ['analytics', 'Phân tích'], ['mistakes', 'Sổ tay câu sai'], ['review', 'Ôn tập'],
  ]],
];

function navLink(destination, label, current) {
  const attrs = { href: `#${destination}`, class: 'nav-link', title: label, 'aria-label': label };
  if (current === destination) attrs['aria-current'] = 'page';
  return h('a', attrs, icon(destination, 19), h('span', { class: 'nav-text' }, label));
}

function backupLabel(timestamp) {
  if (!timestamp) return 'Chưa có bản sao lưu';
  const date = new Date(timestamp);
  const label = Number.isFinite(date.getTime()) ? date.toLocaleDateString('vi-VN') : '';
  return label ? `Sao lưu ngày ${label}` : 'Chưa có bản sao lưu';
}

export function setThemeButton(button, theme) {
  const label = theme === 'dark' ? 'Bật giao diện sáng' : 'Bật giao diện tối';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.replaceChildren(icon(theme === 'dark' ? 'sun' : 'moon', 19));
}

export function shell({ route, theme, collapsed, semester, semesters = [], onSemester, onTheme, onCollapse, content, lastBackupAt, notice }) {
  const active = ({ run: 'active', result: 'history', quiz: 'bank', subject: 'subjects' })[route] ?? route;
  const aside = h('aside', { class: 'sidebar', id: 'primary-sidebar' },
    h('a', { href: '#overview', class: 'brand', 'aria-label': 'Quiz Hub, tổng quan' },
      h('span', { class: 'brand-mark' }, icon('brand', 24)),
      h('span', { class: 'brand-name' }, 'Quiz Hub')),
    h('nav', { class: 'sidebar-nav', 'aria-label': 'Điều hướng chính' },
      sections.map(([label, links]) => h('div', { class: 'nav-section' },
        h('div', { class: 'nav-section-title' }, label),
        links.map(([destination, name]) => navLink(destination, name, active))))),
    h('div', { class: 'sidebar-footer' },
      navLink('settings', 'Cài đặt', active),
      h('div', { class: 'sidebar-divider' }),
      h('div', { class: 'local-indicator', title: 'Dữ liệu lưu trên thiết bị này' },
        h('span', { class: 'status-dot' }), h('span', { class: 'nav-text' }, 'Lưu cục bộ')),
      h('button', { type: 'button', class: 'nav-link collapse-control', title: collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên', 'aria-label': collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên', onClick: () => onCollapse?.() },
        icon('collapse', 19), h('span', { class: 'nav-text' }, 'Thu gọn'))));

  const mobileButton = h('button', { type: 'button', class: 'icon-btn mobile-nav-toggle', 'aria-label': 'Mở điều hướng', 'aria-controls': 'primary-sidebar', 'aria-expanded': 'false' }, icon('menu'));
  const backdrop = h('button', { type: 'button', class: 'mobile-backdrop', tabindex: '-1', 'aria-label': 'Đóng điều hướng' });
  const themeButton = h('button', { type: 'button', class: 'icon-btn theme-button',
    onClick: () => onTheme?.(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') });
  setThemeButton(themeButton, theme);
  const root = h('div', { class: `app-shell${collapsed ? ' is-collapsed' : ''}` },
    h('a', { class: 'skip-link', href: '#main-content' }, 'Đến nội dung chính'), aside, backdrop,
    h('div', { class: 'app-column' },
      h('header', { class: 'topbar' },
        h('div', { class: 'topbar-start' }, mobileButton,
          h('label', { class: 'semester-control' }, h('span', { class: 'semester-icon' }, icon('review', 17)),
            h('span', { class: 'semester-label' }, 'Học kỳ'),
            h('select', { class: 'semester-select', 'aria-label': 'Học kỳ đang sử dụng', onChange: event => onSemester?.(event.currentTarget.value) },
              semesters.length ? semesters.map(item => h('option', { value: item.id, ...(item.id === semester?.id ? { selected: true } : {}) }, `${item.name || item.id}${item.academicYear ? ` · ${item.academicYear.replace('-', '–')}` : ''}`)) : h('option', { value: '' }, 'Chưa có học kỳ')))),
        h('div', { class: 'topbar-actions' },
          h('a', { class: 'backup-link', href: '#settings', title: 'Mở cài đặt sao lưu', 'aria-label': backupLabel(lastBackupAt) }, icon('storage', 17), h('span', {}, backupLabel(lastBackupAt))),
          h('div', { class: 'topbar-divider' }),
          themeButton)),
      h('main', { class: 'main-content', id: 'main-content', tabindex: '-1' }, notice, content)));

  const setMobileOpen = open => {
    root.classList.toggle('is-mobile-open', open);
    mobileButton.setAttribute('aria-expanded', String(open));
    mobileButton.setAttribute('aria-label', open ? 'Đóng điều hướng' : 'Mở điều hướng');
  };
  mobileButton.addEventListener('click', () => {
    const opening = !root.classList.contains('is-mobile-open');
    setMobileOpen(opening);
    if (opening) aside.querySelector('nav a').focus();
  });
  backdrop.addEventListener('click', () => {
    setMobileOpen(false);
    mobileButton.focus();
  });
  aside.addEventListener('click', event => {
    if (event.target.closest('a')) setMobileOpen(false);
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && root.classList.contains('is-mobile-open')) {
      setMobileOpen(false);
      mobileButton.focus();
    }
  });
  root.querySelector('.skip-link').addEventListener('click', event => {
    event.preventDefault();
    root.querySelector('main').focus();
  });
  return root;
}
