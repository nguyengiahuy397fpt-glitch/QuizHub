import { buildAnalytics } from './analytics/index.js';
import { DEFAULT_PREFERENCES, preferences } from './config.js';
import { restoreBackup } from './database/backup.js';
import { openDatabase, STORE_NAMES } from './database/storage.js';
import { readQuiz, saveSemester } from './logic/catalog.js';
import { deleteQuiz, getRun, reconcileSessions, startMistakes, startQuiz, updateSession } from './logic/session.js';
import { scopeData } from './scope.js';
import { bankView } from './ui/bank.js';
import { showImporter, showQuizDetail, showStart, showSubject, subjectsView } from './ui/catalog-views.js';
import { analyticsView, dashboardView } from './ui/dashboard.js';
import { button, download, empty, field, h, input, select } from './ui/dom.js';
import { exportStatistics, mistakesView, reviewView, settingsView } from './ui/personal.js';
import { icon } from './ui/icons.js';
import { setThemeButton, shell } from './ui/shell.js';
import { activeView, clockText, historyView, refreshRunProgress, resultView, runView } from './ui/study.js';

const storeSummary = STORE_NAMES.filter(name => name !== 'versions');
const routes = new Set(['overview','subjects','bank','active','history','analytics','mistakes','review','settings','run','result']);
const DAY_MS = 86_400_000;
const OWNER = crypto.randomUUID();
const app = document.getElementById('app');
const feedbackRegion = h('div', { class:'toast-stack', 'aria-live':'polite', 'aria-atomic':'false' });
document.body.append(feedbackRegion);
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('quiz-hub-updates') : null;

let db;
let data;
let dialog;
let activeRun = null;
let sessionQueue = Promise.resolve();
let snapshotRequest = 0;
let routeRequest = 0;
let clockBusy = false;
let lastInteraction = Date.now();
let lastHeartbeat = 0;
let theme = document.documentElement.dataset.theme;
let collapsed = localGet('quiz-hub-sidebar') === 'collapsed';
let dismissedBackup = false;

function localGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function localSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* Storage preferences are optional. */ }
}

function parseRoute() {
  const [name, params] = location.hash.slice(1).split('?');
  return {
    route:routes.has(name) ? name : 'overview',
    query:Object.fromEntries(new URLSearchParams(params)),
  };
}

function navigate(route, query = {}) {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value !== null && value !== undefined && value !== ''));
  const hash = '#' + route + (params.size ? '?' + params : '');
  if (location.hash !== hash) location.hash = hash;
  else void showRoute(false);
}

function notify(message, danger = false) {
  const item = h('div', { class:['toast', danger && 'toast-error'], role:danger ? 'alert' : 'status' },
    icon(danger ? 'warning' : 'checkCircle', 18), h('span', {}, message));
  item.append(button('Đóng', () => item.remove(), 'ghost', { 'aria-label':'Đóng thông báo' }));
  feedbackRegion.append(item);
  if (feedbackRegion.children.length > 4) feedbackRegion.firstElementChild.remove();
  setTimeout(() => item.remove(), danger ? 9000 : 5000);
}

function readableError(error) {
  if (error?.name === 'QuotaExceededError') return 'Trình duyệt đã hết dung lượng lưu trữ. Hãy xuất bản sao lưu và giải phóng dung lượng.';
  return error?.message ?? 'Không thể thực hiện thao tác.';
}

function showError(error) {
  const area = dialog?.open && dialog.querySelector('.dialog-error');
  if (area) area.textContent = readableError(error);
  else notify(readableError(error), true);
}

async function task(work) {
  const errorArea = dialog?.querySelector('.dialog-error');
  if (errorArea) errorArea.textContent = '';
  try { return await work(); }
  catch (error) {
    showError(error);
    return undefined;
  }
}

function closeDialog() {
  if (dialog?.open) dialog.close();
}

function openDialog(title, detail, body, { wide = false } = {}) {
  closeDialog();
  const previousFocus = document.activeElement;
  const create = h('dialog', { class:['dialog', wide && 'dialog-wide'], 'aria-labelledby':'dialog-title' },
    h('div', { class:'dialog-wrap' },
      h('header', { class:'dialog-heading' },
        h('div', {}, h('h2', { id:'dialog-title' }, title), detail && h('p', { class:'muted' }, detail)),
        button(icon('close', 20), closeDialog, 'ghost', { class:'icon-btn', 'aria-label':'Đóng hộp thoại' })),
      h('div', { class:'dialog-error form-error', role:'alert' }), body));
  const previousDialog = dialog;
  dialog = create;
  previousDialog?.remove();
  create.addEventListener('close', () => {
    create.remove();
    if (dialog === create) {
      dialog = null;
      if (previousFocus?.isConnected) previousFocus.focus();
      else document.querySelector('main')?.focus();
    }
  }, { once:true });
  create.addEventListener('click', event => {
    if (event.target !== create) return;
    const box = create.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeDialog();
  });
  document.body.append(create);
  create.showModal();
}

function semestersList() {
  return data.semesters.slice().sort((a,b) => b.academicYear.localeCompare(a.academicYear) || b.name.localeCompare(a.name, 'vi', { numeric:true }));
}

function selectedSemester(semesters = semestersList()) {
  const id = preferences(data).semesterId;
  return semesters.find(item => item.id === id) ?? semesters[0];
}

function filterBar(route, query, filters, subjects, chapters) {
  const onSubmit = event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (values.from && values.to && values.from > values.to) {
      notify('Ngày bắt đầu phải trước hoặc trùng ngày kết thúc.', true);
      return;
    }
    navigate(route, { ...query, ...values, page:'' });
  };
  const available = chapters.filter(chapter => !filters.subjectId || chapter.subjectId === filters.subjectId);
  const chapter = select([['', 'Tất cả chương'], ...available.map(item => [item.id, item.name])],
    { name:'chapterId', value:filters.chapterId });
  const subject = select([['', 'Tất cả môn'], ...subjects.map(item => [item.id, item.name])], {
    name:'subjectId', value:filters.subjectId,
    onChange:event => {
      const id = event.currentTarget.value;
      chapter.replaceChildren(h('option', { value:'' }, 'Tất cả chương'),
        ...chapters.filter(item => !id || item.subjectId === id).map(item => h('option', { value:item.id }, item.name)));
    },
  });
  return h('form', { class:'scope-filters', 'aria-label':'Bộ lọc học tập', onSubmit },
    field('Môn học', subject), field('Chương', chapter),
    route !== 'active' && field('Từ ngày', input({ type:'date', name:'from', value:filters.from })),
    route !== 'active' && field('Đến ngày', input({ type:'date', name:'to', value:filters.to })),
    (route === 'analytics' || route === 'overview') && field('Điểm trung bình', select([
      ['latest', 'Lượt gần nhất'], ['all', 'Mọi lượt'], ['first', 'Lượt đầu'], ['best', 'Lượt cao nhất'],
    ], { name:'scoreMode', value:filters.scoreMode })),
    h('div', { class:'scope-actions' },
      h('button', { type:'submit', class:'btn btn-secondary' }, 'Áp dụng'),
      (filters.subjectId || filters.chapterId || filters.from || filters.to || filters.scoreMode !== 'latest') &&
        button('Đặt lại', () => navigate(route), 'ghost')));
}

function buildContext({ route, query }) {
  const semesters = semestersList();
  const semester = selectedSemester(semesters);
  const preferencesValue = preferences(data);
  const termSubjects = data.subjects.filter(row => row.semesterId === semester?.id);
  const termSubjectIds = new Set(termSubjects.map(item => item.id));
  const termChapters = data.chapters.filter(row => termSubjectIds.has(row.subjectId));
  const subjectId = termSubjectIds.has(query.subjectId) ? query.subjectId : '';
  const chapterId = termChapters.some(row => row.id === query.chapterId && (!subjectId || row.subjectId === subjectId)) ? query.chapterId : '';
  const filters = {
    semesterId:semester?.id,
    subjectId, chapterId, from:query.from || '', to:query.to || '', status:query.status || '', q:query.q || '',
    scoreMode:['all','first','best'].includes(query.scoreMode) ? query.scoreMode : 'latest',
  };
  const statsScope = scopeData(data, filters);
  const scope = route === 'bank' ? scopeData(data, { semesterId:semester?.id }) : statsScope;
  const needsAnalysis = ['overview','analytics','bank','mistakes','review'].includes(route);
  const analysis = needsAnalysis ? buildAnalytics(route === 'bank' ? scope : statsScope, preferencesValue, filters) : {};
  const lastBackupAt = data.backups.filter(item => item.scope === 'all').map(item => item.createdAt).sort().at(-1);
  const lastExport = data.backups.map(item => item.createdAt).sort().at(-1);
  return {
    db, storeNames:STORE_NAMES, data, scope, semester, semesters, route, query, filters, theme, lastBackupAt, lastExport,
    preferences:preferencesValue,
    metrics:analysis.metrics ?? {}, mistakes:analysis.mistakes ?? [], recommendations:analysis.recommendations ?? [],
    filterBar:filterBar(route, query, filters, termSubjects, termChapters),
    action:(name,...args) => action(name,...args),
    navigate, openDialog, closeDialog, notify, task, changed, sessionAction, requestSubmit, setSemester, setTheme, savePreferences,
    startQuiz:runQuiz,
    erase:async () => {
      await db.transact(STORE_NAMES, 'readwrite', async tx => {
        await Promise.all(STORE_NAMES.map(name => tx.clear(name)));
        const { semesterId, ...defaults } = DEFAULT_PREFERENCES;
        await tx.put('settings', defaults);
      });
      await changed();
    },
    restore:async (backup, mode) => {
      await restoreBackup(db, backup, mode);
      await reconcileSessions(db);
      await changed();
    },
  };
}

function backupNotice(ctx) {
  if (ctx.route !== 'overview' || dismissedBackup || (!ctx.data.quizzes.length && !ctx.data.attempts.length)) return null;
  const elapsed = ctx.lastBackupAt ? Date.now() - Date.parse(ctx.lastBackupAt) : Infinity;
  if (elapsed < ctx.preferences.backupDays * DAY_MS) return null;
  return h('div', { class:'backup-notice' },
    icon('storage', 18),
    h('span', {}, ctx.lastBackupAt ? 'Đã đến lúc xuất bản sao lưu toàn bộ.' : 'Bạn chưa xuất bản sao lưu toàn bộ.'),
    h('a', { href:'#settings', class:'text-link' }, 'Sao lưu'),
    button('Bỏ qua', event => {
      dismissedBackup = true;
      event.currentTarget.closest('.backup-notice').remove();
    }, 'ghost'));
}

function show(context, content, focus = false) {
  const node = shell({
    route:context.route, theme, collapsed, semester:context.semester, semesters:context.semesters,
    lastBackupAt:context.lastExport, onSemester:setSemester, onTheme:setTheme,
    onCollapse:() => {
      collapsed = !collapsed;
      localSet('quiz-hub-sidebar', collapsed ? 'collapsed' : 'expanded');
      void showRoute(false);
    },
    notice:backupNotice(context), content,
  });
  app.replaceChildren(node);
  if (focus) {
    const landmark = node.querySelector('main');
    if (context.route === 'run') node.querySelector('#question-prompt')?.focus({ preventScroll:true });
    else landmark?.focus({ preventScroll:true });
  }
}

async function showRoute(focus = false) {
  if (!data) return;
  const generation = ++routeRequest;
  const state = parseRoute();
  try {
    const ctx = buildContext(state);
    const leave = activeRun && (state.route !== 'run' || activeRun.session.id !== state.query.id);
    if (leave) {
      void releaseRun(activeRun.session.id);
      activeRun = null;
      lastHeartbeat = 0;
    }
    let content;
    switch (state.route) {
      case 'run': {
        const run = state.query.id ? await getRun(db, state.query.id) : null;
        if (generation !== routeRequest) return;
        if (run?.attempt) {
          await refreshSnapshot();
          navigate('result', { id:run.attempt.id });
          return;
        }
        activeRun = run?.session ? run : null;
        if (activeRun) lastInteraction = Date.now();
        content = activeRun ? runView(ctx, activeRun) : empty('Không tìm thấy phiên làm bài', '', button('Đang làm', () => navigate('active')));
        break;
      }
      case 'result':
        content = resultView(ctx, data.attempts.find(row => row.id === state.query.id));
        break;
      case 'subjects': content = subjectsView(ctx); break;
      case 'bank': content = bankView(ctx); break;
      case 'active': content = activeView(ctx); break;
      case 'history': content = historyView(ctx); break;
      case 'analytics': content = analyticsView(ctx); break;
      case 'mistakes': content = mistakesView(ctx); break;
      case 'review': content = reviewView(ctx); break;
      case 'settings': content = settingsView(ctx); break;
      default: content = dashboardView(ctx);
    }
    if (generation === routeRequest) show(ctx, content, focus);
  } catch (error) {
    if (generation === routeRequest) app.replaceChildren(empty('Không thể mở trang', readableError(error),
      button('Tải lại', () => location.reload(), 'primary')));
  }
}

async function refreshSnapshot() {
  const generation = ++snapshotRequest;
  const snapshot = await db.read(storeSummary);
  if (generation === snapshotRequest) data = snapshot;
}

async function changed({ render = true } = {}) {
  await refreshSnapshot();
  channel?.postMessage('data-changed');
  if (render) await showRoute(false);
}

async function savePreferences(values, render = true) {
  await db.transact(['settings'], 'readwrite', async tx => {
    const current = await tx.get('settings', 'preferences');
    const { semesterId, ...defaults } = DEFAULT_PREFERENCES;
    await tx.put('settings', { ...defaults, ...current, ...values });
  });
  await changed({ render });
}

function setSemester(id) {
  if (!data.semesters.some(row => row.id === id)) return;
  return task(async () => {
    await savePreferences({ semesterId:id }, false);
    const { route, query } = parseRoute();
    navigate(['run','result'].includes(route) ? 'overview' : route, { from:query.from, to:query.to, scoreMode:query.scoreMode });
  });
}

function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(root).getPropertyValue('--canvas').trim();
}

function setTheme(value) {
  if (!['dark', 'light'].includes(value) || value === theme) return;
  theme = value;
  localSet('quiz-hub-theme', theme);
  applyTheme();
  setThemeButton(app.querySelector('.theme-button'), theme);
  const selector = document.getElementById('appearance-theme');
  if (selector) selector.value = theme;
  document.dispatchEvent(new Event('quiz-hub-theme-change'));
}

async function runQuiz(id, options) {
  const session = await startQuiz(db, id, options);
  closeDialog();
  await changed({ render:false });
  navigate('run', { id:session.id });
}

function requestDeleteQuiz(quiz) {
  openDialog('Xóa quiz?', quiz.title, h('div', { class:'stack' },
    h('p', {}, 'Quiz sẽ bị xóa khỏi ngân hàng. Bài đang làm của quiz này, nếu có, cũng sẽ bị xóa. Các lượt đã nộp vẫn xem được trong Lịch sử làm bài.'),
    h('div', { class:'form-actions' },
      button('Hủy', closeDialog, 'secondary', { autofocus:true }),
      button('Xóa quiz', event => {
        const control = event.currentTarget;
        const confirmation = control.closest('dialog');
        control.disabled = true;
        void task(async () => {
          await deleteQuiz(db, quiz.id);
          confirmation.close();
          await changed();
          notify('Đã xóa quiz khỏi ngân hàng.');
        }).finally(() => { control.disabled = false; });
      }, 'danger'))));
}

function action(name, ...args) {
  return task(async () => {
    const liveState = parseRoute();
    const ctx = buildContext(liveState);
    const id = args[0];
    if (name === 'import') showImporter(ctx);
    else if (name === 'quizDetail') await showQuizDetail(ctx, id);
    else if (name === 'start') {
      const quiz = data.quizzes.find(row => row.id === id && !row.deleted);
      if (!quiz) throw new Error('Quiz không còn tồn tại.');
      showStart(ctx, quiz, data.sessions.find(row => row.kind === 'quiz' && row.quizId === id));
    } else if (name === 'resume') navigate('run', { id });
    else if (name === 'result') navigate('result', { id });
    else if (name === 'deleteQuiz') {
      const quiz = data.quizzes.find(row => row.id === id && !row.deleted);
      if (!quiz) throw new Error('Quiz không còn tồn tại.');
      requestDeleteQuiz(quiz);
    } else if (name === 'exportQuiz') {
      const payload = await readQuiz(db, id);
      download(id + '-v' + payload.quiz_version + '.json', JSON.stringify(payload, null, 2), 'application/json');
    } else if (name === 'exportCsv') exportStatistics(ctx);
    else if (name === 'newSubject' || name === 'addSubject') {
      if (ctx.semester) showSubject(ctx);
      else navigate('subjects');
    } else if (name === 'practiceMistakes') {
      const session = await startMistakes(db, id, { shuffleQuestions:true, shuffleOptions:true });
      await changed({ render:false });
      navigate('run', { id:session.id });
    }
  });
}

function enqueue(work) {
  const result = sessionQueue.then(work);
  sessionQueue = result.catch(showError);
  return sessionQueue;
}

function releaseRun(id) {
  return enqueue(async () => {
    const result = await updateSession(db, id, { type:'release' }, { owner:OWNER, includeItems:false });
    if (result.attempt && activeRun?.session.id === id) await finishRun(result.attempt);
  });
}

async function finishRun(attempt) {
  const wasCurrent = parseRoute().query.id === attempt.id && parseRoute().route === 'run';
  if (activeRun?.session.id === attempt.id) activeRun = null;
  if (wasCurrent) closeDialog();
  await changed({ render:!wasCurrent });
  if (wasCurrent) {
    navigate('result', { id:attempt.id });
    notify(attempt.reason === 'time-limit' ? 'Đã hết giờ. Bài thi đã được tự nộp.' : 'Đã nộp và lưu kết quả.');
  }
}

function sessionAction(operation, repaint = true) {
  const id = activeRun?.session.id;
  if (!id) return Promise.resolve();
  const actionTime = Date.now();
  return enqueue(async () => {
    const timerOnly = operation.type === 'activity';
    const owner = !document.hidden && document.hasFocus() ? OWNER : undefined;
    const result = await updateSession(db, id, operation, { owner, now:actionTime, includeItems:!timerOnly });
    if (result.attempt) { await finishRun(result.attempt); return; }
    if (!result.session || activeRun?.session.id !== id) return;
    activeRun = { ...result, items:timerOnly ? activeRun.items : result.items };
    if (timerOnly) return;
    if (repaint) {
      const state = parseRoute();
      if (state.route === 'run' && state.query.id === id) {
        const ctx = buildContext(state);
        show(ctx, runView(ctx, activeRun), operation.type !== 'flag');
        if (operation.type === 'flag') document.querySelector('.question-card button[aria-pressed]')?.focus({ preventScroll:true });
      }
    } else refreshRunProgress(activeRun);
  });
}

function requestSubmit() {
  const id = activeRun?.session.id;
  if (!id) return;
  void sessionQueue.then(() => {
    if (id !== activeRun?.session.id) return;
    const session = activeRun.session;
    const answered = session.mode === 'practice' ? session.confirmed.length : Object.keys(session.answers).length;
    const missing = session.questionOrder.length - answered;
    if (!missing) { void sessionAction({ type:'submit' }); return; }
    openDialog('Nộp bài còn câu trống?', missing + ' câu chưa trả lời sẽ nhận 0 điểm.', h('div', { class:'form-actions' },
      button('Tiếp tục làm bài', closeDialog, 'secondary'),
      button('Vẫn nộp bài', event => {
        const control = event.currentTarget;
        control.disabled = true;
        void sessionAction({ type:'submit' }).finally(() => { control.disabled = false; });
      }, 'primary')));
  });
}

async function tick() {
  if (!data || clockBusy) return;
  const now = Date.now();
  const session = activeRun?.session;
  if (session?.deadlineAt !== null && session?.deadlineAt !== undefined) {
    const label = document.getElementById('quiz-timer');
    const remaining = session.deadlineAt - now;
    if (label) {
      label.textContent = clockText(remaining);
      label.classList.toggle('timer-low', remaining < 15_000);
    }
  }
  const deadline = session?.deadlineAt !== null && session?.deadlineAt !== undefined && now >= session.deadlineAt;
  const heartbeat = session && !document.hidden && document.hasFocus() && now - lastInteraction < 60_000 && now - lastHeartbeat >= 3000;
  const otherExpired = data.sessions.some(row => row.id !== session?.id && row.deadlineAt !== null && now >= row.deadlineAt);
  if (!deadline && !heartbeat && !otherExpired) return;
  clockBusy = true;
  try {
    if (deadline || heartbeat) {
      lastHeartbeat = now;
      await sessionAction({ type:'activity' }, false);
    }
    if (otherExpired) {
      const submitted = await reconcileSessions(db);
      if (submitted.length) await changed({ render:!activeRun });
      else await refreshSnapshot();
    }
  } catch (error) {
    notify(readableError(error), true);
  } finally { clockBusy = false; }
}

async function initialize() {
  applyTheme();
  db = await openDatabase();
  await db.transact(['years','semesters','settings'], 'readwrite', async tx => {
    const [pref, current] = await Promise.all([tx.get('settings', 'preferences'), tx.getAll('semesters')]);
    if (pref) return;
    const semesterId = current[0]?.id ?? DEFAULT_PREFERENCES.semesterId;
    if (!current.length) {
      if (!await tx.get('years', '2026-2027')) await tx.add('years', { id:'2026-2027' });
      await tx.add('semesters', { id:semesterId, name:'Học kỳ II', academicYear:'2026-2027' });
    }
    await tx.add('settings', { ...DEFAULT_PREFERENCES, semesterId });
  });
  await reconcileSessions(db);
  await refreshSnapshot();
  await showRoute(false);
  setInterval(tick, 500);
}

window.addEventListener('hashchange', () => {
  closeDialog();
  window.scrollTo(0, 0);
  void showRoute(true);
});
for (const type of ['pointerdown','pointermove','keydown','touchstart','wheel']) {
  document.addEventListener(type, () => { lastInteraction = Date.now(); }, { passive:true });
}
window.addEventListener('focus', () => { lastInteraction = Date.now(); void tick(); });
window.addEventListener('blur', () => { if (activeRun) void releaseRun(activeRun.session.id); });
window.addEventListener('pagehide', () => { if (activeRun) void releaseRun(activeRun.session.id); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && activeRun) void releaseRun(activeRun.session.id);
  else void tick();
});
channel?.addEventListener('message', () => {
  void task(async () => {
    await refreshSnapshot();
    if (!activeRun || !data.sessions.some(row => row.id === activeRun.session.id)) await showRoute(false);
  });
});
initialize().catch(error => app.replaceChildren(empty('Không thể khởi động Quiz Hub', readableError(error),
  button('Thử lại', () => location.reload(), 'primary'))));
