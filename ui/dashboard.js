import { h } from './dom.js';
import { icon } from './icons.js';

const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const number = value => Number.isFinite(value) ? numberFormat.format(value) : '—';
const percent = value => Number.isFinite(value) ? `${number(value)}%` : '—';

function duration(milliseconds) {
  if (!Number.isFinite(milliseconds)) return '—';
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return seconds === 0 ? '0 phút' : `${seconds} giây`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours ? `${number(hours)} giờ${minutes ? ` ${minutes} phút` : ''}` : `${minutes} phút`;
}

function dateLabel(value, options = { day: '2-digit', month: '2-digit' }) {
  const date = new Date(value);
  return value && Number.isFinite(date.valueOf()) ? date.toLocaleDateString('vi-VN', options) : '';
}

function href(route, params) {
  const query = new URLSearchParams(Object.entries(params ?? {}).filter(([, value]) => value));
  return `#${route}${query.size ? `?${query}` : ''}`;
}

function scopeQuery(context) {
  const { subjectId, chapterId, from, to, scoreMode } = context.filters ?? {};
  return { subjectId, chapterId, from, to, scoreMode: scoreMode !== 'latest' ? scoreMode : '' };
}

function textLink(route, label, params) {
  return h('a', { class: 'text-link', href: href(route, params) }, label, icon('arrow', 15));
}

function button(label, glyph, onClick, modifier = 'secondary') {
  return h('button', { class: `btn btn-${modifier}`, type: 'button', onClick }, icon(glyph, 16), label);
}

function panel(title, detail, content, action, modifier = '') {
  return h('section', { class: `panel ${modifier}` },
    h('div', { class: 'panel-heading' }, h('div', {}, h('h2', {}, title), detail ? h('p', {}, detail) : null), action), content);
}

function briefEmpty(glyph, label, detail, action) {
  return h('div', { class: 'brief-empty' }, h('span', { class: 'brief-empty-icon' }, icon(glyph, 19)),
    h('div', {}, h('strong', {}, label), detail ? h('p', {}, detail) : null), action);
}

function hero(context) {
  const semester = context.semester ?? context.scope.semesters?.[0];
  const title = semester?.name;
  const year = semester?.academicYear?.replace('-', '–');
  return h('section', { class: 'overview-hero' },
    h('div', { class: 'hero-copy' },
      title ? h('p', { class: 'hero-term' }, h('span', { class: 'hero-dot' }), [title, year].filter(Boolean).join(' · ')) : null,
      h('h1', {}, 'Tổng quan học tập'),
      h('p', { class: 'hero-description' }, 'Theo dõi tiến độ và ôn tập theo từng môn học.'),
      h('div', { class: 'hero-actions' }, button('Nhập quiz', 'upload', () => context.action('import'), 'hero'),
        h('a', { class: 'btn btn-hero-outline', href: '#subjects' }, 'Môn học', icon('arrow', 16)))),
    h('div', { class: 'hero-signal', 'aria-hidden': 'true' },
      h('span', { class: 'signal-orbit signal-orbit-outer' }), h('span', { class: 'signal-orbit signal-orbit-middle' }),
      h('span', { class: 'signal-orbit signal-orbit-inner' }), h('span', { class: 'signal-line signal-line-north' }),
      h('span', { class: 'signal-line signal-line-south' }), h('span', { class: 'signal-node signal-node-top' }),
      h('span', { class: 'signal-node signal-node-left' }), h('span', { class: 'signal-node signal-node-right' }),
      h('span', { class: 'signal-tile' }, icon('brand', 49))));
}

function kpi({ label, value, glyph, note, route, query, unit }) {
  return h('a', { class: 'kpi-card', href: href(route, query) },
    h('div', { class: 'kpi-top' }, h('span', { class: 'kpi-icon' }, icon(glyph, 19)), icon('diagonal', 15, 'kpi-arrow')),
    h('span', { class: 'kpi-label' }, label),
    h('span', { class: 'kpi-value numeric' }, value, unit ? h('span', { class: 'kpi-unit' }, unit) : null),
    h('span', { class: 'kpi-note' }, note));
}

function primaryMetrics(summary, context) {
  const quizCount = summary.quizzes ?? summary.totalQuizzes ?? 0;
  const completed = summary.completed ?? summary.completedQuizzes ?? 0;
  const modeNotes = { all: 'Tất cả lượt đã nộp', first: 'Lượt đầu tiên của mỗi quiz', best: 'Lượt cao nhất của mỗi quiz' };
  const scope = scopeQuery(context);
  const completionNote = `${scope.from || scope.to ? 'Toàn bộ lịch sử · ' : ''}${percent(summary.completionRate)} tổng số quiz`;
  return h('div', { class: 'dashboard-kpis' }, [
    { label: 'Quiz đã hoàn thành', value: number(completed), unit: ` / ${number(quizCount)}`, glyph: 'checkCircle', note: quizCount ? completionNote : 'Chưa có quiz trong bộ lọc', route: 'bank', query: { status: 'completed' } },
    { label: 'Điểm trung bình', value: number(summary.averageScore), unit: Number.isFinite(summary.averageScore) ? ' / 10' : '', glyph: 'lineChart', note: Number.isFinite(summary.averageScore) ? modeNotes[scope.scoreMode] ?? 'Lượt gần nhất của mỗi quiz' : 'Chưa có lượt làm đã nộp', route: 'history' },
    { label: 'Tỷ lệ trả lời đúng', value: percent(summary.accuracy), glyph: 'target', note: Number.isFinite(summary.accuracy) ? 'Trên tổng số câu được tính điểm' : 'Chưa có kết quả chấm điểm', route: 'analytics' },
    { label: 'Thời gian luyện tập', value: duration(summary.durationMs ?? 0), glyph: 'time', note: 'Thời gian làm bài thực tế', route: 'history' },
  ].map(item => kpi({ ...item, query: { ...scope, ...item.query } })));
}

function secondaryMetrics(summary, metrics, context) {
  const weak = summary.weakTopicCount ?? metrics.weakTopics?.length;
  const items = [
    ['Môn học', summary.subjects ?? summary.totalSubjects ?? 0, 'subjects'],
    ['Tổng số quiz', summary.quizzes ?? summary.totalQuizzes ?? 0, 'bank'],
    ['Chưa bắt đầu', summary.notStarted ?? summary.notStartedQuizzes ?? 0, 'bank', 'notStarted'],
    ['Đang làm', summary.inProgress ?? summary.activeQuizzes ?? 0, 'active'],
    ['Cần ôn lại', summary.review ?? summary.reviewQuizzes ?? 0, 'bank', 'review'],
    ['Điểm cao nhất', summary.bestScore ?? summary.highestScore, 'history'],
    ['Lượt làm bài', summary.attemptCount ?? summary.totalAttempts ?? 0, 'history'],
    ['Câu đã trả lời', summary.answered ?? summary.answeredCount ?? 0, 'analytics'],
    ['Chủ đề còn yếu', weak ?? 0, 'review'],
  ];
  return h('div', { class: 'secondary-metrics', 'aria-label': 'Các chỉ số học tập khác' },
    items.map(([label, value, route, status]) => h('a', { class: 'compact-kpi', href: href(route, route === 'subjects' ? undefined : { ...scopeQuery(context), status }) },
      h('strong', { class: 'numeric' }, number(value)), h('span', {}, label))));
}

const registeredChart = 'qh-data-chart';

if (!customElements.get(registeredChart)) {
  customElements.define(registeredChart, class extends HTMLElement {
    connectedCallback() {
      document.addEventListener('quiz-hub-theme-change', this.redraw);
      document.fonts.ready.then(this.redraw);
    }

    redraw = () => {
      cancelAnimationFrame(this.drawFrame);
      this.drawFrame = requestAnimationFrame(() => {
        if (!this.isConnected || !this.config || !globalThis.Chart) return;
        this.chart?.destroy();
        const theme = getComputedStyle(this);
        const token = name => theme.getPropertyValue('--' + name).trim();
        this.chart = new globalThis.Chart(this.querySelector('canvas'), this.config({
          accent: token('chart-accent'), accentFill: token('chart-accent-fill'),
          ink: token('ink'), muted: token('muted'), grid: token('chart-grid'), axis: token('chart-axis'),
          track: token('chart-track'), right: token('chart-right'), wrong: token('chart-wrong'),
          surface: token('surface'), tooltip: token('surface-raised'), font: { family: theme.fontFamily },
        }));
      });
    };

    disconnectedCallback() {
      document.removeEventListener('quiz-hub-theme-change', this.redraw);
      cancelAnimationFrame(this.drawFrame);
      this.chart?.destroy();
    }
  });
}

function tooltipTheme(colors) {
  return {
    backgroundColor: colors.tooltip,
    titleColor: colors.ink,
    bodyColor: colors.ink,
    footerColor: colors.muted,
    titleFont: colors.font,
    bodyFont: colors.font,
    footerFont: colors.font,
    borderColor: colors.axis,
    borderWidth: 1,
  };
}

function canvasChart(description, configure, extraClass = '') {
  const container = h(registeredChart, { class: `chart-frame ${extraClass}` },
    h('canvas', { role: 'img', 'aria-label': description }, description));
  container.config = configure;
  return container;
}

function emptyPlot(detail, scoreAxis = false) {
  return h('div', { class: `empty-plot${scoreAxis ? ' empty-plot-score' : ''}` },
    scoreAxis ? h('div', { class: 'empty-axis numeric', 'aria-hidden': 'true' }, [10, 7.5, 5, 2.5, 0].map(mark => h('span', {}, number(mark)))) : null,
    h('div', { class: 'empty-plot-grid', 'aria-hidden': 'true' }, Array.from({ length: 4 }, () => h('span'))),
    h('div', { class: 'empty-plot-label' }, h('span', { class: 'brief-empty-icon' }, icon('lineChart', 20)),
      h('strong', {}, 'Chưa có dữ liệu'), h('p', {}, detail)));
}

function chartTable(rows, xLabel, yLabel, format, open = false) {
  const details = h('details', { class: 'chart-values', open }, h('summary', {}, 'Xem dữ liệu biểu đồ'));
  const addTable = () => details.append(h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, xLabel), h('th', { scope: 'col' }, yLabel))),
      h('tbody', {}, rows.map(row => h('tr', {}, h('td', {}, row.label), h('td', { class: 'numeric' }, format(row.value))))))));
  if (open) addTable();
  else details.addEventListener('toggle', () => {
    if (details.open && details.children.length === 1) addTable();
  });
  return details;
}

function plot(rows, { label, xLabel, yLabel, type = 'bar', max, tick, format = number, horizontal = false, empty = 'Kết quả xuất hiện sau khi bạn nộp bài.', className }) {
  const available = rows.filter(row => Number.isFinite(row.value));
  if (!available.length) return emptyPlot(empty, max === 10);
  if (!globalThis.Chart) return chartTable(available, xLabel, yLabel, format, true);
  const visible = horizontal ? available.slice(0, 16) : available.slice(-90);
  const canvas = canvasChart(label, colors => {
    const metricAxis = {
      beginAtZero: true,
      max,
      grid: { color: colors.grid },
      border: { color: colors.axis },
      ticks: { color: colors.muted, font: colors.font, ...(max === 10 ? { stepSize: 2.5 } : {}), ...(tick ? { callback: tick } : {}) },
    };
    const labelAxis = { grid: { display: false }, border: { color: colors.axis }, ticks: { color: colors.muted, font: colors.font, maxRotation: 0 } };
    return {
      type,
      data: {
        labels: visible.map(row => row.label),
        datasets: [{
          label: yLabel, data: visible.map(row => row.value), borderColor: colors.accent,
          backgroundColor: type === 'line' ? colors.accentFill : colors.accent, borderWidth: type === 'line' ? 2 : 0,
          borderRadius: 4, maxBarThickness: 31, fill: type === 'line', tension: .28, pointRadius: visible.length > 35 ? 0 : 3, pointHoverRadius: 5,
        }],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x',
        scales: horizontal ? { x: metricAxis, y: labelAxis } : { x: labelAxis, y: metricAxis },
        plugins: { legend: { display: false }, tooltip: { ...tooltipTheme(colors), callbacks: { label: entry => format(entry.raw) } } },
      },
    };
  }, className);
  return h('div', {}, canvas, available.length > visible.length ? h('p', { class: 'muted small' }, `Biểu đồ hiển thị ${number(visible.length)} mục. Bảng bên dưới chứa toàn bộ số liệu.`) : null, chartTable(available, xLabel, yLabel, format));
}

function ringStrategy(completed, remaining, title, ratio, { colors, tag }) {
  const total = completed + remaining;
  const chart = total && globalThis.Chart ? canvasChart(title, palette => ({
    type: 'doughnut',
    data: { labels: tag, datasets: [{ data: [completed, remaining], backgroundColor: colors(palette),
      borderColor: palette.surface, borderWidth: 2, hoverOffset: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '79%', animation: false,
      plugins: { legend: { display: false }, tooltip: tooltipTheme(palette) } },
  }), 'ring-canvas') : h('div', { class: 'empty-ring', 'aria-hidden': 'true' });
  const label = h('div', { class: 'ring-center' }, h('strong', { class: 'numeric' }, total ? percent(ratio) : '—'), h('span', {}, title));
  return h('div', { class: 'ring-figure' }, h('div', { class: 'ring-body' }, chart, label),
    h('div', { class: 'ring-legend' }, tag.map((item, index) => h('div', {}, h('span', { class: `legend-dot legend-dot-${index}` }),
      h('span', {}, item), h('strong', { class: 'numeric' }, number(index ? remaining : completed))))));
}

function completionChart(summary, context) {
  const completed = summary.completed ?? summary.completedQuizzes ?? 0;
  const count = summary.quizzes ?? summary.totalQuizzes ?? 0;
  const ring = ringStrategy(completed, Math.max(0, count - completed), 'Hoàn thành', summary.completionRate,
    { colors: palette => [palette.accent, palette.track], tag: ['Đã hoàn thành', 'Chưa hoàn thành'] });
  const dateFiltered = Boolean(context.filters?.from || context.filters?.to);
  const caption = dateFiltered ? 'Vòng tròn dùng toàn bộ lịch sử của quiz đang quản lý.' : 'Tính theo quiz đang quản lý';
  const content = dateFiltered ? h('div', { class: 'stack' }, ring,
    h('p', { class: 'split small muted' }, h('span', {}, 'Quiz có lượt nộp trong khoảng ngày lọc'),
      h('strong', { class: 'numeric' }, number(summary.completedInPeriod)))) : ring;
  return panel('Hoàn thành quiz', caption, content, null, 'completion-panel');
}

function scoresChart(metrics, context) {
  const rows = (metrics.trend ?? []).map((entry, index) => ({
    label: entry.label ?? (dateLabel(entry.completedAt ?? entry.date ?? entry.at) || `Lượt ${index + 1}`),
    value: entry.score ?? entry.averageScore ?? entry.value,
  }));
  return panel('Xu hướng điểm số', 'Kết quả theo thời gian', plot(rows, {
    label: 'Biểu đồ xu hướng điểm trên thang 10', xLabel: 'Ngày', yLabel: 'Điểm / 10', type: 'line', max: 10,
    empty: 'Nộp một bài để xem điểm theo thời gian.', className: 'trend-frame',
  }), textLink('history', 'Lịch sử', scopeQuery(context)), 'trend-panel');
}

function subjectProgress(context) {
  const subjects = context.metrics.bySubject ?? [];
  const rows = subjects.length ? subjects : (context.scope.subjects ?? []).filter(item => !item.archived).map(item => ({ id: item.id, label: item.name, completed: 0, quizCount: 0 }));
  const view = rows.length ? h('div', { class: 'progress-rows' }, rows.slice(0, 10).map(item => {
    const id = item.id ?? item.subjectId;
    const label = item.label ?? item.name ?? id;
    const completed = item.completed ?? item.completedQuizzes ?? 0;
    const total = item.quizCount ?? item.quizzes ?? item.totalQuizzes ?? 0;
    return h('div', { class: 'progress-row' }, h('div', { class: 'progress-row-label' },
      h('a', { class: 'text-link', href: href('subjects', id ? { id } : undefined) }, label), h('span', { class: 'numeric muted' }, `${number(completed)} / ${number(total)}`)),
    h('progress', { max: total || 1, value: completed, 'aria-label': `Tiến độ ${label}` }, `${completed}/${total}`));
  })) : briefEmpty('subjects', 'Chưa có môn học', 'Thêm môn học hoặc nhập quiz để theo dõi tiến độ.');
  return panel('Tiến độ theo môn', null, view, textLink('subjects', 'Môn học'));
}

function listLink(title, detail, glyph, onClick, label) {
  return h('li', { class: 'dash-list-item' }, h('span', { class: 'dash-list-icon' }, icon(glyph, 17)),
    h('div', { class: 'dash-list-copy' }, h('strong', {}, title), detail ? h('span', {}, detail) : null),
    onClick ? h('button', { class: 'dash-list-action', type: 'button', 'aria-label': label, title: label, onClick }, icon('chevron', 17)) : null);
}

function activityPanels(context) {
  const quizzes = new Map((context.scope.quizzes ?? []).map(item => [item.id, item]));
  const sessions = (context.scope.sessions ?? []).slice().sort((a, b) => b.startedAt - a.startedAt).slice(0, 5);
  const recent = (context.scope.attempts ?? []).slice().sort((a, b) => b.completedAt - a.completedAt).slice(0, 5);
  const next = (context.recommendations ?? []).filter(item => item.quizId || item.sessionId).slice(0, 4);
  const weak = (context.metrics.weakTopics ?? []).slice(0, 5);
  const scope = scopeQuery(context);
  return h('div', { class: 'dashboard-columns dashboard-columns-even' },
    panel('Quiz đang làm', null, sessions.length ? h('ul', { class: 'dash-list' }, sessions.map(session => {
      const title = session.title ?? quizzes.get(session.quizId)?.title ?? 'Luyện câu sai';
      const detail = session.mode === 'exam' ? 'Thi thử' : 'Luyện tập';
      return listLink(title, detail, 'active', () => context.action('resume', session.id), `Tiếp tục ${title}`);
    })) : briefEmpty('active', 'Chưa có bài đang làm', 'Tiến độ sẽ xuất hiện khi bạn bắt đầu một bài.'), textLink('active', 'Xem tất cả', scope)),
    panel('Quiz cần ưu tiên', null, next.length ? h('ul', { class: 'dash-list' }, next.map(item => {
      const title = item.title ?? item.label ?? quizzes.get(item.quizId)?.title ?? 'Ôn tập';
      const reason = item.reason ?? (Array.isArray(item.reasons) ? item.reasons.join(' · ') : null);
      const onClick = item.sessionId ? () => context.action('resume', item.sessionId) : item.quizId ? () => context.action('quizDetail', item.quizId) : null;
      return listLink(title, reason, 'review', onClick, `Mở ${title}`);
    })) : briefEmpty('review', 'Chưa có đề xuất ôn tập', 'Đề xuất dựa trên quá trình làm bài của bạn.'), textLink('review', 'Kế hoạch ôn tập', scope)),
    panel('Hoạt động gần đây', null, recent.length ? h('ul', { class: 'dash-list' }, recent.map(attempt => {
      const title = attempt.title ?? quizzes.get(attempt.quizId)?.title ?? 'Luyện câu sai';
      const detail = [dateLabel(attempt.completedAt), Number.isFinite(attempt.score) ? `${number(attempt.score)} / 10` : null].filter(Boolean).join(' · ');
      return listLink(title, detail, 'history', () => context.action('result', attempt.id), `Xem kết quả ${title}`);
    })) : briefEmpty('history', 'Chưa có lượt làm đã nộp', 'Các bài đã nộp sẽ được ghi vào lịch sử.'), textLink('history', 'Lịch sử', scope)),
    panel('Chủ đề còn yếu', null, weak.length ? h('ul', { class: 'dash-list' }, weak.map(item => listLink(
      item.label ?? item.name ?? item.topic, Number.isFinite(item.accuracy) ? `Đúng ${percent(item.accuracy)}` : null, 'target', null, '')))
      : briefEmpty('target', 'Chưa đủ dữ liệu đánh giá', 'Đánh giá được cập nhật khi có đủ kết quả theo chủ đề.'), textLink('analytics', 'Phân tích', scope)));
}

function studyChart(metrics) {
  const bins = metrics.studyTime ?? {};
  const select = h('select', { class: 'control chart-select', 'aria-label': 'Nhóm thời gian học' },
    [['day', 'Theo ngày'], ['week', 'Theo tuần'], ['month', 'Theo tháng']].map(([value, label]) => h('option', { value }, label)));
  function renderPlot(group) {
    const source = Array.isArray(bins) ? bins : bins[group] ?? bins[`${group}s`] ?? [];
    return plot(source.map(item => ({ label: item.label ?? item.date ?? item.key, value: (item.durationMs ?? item.value ?? 0) / 60000 })), {
      label: 'Biểu đồ thời gian làm bài thực tế', xLabel: 'Mốc thời gian', yLabel: 'Phút', format: value => `${number(value)} phút`,
    });
  }
  const body = h('div', {}, renderPlot('day'));
  select.addEventListener('change', () => body.replaceChildren(renderPlot(select.value)));
  return panel('Thời gian học', 'Thời gian hoạt động trong các phiên làm bài', body, select);
}

function scoreRows(items) {
  return (items ?? []).map(item => ({ label: item.label ?? item.name ?? item.topic ?? item.id, value: item.averageScore ?? item.score ?? item.value }));
}

function chartSuite(metrics, summary) {
  const distribution = (metrics.distribution ?? []).map(item => ({ label: item.label ?? item.range, value: item.count ?? item.value }));
  const outcomes = metrics.outcomes ?? metrics.correctness ?? summary;
  const correct = outcomes.correct ?? outcomes.correctCount ?? 0;
  const wrong = outcomes.wrong ?? outcomes.incorrect ?? outcomes.wrongCount ?? 0;
  return h('div', { class: 'dashboard-columns dashboard-columns-even' },
    panel('Điểm trung bình theo môn', null, plot(scoreRows(metrics.bySubject), { label: 'Điểm trung bình theo môn', xLabel: 'Môn học', yLabel: 'Điểm / 10', max: 10, horizontal: true })),
    studyChart(metrics),
    panel('Tỷ lệ đúng và sai', 'Tính trên các câu đã trả lời', ringStrategy(correct, wrong, 'Trả lời đúng', correct + wrong ? 100 * correct / (correct + wrong) : null,
      { colors: palette => [palette.right, palette.wrong], tag: ['Đúng', 'Sai'] }), null, 'outcome-panel'),
    panel('Phân bố điểm', 'Số lượt làm theo khoảng điểm', plot(distribution, { label: 'Biểu đồ phân bố điểm', xLabel: 'Khoảng điểm', yLabel: 'Lượt làm' })),
    panel('Kết quả theo chương', null, plot(scoreRows(metrics.byChapter), { label: 'Điểm theo chương', xLabel: 'Chương', yLabel: 'Điểm / 10', max: 10, horizontal: true })),
    panel('Kết quả theo chủ đề', null, plot(scoreRows(metrics.byTopic), { label: 'Điểm theo chủ đề', xLabel: 'Chủ đề', yLabel: 'Điểm / 10', max: 10, horizontal: true })));
}

function evaluationTable(rows, label) {
  if (!rows?.length) return briefEmpty('analytics', 'Chưa có kết quả', 'Kết quả sẽ xuất hiện sau khi có dữ liệu chấm điểm.');
  return h('div', { class: 'table-wrap' }, h('table', { class: 'data-table evaluation-table' },
    h('thead', {}, h('tr', {}, [label, 'Điểm đánh giá / 10', 'Tỷ lệ đúng', 'Số câu làm căn cứ', 'Đánh giá'].map(text => h('th', { scope: 'col' }, text)))),
    h('tbody', {}, rows.map(item => h('tr', {},
      h('td', {}, item.label ?? item.name ?? item.topic ?? item.id),
      h('td', { class: 'numeric' }, number(item.mastery?.score)),
      h('td', { class: 'numeric' }, percent(item.accuracy)),
      h('td', { class: 'numeric' }, number(item.evidenceCount ?? item.evidence ?? item.mastery?.evidenceCount ?? 0)),
      h('td', {}, item.mastery?.label ?? 'Chưa đánh giá'))))));
}

export function dashboardView(context) {
  const { metrics = {}, filterBar } = context;
  const summary = metrics.summary ?? metrics;
  return h('div', { class: 'dashboard-view stack' }, hero(context),
    h('section', { class: 'stack dashboard-summary', 'aria-label': 'Chỉ số học tập' },
      h('div', { class: 'dashboard-controls' }, h('h2', {}, 'Chỉ số học tập'), filterBar),
      primaryMetrics(summary, context), secondaryMetrics(summary, metrics, context)),
    h('div', { class: 'dashboard-columns' }, scoresChart(metrics, context), completionChart(summary, context)),
    subjectProgress(context), activityPanels(context), chartSuite(metrics, summary));
}

export function analyticsView(context) {
  const { metrics = {}, filterBar } = context;
  const summary = metrics.summary ?? metrics;
  return h('div', { class: 'stack analytics-view' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Phân tích học tập'), h('p', {}, 'Xem kết quả theo môn học, chương và chủ đề.')),
      button('Xuất thống kê CSV', 'download', () => context.action('exportCsv'))),
    filterBar, primaryMetrics(summary, context),
    h('div', { class: 'dashboard-columns' }, scoresChart(metrics, context), completionChart(summary, context)),
    chartSuite(metrics, summary),
    panel('Mức độ bao phủ kiến thức', null, Number.isFinite(summary.coverage ?? metrics.coverage?.rate)
      ? h('strong', { class: 'numeric coverage-value' }, percent(summary.coverage ?? metrics.coverage?.rate))
      : briefEmpty('subjects', 'Chưa đủ dữ liệu', 'Cần khai báo đầy đủ chủ đề trong kế hoạch học để tính mức độ bao phủ.')),
    panel('Đánh giá học kỳ', 'Điểm đánh giá dùng kết quả gần nhất của từng câu để xếp mức.',
      evaluationTable([{ ...summary, label: context.semester?.name ?? 'Học kỳ hiện tại' }], 'Phạm vi')),
    panel('Đánh giá theo môn học', null, evaluationTable(metrics.bySubject, 'Môn học')),
    panel('Đánh giá theo chương', null, evaluationTable(metrics.byChapter, 'Chương')),
    panel('Đánh giá theo chủ đề', null, evaluationTable(metrics.byTopic, 'Chủ đề')),
    panel('Đánh giá theo quiz', null, evaluationTable(metrics.byQuiz, 'Quiz')));
}
