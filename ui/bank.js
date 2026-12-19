import { h } from './dom.js';
import { icon } from './icons.js';

const statusOptions = [
  ['all', 'Quiz đang quản lý'], ['notStarted', 'Chưa bắt đầu'], ['inProgress', 'Đang làm'],
  ['completed', 'Đã hoàn thành'], ['review', 'Cần ôn lại'], ['archived', 'Đã lưu trữ'],
];
const difficultyLabels = {
  easy: 'Dễ', medium: 'Trung bình', hard: 'Khó', mixed: 'Hỗn hợp',
};
const pageSize = 25;
const compareLabels = new Intl.Collator('vi', { sensitivity: 'base' });
const formatNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

const indexBy = (items, field) => new Map(items.map(item => [item[field], item]));
const timestamp = value => typeof value === 'number' ? value : Date.parse(value ?? '') || 0;
const searchText = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd');

function filterSelect(label, values, selected, onChange) {
  const select = h('select', { class: 'control', onChange }, values.map(([id, name]) => h('option', { value: id }, name)));
  select.value = selected ?? '';
  return h('label', { class: 'field bank-filter' }, h('span', {}, label), select);
}

function badge(label, tone = 'neutral') {
  return h('span', { class: `badge badge-${tone}` }, label);
}

function iconButton(label, glyph, onClick) {
  return h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onClick }, icon(glyph, 16));
}

function sortedOptions(rows) {
  return rows.slice().sort((a, b) => compareLabels.compare(a.name, b.name)).map(item => [item.id, item.name]);
}

function quizTitle(quiz, details, action) {
  return h('div', { class: 'bank-title' }, h('span', { class: 'bank-icon' }, icon('bank', 17)),
    h('div', {}, h('button', { class: 'bank-quiz-link', type: 'button', onClick: () => action('quizDetail', quiz.id) }, quiz.title),
      h('div', { class: 'bank-metadata' }, details.join(' · '))));
}

function quizRow(record, action) {
  const { quiz, subject, chapter, session, latest, review } = record;
  const tags = [];
  if (latest) tags.push(badge('Đã hoàn thành', 'success'));
  if (session) tags.push(badge(latest ? 'Đang làm lại' : 'Đang làm', 'info'));
  if (!latest && !session) tags.push(badge('Chưa bắt đầu'));
  if (review) tags.push(badge('Cần ôn lại', 'warning'));
  if (quiz.archived) tags.push(badge('Đã lưu trữ'));
  const details = [quiz.latestVersion ? `Phiên bản ${quiz.latestVersion}` : '', difficultyLabels[quiz.difficulty],
    Number.isFinite(quiz.questionCount) ? `${formatNumber.format(quiz.questionCount)} câu` : ''].filter(Boolean);
  const play = session ? () => action('resume', session.id) : () => action('start', quiz.id);
  return h('tr', {},
    h('td', {}, quizTitle(quiz, details, action)),
    h('td', { class: 'bank-classification' }, h('span', {}, subject?.name ?? subject?.code ?? '—'), chapter?.name ? h('small', { class: 'muted' }, chapter.name) : null),
    h('td', {}, h('div', { class: 'pill-list' }, tags)),
    h('td', {}, h('div', { class: 'bank-row-actions' },
      !quiz.archived || session ? h('button', { type: 'button', class: 'btn btn-small btn-secondary', onClick: play }, session ? 'Tiếp tục' : latest ? 'Làm lại' : 'Làm bài') : null,
      iconButton(`Xuất JSON ${quiz.title}`, 'download', () => action('exportQuiz', quiz.id)),
      h('button', { type: 'button', class: 'btn btn-small btn-danger', 'aria-label': `Xóa quiz ${quiz.title}`,
        onClick: () => action('deleteQuiz', quiz.id) }, 'Xóa quiz'))));
}

function newestByQuiz(items, dateField) {
  const map = new Map();
  for (const item of items) {
    if (!item.quizId || item.kind === 'mistakes') continue;
    if (!map.has(item.quizId) || timestamp(item[dateField]) > timestamp(map.get(item.quizId)[dateField])) map.set(item.quizId, item);
  }
  return map;
}

function reviewIds(context) {
  const metrics = context.metrics ?? {};
  const known = metrics.reviewQuizIds ?? context.reviewQuizIds;
  if (known) return new Set(known);
  const now = Date.now();
  return new Set((context.recommendations ?? []).filter(item => item.quizId && (
    item.review === true || item.due === true || ['due', 'lowScore', 'review', 'low-score'].includes(item.type ?? item.kind) ||
    (timestamp(item.dueAt) > 0 && timestamp(item.dueAt) <= now)
  )).map(item => item.quizId));
}

function matchesStatus(record, status) {
  if (status === 'archived') return Boolean(record.quiz.archived);
  if (record.quiz.archived) return false;
  if (status === 'completed') return Boolean(record.latest);
  if (status === 'notStarted') return !record.latest && !record.session;
  if (status === 'inProgress') return Boolean(record.session);
  if (status === 'review') return Boolean(record.review);
  return true;
}

function bankEmpty(importAction, hasQuizzes, reset) {
  return h('div', { class: 'blank bank-blank' }, h('span', { class: 'blank-icon' }, icon(hasQuizzes ? 'search' : 'bank', 23)),
    h('h2', {}, hasQuizzes ? 'Không tìm thấy quiz phù hợp' : 'Chưa có quiz'),
    h('p', {}, hasQuizzes ? 'Đổi từ khóa hoặc bộ lọc để xem các quiz khác.' : 'Thêm quiz đầu tiên từ tệp JSON hoặc nội dung đã sao chép.'),
    h('button', { type: 'button', class: `btn btn-${hasQuizzes ? 'secondary' : 'primary'}`, onClick: hasQuizzes ? reset : importAction },
      hasQuizzes ? null : icon('upload', 16), hasQuizzes ? 'Đặt lại bộ lọc' : 'Nhập quiz'));
}

export function bankView(context) {
  const { data = {}, scope = data, filters = {}, action } = context;
  const subjects = scope.subjects ?? [];
  const chapters = scope.chapters ?? [];
  const subjectMap = indexBy(subjects, 'id');
  const chapterMap = indexBy(chapters, 'id');
  const withAttempts = newestByQuiz(data.attempts ?? scope.attempts ?? [], 'completedAt');
  const withSessions = newestByQuiz(data.sessions ?? scope.sessions ?? [], 'startedAt');
  const needsReview = reviewIds(context);
  const topicsByChapter = new Map();
  for (const topic of scope.topics ?? []) {
    if (!topicsByChapter.has(topic.chapterId)) topicsByChapter.set(topic.chapterId, []);
    topicsByChapter.get(topic.chapterId).push(topic.name);
  }
  const rows = (scope.quizzes ?? []).map(quiz => {
    const subject = subjectMap.get(quiz.subjectId);
    const chapter = chapterMap.get(quiz.chapterId);
    const topics = quiz.topics?.length ? quiz.topics : topicsByChapter.get(quiz.chapterId) ?? [];
    return {
      quiz, subject, chapter, topics,
      review: needsReview.has(quiz.id) || quiz.needsReview === true,
      session: withSessions.get(quiz.id),
      latest: withAttempts.get(quiz.id),
      search: searchText([quiz.title, quiz.id, subject?.name, subject?.code, chapter?.name, ...topics].join(' ')),
    };
  });

  const importedStatus = ({ active: 'inProgress', unstarted: 'notStarted' })[filters.status] ?? filters.status;
  const state = {
    query: filters.q ?? '', status: statusOptions.some(([item]) => item === importedStatus) ? importedStatus : 'all',
    subject: filters.subjectId ?? '', chapter: filters.chapterId ?? '', topic: '', sort: 'newest', page: 1,
  };
  const importAction = () => action('import');
  const summary = h('output', { class: 'muted small', 'aria-live': 'polite' });
  const listing = h('div', {});
  const search = h('input', { class: 'control', type: 'search', value: state.query, placeholder: 'Tìm theo tên quiz, mã môn, chủ đề…', 'aria-label': 'Tìm quiz' });
  const filtersBody = h('div', { class: 'bank-filters' });

  function reset() {
    Object.assign(state, { query: '', status: 'all', subject: '', chapter: '', topic: '', page: 1 });
    search.value = '';
    drawFilters();
    drawList();
    search.focus();
  }

  function drawOptions(key, label, values) {
    const onChange = event => {
      state[key] = event.currentTarget.value;
      if (key === 'subject') state.chapter = '';
      if (key === 'subject' || key === 'chapter') {
        state.topic = '';
        drawFilters();
        filtersBody.querySelector(`[data-filter='${key}'] select`)?.focus();
      }
      state.page = 1;
      drawList();
    };
    const labelNode = filterSelect(label, values, state[key], onChange);
    labelNode.dataset.filter = key;
    return labelNode;
  }

  function drawFilters() {
    const chapterOptions = chapters.filter(item => !state.subject || item.subjectId === state.subject);
    const topicNames = new Set(rows.filter(item => (!state.subject || item.quiz.subjectId === state.subject)
      && (!state.chapter || item.quiz.chapterId === state.chapter)).flatMap(item => item.topics));
    filtersBody.replaceChildren(
      drawOptions('status', 'Trạng thái', statusOptions),
      drawOptions('subject', 'Môn học', [['', 'Tất cả môn'], ...sortedOptions(subjects)]),
      drawOptions('chapter', 'Chương', [['', 'Tất cả chương'], ...sortedOptions(chapterOptions)]),
      drawOptions('topic', 'Chủ đề', [['', 'Tất cả chủ đề'], ...Array.from(topicNames).sort(compareLabels.compare).map(name => [name, name])]),
      drawOptions('sort', 'Sắp xếp', [['newest', 'Mới nhất'], ['oldest', 'Cũ nhất'], ['title', 'Tên quiz A–Z'], ['score', 'Điểm gần nhất']]),
    );
  }

  function drawList() {
    const query = searchText(state.query.trim());
    const found = rows.filter(item => (!query || item.search.includes(query)) && matchesStatus(item, state.status)
      && (!state.subject || item.quiz.subjectId === state.subject) && (!state.chapter || item.quiz.chapterId === state.chapter)
      && (!state.topic || item.topics.includes(state.topic)));
    found.sort((a, b) => {
      if (state.sort === 'title') return compareLabels.compare(a.quiz.title, b.quiz.title);
      if (state.sort === 'score') return (b.latest?.score ?? -1) - (a.latest?.score ?? -1);
      const difference = timestamp(b.quiz.createdAt) - timestamp(a.quiz.createdAt);
      return state.sort === 'oldest' ? -difference : difference;
    });
    summary.textContent = `${formatNumber.format(found.length)} quiz`;
    const pageCount = Math.max(1, Math.ceil(found.length / pageSize));
    state.page = Math.min(state.page, pageCount);
    if (!found.length) {
      listing.replaceChildren(bankEmpty(importAction, rows.length !== 0, reset));
      return;
    }
    const start = (state.page - 1) * pageSize;
    const records = found.slice(start, start + pageSize);
    const table = h('div', { class: 'table-wrap' }, h('table', { class: 'data-table quiz-table' },
      h('thead', {}, h('tr', {}, ['Quiz', 'Môn học và chương', 'Trạng thái', 'Thao tác'].map(title => h('th', { scope: 'col' }, title)))),
      h('tbody', {}, records.map(item => quizRow(item, action)))));
    if (pageCount === 1) {
      listing.replaceChildren(table);
      return;
    }
    const pageButton = (id, label, step) => h('button', {
      type: 'button', class: 'btn btn-small', ...(id ? { disabled: true } : {}), onClick: () => {
        state.page += step;
        drawList();
        listing.querySelector('.pagination button:not(:disabled)')?.focus();
      },
    }, label);
    listing.replaceChildren(table, h('div', { class: 'pagination' },
      h('span', { class: 'muted small numeric' }, `Trang ${state.page} / ${pageCount}`),
      h('div', { class: 'inline' }, pageButton(state.page <= 1, 'Trang trước', -1), pageButton(state.page >= pageCount, 'Trang sau', 1))));
  }

  search.addEventListener('input', () => {
    state.query = search.value;
    state.page = 1;
    drawList();
  });
  drawFilters();
  drawList();
  return h('div', { class: 'bank-view' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Ngân hàng Quiz'),
      h('p', {}, 'Tìm, phân loại và làm các quiz đã nhập trong học kỳ.')),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: importAction }, icon('upload', 16), 'Nhập quiz')),
    h('section', { class: 'panel bank-panel', 'aria-label': 'Danh sách quiz' },
      h('div', { class: 'bank-tools' }, h('div', { class: 'bank-search' }, icon('search', 18), search), filtersBody),
      h('div', { class: 'bank-result-count' }, summary), listing));
}
