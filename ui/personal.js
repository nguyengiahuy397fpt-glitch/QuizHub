import { DEFAULT_PREFERENCES, MODE_NAMES } from '../config.js';
import { createBackup, inspectBackup } from '../database/backup.js';
import { badge, button, dateLabel, download, empty, field, h, heading, input, optionLabel, select, table } from './dom.js';
import { formActions, formHandler } from './catalog-views.js';
import { quizText } from './math.js';

function questionAnswer(question) {
  return optionLabel(question, question.type === 'multiple_choice' ? question.correct_answers : question.correct_answers[0]);
}

export function mistakesView(ctx) {
  const status = ctx.query.status || 'all';
  const topic = ctx.query.topic || '';
  const rows = ctx.mistakes;
  const choices = [...new Set(rows.map(row => row.topic))].sort((a,b) => a.localeCompare(b, 'vi'));
  const selected = rows.filter(row => (!topic || row.topic === topic) &&
    (status === 'all' || (status === 'open' ? row.needsReview : !row.needsReview)));
  const currentPage = Math.min(Math.max(Number(ctx.query.page) || 1, 1), Math.max(1, Math.ceil(selected.length / 20)));
  const visible = selected.slice((currentPage - 1) * 20, currentPage * 20);
  const due = selected.filter(row => row.needsReview);
  const practiceRows = due.length ? due : selected;
  const relay = values => ctx.navigate('mistakes', { ...ctx.query, ...values });
  const practice = practiceRows.length && button('Luyện ' + Math.min(50, practiceRows.length) + ' câu', () =>
    ctx.action('practiceMistakes', practiceRows.slice(0, 50)), 'primary');
  return h('div', { class:'stack' },
    heading('Sổ tay câu sai', 'Theo dõi câu từng trả lời sai và luyện lại từ phiên bản gốc.', practice),
    ctx.filterBar,
    h('section', { class:'panel padded form-grid' },
      field('Chủ đề', select([['', 'Tất cả chủ đề'], ...choices.map(value => [value, value])],
        { value:topic, onChange:event => relay({ topic:event.currentTarget.value, page:'' }) })),
      field('Trạng thái', select([['all', 'Tất cả'], ['open', 'Cần ôn'], ['resolved', 'Đã khắc phục']],
        { value:status, onChange:event => relay({ status:event.currentTarget.value, page:'' }) }))),
    !visible.length ? empty('Chưa có câu sai trong phạm vi này', 'Những câu trả lời sai sẽ xuất hiện sau khi bạn nộp bài.') :
      h('section', { class:'stack' },
        h('p', { class:'muted' }, selected.length + ' câu trong phạm vi lọc'),
        visible.map(row => mistakeCard(ctx, row)),
        selected.length > 20 && h('div', { class:'heading-row' },
          button('Trang trước', () => relay({ page:currentPage - 1 }), 'secondary', { disabled:currentPage <= 1 }),
          h('span', { class:'muted' }, 'Trang ' + currentPage + ' / ' + Math.ceil(selected.length / 20)),
          button('Trang sau', () => relay({ page:currentPage + 1 }), 'secondary', { disabled:currentPage * 20 >= selected.length }))));
}

function mistakeCard(ctx, row) {
  const subject = ctx.data.subjects.find(subject => subject.id === row.subjectId);
  const chapter = ctx.data.chapters.find(chapter => chapter.id === row.chapterId);
  return h('article', { class:'panel padded stack mistake-card' },
    h('div', { class:'heading-row' },
      h('p', { class:'muted eyebrow' }, [subject?.name, chapter?.name, row.topic].filter(Boolean).join(' · ')),
      badge(row.needsReview ? 'Cần ôn' : 'Đã khắc phục', row.needsReview ? 'warning' : 'positive')),
    quizText(row.question.question, 'h2'),
    h('div', { class:'pill-list' }, badge('Sai ' + row.wrongCount + ' lần'), badge('Đúng sau lần sai gần nhất · ' + row.correctAfter),
      badge('Sai gần nhất · ' + dateLabel(row.lastWrongAt))),
    h('dl', { class:'detail-list' },
      h('div', {}, h('dt', {}, 'Bạn trả lời'), h('dd', {}, quizText(optionLabel(row.question, row.answer)))),
      h('div', {}, h('dt', {}, 'Đáp án đúng'), h('dd', {}, quizText(questionAnswer(row.question)))),
      row.question.explanation && h('div', {}, h('dt', {}, 'Giải thích'), h('dd', {}, quizText(row.question.explanation)))),
    h('div', { class:'form-actions' }, button('Luyện câu này', () => ctx.action('practiceMistakes', [row]))));
}

export function reviewView(ctx) {
  const rows = ctx.recommendations;
  const pageSize = 25;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(Math.max(parseInt(ctx.query.page, 10) || 1, 1), pageCount);
  const visible = rows.slice((page - 1) * pageSize, page * pageSize);
  const go = step => ctx.navigate('review', { ...ctx.query, page:page + step });
  return h('div', { class:'stack' },
    heading('Kế hoạch ôn tập', 'Ưu tiên bài đang dở, nội dung yếu và những bài đến hạn ôn lại.', button('Quy tắc ôn tập', () => ctx.navigate('settings'))),
    ctx.filterBar,
    !rows.length ? empty('Chưa có đề xuất ôn tập', 'Nhập quiz hoặc hoàn thành một lượt làm để bắt đầu lịch ôn.', button('Mở ngân hàng quiz', () => ctx.navigate('bank'))) :
      h('section', { class:'panel padded stack' },
        table(['Nội dung', 'Lý do ưu tiên', 'Hạn ôn', ''], visible.map(row => {
          const due = row.dueAt && row.dueAt <= Date.now();
          const subject = ctx.data.subjects.find(item => item.id === row.subjectId);
          return [h('div', {}, h('strong', {}, row.title), subject && h('small', { class:'muted block' }, subject.name)),
            h('div', {}, (row.reasons ?? []).map(reason => h('p', { class:'row-reason' }, reason))),
            row.dueAt ? badge(dateLabel(row.dueAt), due ? 'warning' : '') : '—',
            row.sessionId ? button('Tiếp tục', () => ctx.action('resume', row.sessionId), 'primary') :
              row.quizId || (row.studyQuizId && !row.hasMistakes) ? button('Làm quiz', () => ctx.action('start', row.quizId || row.studyQuizId), 'secondary') :
                button('Xem câu cần ôn', () => ctx.navigate('mistakes', { subjectId:row.subjectId, chapterId:row.chapterId, topic:row.topic, status:'open' }), 'secondary')];
        })),
        pageCount > 1 && h('div', { class:'heading-row' },
          button('Trang trước', () => go(-1), 'secondary', { disabled:page <= 1 }),
          h('span', { class:'muted' }, 'Trang ' + page + ' / ' + pageCount),
          button('Trang sau', () => go(1), 'secondary', { disabled:page >= pageCount }))));
}

export async function exportBackup(ctx, semesterId) {
  const full = await ctx.db.read(ctx.storeNames);
  const backup = createBackup(full, semesterId);
  const name = 'quiz-hub-' + (semesterId || 'toan-bo') + '-' + backup.createdAt.slice(0, 10) + '.json';
  download(name, JSON.stringify(backup), 'application/json');
  await ctx.db.transact(['backups'], 'readwrite', tx => tx.add('backups', {
    id:crypto.randomUUID(), createdAt:backup.createdAt, scope:semesterId ? 'semester' : 'all', ...(semesterId && { semesterId }),
  }));
  await ctx.changed();
  ctx.notify('Đã yêu cầu trình duyệt tải bản sao lưu. Hãy kiểm tra thư mục tải xuống.');
}

export function showRestore(ctx) {
  const preview = h('div', { class:'stack', 'aria-live':'polite' });
  const upload = h('input', { name:'backup', type:'file', accept:'.json,application/json', required:true });
  const mode = select([['merge', 'Hợp nhất'], ['replace', 'Thay thế toàn bộ']], { name:'mode', value:'merge' });
  const confirmation = input({ name:'confirmation', autocomplete:'off', placeholder:'THAY THẾ', disabled:true });
  const confirmationField = field('Nhập THAY THẾ để xác nhận', confirmation);
  const backupFirst = button('Xuất bản sao của dữ liệu hiện tại', () => ctx.task(() => exportBackup(ctx)), 'secondary');
  confirmationField.hidden = true;
  backupFirst.hidden = true;
  let prepared = null;
  let serial = 0;
  const submit = h('button', { type:'submit', class:'btn btn-primary', disabled:true }, 'Khôi phục đã kiểm tra');
  const update = () => {
    const replacing = mode.value === 'replace';
    confirmationField.hidden = !replacing;
    confirmation.disabled = !replacing;
    confirmation.required = replacing;
    backupFirst.hidden = !replacing;
    submit.disabled = !prepared || (replacing && confirmation.value.trim() !== 'THAY THẾ');
  };
  mode.addEventListener('change', update);
  confirmation.addEventListener('input', update);
  upload.addEventListener('change', async () => {
    const generation = ++serial;
    prepared = null;
    update();
    const file = upload.files[0];
    if (!file) { preview.replaceChildren(); return; }
    preview.replaceChildren(h('p', { class:'muted' }, 'Đang kiểm tra bản sao lưu…'));
    try {
      const result = inspectBackup(await file.text());
      if (serial !== generation) return;
      prepared = result.backup;
      const c = result.counts;
      mode.options[1].disabled = prepared.scope.type === 'semester';
      if (mode.options[1].disabled) mode.value = 'merge';
      preview.replaceChildren(h('div', { class:'panel padded stack' },
        h('strong', {}, 'Bản sao lưu hợp lệ · ' + dateLabel(prepared.createdAt, true)),
        h('p', { class:'muted' }, (prepared.scope.type === 'all' ? 'Toàn bộ dữ liệu' : 'Học kỳ ' + prepared.scope.semesterId) + ' · ' +
          c.semesters + ' học kỳ · ' + c.subjects + ' môn · ' + c.quizzes + ' quiz · ' + c.attempts + ' lượt làm · ' + c.sessions + ' bài đang làm')));
    } catch (error) {
      if (serial === generation) preview.replaceChildren(h('p', { class:'form-error', role:'alert' }, error.message));
    }
    update();
  });
  const form = h('form', { class:'stack', onSubmit:formHandler(ctx, async fields => {
    if (!prepared) throw new Error('Hãy chọn bản sao lưu hợp lệ.');
    const replacing = fields.get('mode') === 'replace';
    if (replacing && fields.get('confirmation')?.trim() !== 'THAY THẾ') throw new Error('Cần xác nhận thao tác thay thế.');
    await ctx.restore(prepared, replacing ? 'replace' : 'merge');
    ctx.closeDialog();
    ctx.notify(replacing ? 'Đã thay thế dữ liệu từ bản sao lưu.' : 'Đã hợp nhất bản sao lưu.');
  }) },
  field('Tệp sao lưu JSON', upload), preview,
  field('Cách khôi phục', mode, 'Hợp nhất giữ dữ liệu hiện tại và thêm dữ liệu tương thích. Chế độ thay thế toàn bộ chỉ áp dụng cho bản sao lưu toàn bộ.'),
  backupFirst, confirmationField,
  h('div', { class:'form-actions' }, button('Hủy', ctx.closeDialog, 'ghost'), submit));
  ctx.openDialog('Khôi phục dữ liệu', 'Xem trước bản sao lưu trước khi xác nhận.', form, { wide:true });
}

export function showErase(ctx) {
  const confirmation = input({ name:'confirmation', placeholder:'XÓA', required:true, autocomplete:'off' });
  const form = h('form', { class:'stack', onSubmit:formHandler(ctx, async fields => {
    if (fields.get('confirmation')?.trim() !== 'XÓA') throw new Error('Vui lòng nhập XÓA để xác nhận.');
    await ctx.erase();
    ctx.closeDialog();
    ctx.notify('Đã xóa dữ liệu Quiz Hub trên trình duyệt này.');
  }) },
  button('Xuất bản sao trước khi xóa', () => ctx.task(() => exportBackup(ctx)), 'secondary'),
  field('Nhập XÓA để xác nhận', confirmation),
  h('div', { class:'form-actions' }, button('Hủy', ctx.closeDialog, 'ghost'), h('button', { type:'submit', class:'btn btn-danger' }, 'Xóa dữ liệu')));
  ctx.openDialog('Xóa dữ liệu Quiz Hub', 'Thao tác xóa quiz, lịch sử và các bài đang làm trong hồ sơ trình duyệt này.', form);
}

function integerList(value) {
  const items = String(value).split(',').map(piece => piece.trim());
  return items.every(piece => /^\d+$/.test(piece)) ? items.map(Number) : [];
}

function settingsForm(ctx) {
  const p = ctx.preferences;
  return h('form', { class:'stack', onSubmit:formHandler(ctx, async values => {
    const intervals = integerList(values.get('intervals'));
    const thresholds = ['mastered','good','fair','basic'].map(key => Number(values.get(key)));
    if (!intervals.length || intervals.length > 12 || intervals.some((n,i) => n < 1 || n > 365 || (i && n <= intervals[i - 1]))) {
      throw new Error('Nhập 1 đến 12 khoảng ngày từ 1–365 theo thứ tự tăng dần, cách nhau bằng dấu phẩy.');
    }
    if (thresholds.some((n,i) => !Number.isFinite(n) || n < 0 || n > 10 || (i && n >= thresholds[i - 1]))) {
      throw new Error('Ngưỡng điểm phải giảm dần trong khoảng từ 0 đến 10.');
    }
    await ctx.savePreferences({ intervals, thresholds, minEvidence:Number(values.get('minEvidence')), lowScore:Number(values.get('lowScore')),
      backupDays:Number(values.get('backupDays')) });
    ctx.notify('Đã lưu cài đặt.');
  }) },
  field('Khoảng ôn tập (ngày)', input({ name:'intervals', required:true, value:p.intervals.join(', ') }),
    'Các mốc tăng dần, ví dụ 1, 3, 7, 14, 30.'),
  h('div', { class:'form-grid' },
    field('Số câu riêng biệt tối thiểu', input({ name:'minEvidence', type:'number', min:1, max:10000, step:1, required:true, value:p.minEvidence })),
    field('Điểm dưới ngưỡng cần ôn', input({ name:'lowScore', type:'number', min:0, max:10, step:0.1, required:true, value:p.lowScore }))),
  h('p', { class:'muted' }, 'Các mức sau dùng để đánh giá tiến độ ôn tập cá nhân.'),
  h('div', { class:'form-grid' }, [['mastered','Thành thạo'], ['good','Tốt'], ['fair','Khá'], ['basic','Chưa vững']].map(([name, label], i) =>
    field('Từ mức ' + label.toLowerCase(), input({ name, type:'number', min:0, max:10, step:0.1, required:true, value:p.thresholds[i] })))),
  field('Nhắc sao lưu sau (ngày)', input({ name:'backupDays', type:'number', min:1, max:365, step:1, required:true, value:p.backupDays })),
  h('div', { class:'form-actions' },
    button('Dùng mặc định', () => ctx.task(async () => {
      const { id, semesterId, ...defaults } = DEFAULT_PREFERENCES;
      await ctx.savePreferences(defaults);
      ctx.notify('Đã khôi phục cài đặt mặc định.');
    }), 'ghost'),
    h('button', { type:'submit', class:'btn btn-primary' }, 'Lưu cài đặt')));
}

function csvField(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const text = String(value);
  return '"' + (/^[\t\r\n ]*[=+\-@]|^[\t\r\n]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
}

export function exportStatistics(ctx) {
  const rows = [['Môn', 'Quiz', 'Phiên bản', 'Loại phiên', 'Chế độ', 'Thời điểm UTC', 'Điểm / 10', 'Đúng', 'Sai', 'Bỏ qua', 'Giây hoạt động']];
  const subjects = new Map(ctx.data.subjects.map(row => [row.id, row.name]));
  for (const attempt of ctx.scope.attempts) rows.push([
    subjects.get(attempt.subjectId), attempt.title, attempt.version, attempt.kind === 'quiz' ? 'Ngân hàng quiz' : 'Ôn câu sai',
    MODE_NAMES[attempt.mode], new Date(attempt.completedAt).toISOString(), attempt.score, attempt.correct, attempt.incorrect, attempt.skipped, attempt.durationMs / 1000,
  ]);
  download('quiz-hub-thong-ke.csv', '\ufeff' + rows.map(row => row.map(csvField).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  ctx.notify('Đã yêu cầu trình duyệt tải thống kê CSV.');
}

export function settingsView(ctx) {
  return h('div', { class:'stack' },
    heading('Cài đặt', 'Tùy chỉnh cách đánh giá, nhắc ôn và bảo quản dữ liệu.'),
    h('div', { class:'settings-layout' },
      h('section', { class:'panel padded stack' }, h('h2', {}, 'Quy tắc học tập'), settingsForm(ctx)),
      h('div', { class:'stack' },
        h('section', { class:'panel padded stack' }, h('h2', {}, 'Giao diện'),
          field('Chế độ hiển thị', select([['light', 'Sáng'], ['dark', 'Tối']], { id:'appearance-theme', value:ctx.theme,
            onChange:event => ctx.setTheme(event.currentTarget.value) }))),
        h('section', { class:'panel padded stack' }, h('h2', {}, 'Sao lưu và khôi phục'),
          h('p', { class:'muted' }, ctx.lastBackupAt ? 'Lần xuất toàn bộ gần nhất · ' + dateLabel(ctx.lastBackupAt, true) : 'Chưa xuất bản sao lưu toàn bộ.'),
          h('p', { class:'muted' }, 'Giữ tệp JSON ở một thư mục riêng. Trình duyệt lưu dữ liệu theo địa chỉ website và hồ sơ đang dùng.'),
          h('div', { class:'form-actions' },
            button('Xuất toàn bộ JSON', () => ctx.task(() => exportBackup(ctx)), 'primary'),
            ctx.semester && button('Xuất học kỳ này', () => ctx.task(() => exportBackup(ctx, ctx.semester.id))),
            button('Khôi phục JSON', () => showRestore(ctx)),
            button('Xuất thống kê CSV', () => exportStatistics(ctx)))),
        h('section', { class:'panel padded stack' }, h('h2', {}, 'Dữ liệu trình duyệt'),
          h('p', { class:'muted' }, 'Dữ liệu gắn với ' + location.origin + '.'),
          button('Yêu cầu lưu trữ lâu dài', () => ctx.task(async () => {
            const allowed = await navigator.storage?.persist?.();
            ctx.notify(allowed ? 'Trình duyệt đã cấp lưu trữ lâu dài.' : 'Trình duyệt chưa cấp lưu trữ lâu dài. Hãy giữ bản sao lưu JSON.');
          })),
          button('Xóa dữ liệu Quiz Hub', () => showErase(ctx), 'danger')))));
}
