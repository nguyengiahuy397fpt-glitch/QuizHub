import { DIFFICULTIES } from '../config.js';
import { importQuizzes, previewImport, readQuiz, saveChapter, saveSemester, saveSubject } from '../logic/catalog.js';
import { parseQuizInput, SUBJECT_CODE_MAX_LENGTH } from '../validation/quiz.js';
import { badge, button, dateLabel, download, empty, field, h, heading, input, numberLabel, select, table } from './dom.js';
import { quizText } from './math.js';

export function formActions(ctx, label) {
  return h('div', { class:'form-actions' },
    button('Hủy', ctx.closeDialog, 'ghost'),
    h('button', { type:'submit', class:'btn btn-primary' }, label));
}

export function formHandler(ctx, work) {
  return event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = event.submitter ?? form.querySelector('[type=submit]');
    const fields = new FormData(form);
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    ctx.task(() => work(fields)).finally(() => {
      if (submit) submit.disabled = false;
    });
  };
}

export function showSemester(ctx) {
  const form = h('form', { class:'stack', onSubmit:formHandler(ctx, async fields => {
    const semester = await saveSemester(ctx.db, {
      id:fields.get('id'), academicYear:fields.get('year'), name:fields.get('name'),
    });
    ctx.closeDialog();
    await ctx.setSemester(semester.id);
    ctx.notify('Đã lưu học kỳ.');
  }) },
  h('div', { class:'form-grid' },
    field('Năm học', input({ name:'year', required:true, placeholder:'2026-2027', pattern:'[1-9][0-9]{3}-[1-9][0-9]{3}', value:ctx.semester?.academicYear ?? '' })),
    field('Tên học kỳ', input({ name:'name', required:true, maxlength:240, placeholder:'Học kỳ I' }))),
  field('Mã học kỳ', input({ name:'id', maxlength:128, placeholder:'2027-2028-hk1' }),
    'Dùng mã này trong semester_id khi tạo quiz. Có thể để trống để tạo mã từ tên học kỳ.'),
  formActions(ctx, 'Lưu học kỳ'));
  ctx.openDialog('Thêm học kỳ', '', form);
}

export function showSubject(ctx, subject) {
  const form = h('form', { class:'stack', onSubmit:formHandler(ctx, async fields => {
    const row = await saveSubject(ctx.db, {
      id:subject?.id, semesterId:ctx.semester?.id, name:fields.get('name'), code:fields.get('code'),
      credits:fields.get('credits'), goal:fields.get('goal'),
    });
    ctx.closeDialog();
    ctx.navigate('subjects', { id:row.id });
    await ctx.changed();
    ctx.notify('Đã lưu môn học.');
  }) },
  field('Tên môn học', input({ name:'name', required:true, maxlength:240, value:subject?.name ?? '' })),
  h('div', { class:'form-grid' },
    field('Mã môn học', input({ name:'code', required:true, maxlength:Math.max(SUBJECT_CODE_MAX_LENGTH, subject?.code.length ?? 0), value:subject?.code ?? '' }),
      subject?.code.length > SUBJECT_CODE_MAX_LENGTH ? 'Có thể giữ mã cũ. Để nhập quiz theo môn này, hãy dùng mã mới dài tối đa 64 ký tự.' : null),
    field('Số tín chỉ', input({ name:'credits', type:'number', min:0, max:99, step:1, value:subject?.credits ?? '' }))),
  field('Mục tiêu ôn tập', h('textarea', { name:'goal', class:'control', rows:3, maxlength:2000 }, subject?.goal ?? '')),
  formActions(ctx, 'Lưu môn học'));
  ctx.openDialog(subject ? 'Chỉnh sửa môn học' : 'Thêm môn học', ctx.semester?.name, form);
}

export function showChapter(ctx, subject, chapter) {
  const topics = ctx.data.topics.filter(topic => topic.chapterId === chapter?.id && topic.planned !== false);
  const form = h('form', { class:'stack', onSubmit:formHandler(ctx, async fields => {
    await saveChapter(ctx.db, {
      id:chapter?.id, subjectId:subject.id, name:fields.get('name'),
      topicsComplete:fields.has('complete'),
      topics:String(fields.get('topics')).split(/\r?\n/).map(topic => topic.trim()).filter(Boolean),
    });
    ctx.closeDialog();
    await ctx.changed();
    ctx.notify('Đã lưu chương và chủ đề.');
  }) },
  field('Tên chương', input({ name:'name', required:true, maxlength:240, value:chapter?.name ?? '' })),
  field('Chủ đề trong kế hoạch', h('textarea', { name:'topics', class:'control', rows:5 }, topics.map(topic => topic.name).join('\n')),
    'Mỗi dòng một chủ đề. Chỉ đánh dấu hoàn chỉnh khi danh sách bao phủ toàn bộ chương.'),
  h('label', { class:'inline' }, h('input', { type:'checkbox', name:'complete', checked:chapter?.topicsComplete }), 'Danh sách chủ đề đã hoàn chỉnh'),
  formActions(ctx, 'Lưu chương'));
  ctx.openDialog(chapter ? 'Chỉnh sửa chương' : 'Thêm chương', subject.name, form);
}

function subjectDetail(ctx, subject) {
  const chapters = ctx.data.chapters.filter(chapter => chapter.subjectId === subject.id);
  const quizzes = ctx.data.quizzes.filter(quiz => quiz.subjectId === subject.id && !quiz.archived && !quiz.deleted);
  const attempts = ctx.data.attempts.filter(attempt => attempt.kind === 'quiz' && attempt.subjectId === subject.id)
    .sort((a, b) => b.completedAt - a.completedAt);
  const latest = new Map();
  for (const attempt of attempts) if (!latest.has(attempt.quizId)) latest.set(attempt.quizId, attempt.score);
  const scores = quizzes.map(quiz => latest.get(quiz.id)).filter(Number.isFinite);
  const average = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
  return h('div', { class:'stack' },
    h('a', { href:'#subjects', class:'back-link' }, '‹ Tất cả môn học'),
    heading(subject.name, subject.code + (subject.credits === null ? '' : ' · ' + subject.credits + ' tín chỉ'),
      button('Chỉnh sửa', () => showSubject(ctx, subject)),
      button(subject.archived ? 'Bỏ lưu trữ' : 'Lưu trữ môn', () => ctx.task(async () => {
        await saveSubject(ctx.db, { ...subject, archived:!subject.archived });
        await ctx.changed();
        ctx.notify(subject.archived ? 'Đã bỏ lưu trữ môn học.' : 'Đã lưu trữ môn học.');
      }), 'ghost'),
      button('Thêm chương', () => showChapter(ctx, subject), 'primary')),
    subject.goal && h('section', { class:'panel padded' }, h('h2', {}, 'Mục tiêu ôn tập'), quizText(subject.goal, 'p')),
    h('div', { class:'subject-stats' },
      h('section', { class:'panel padded' }, h('span', { class:'muted' }, 'Quiz đã hoàn thành'), h('strong', {}, scores.length + ' / ' + quizzes.length)),
      h('section', { class:'panel padded' }, h('span', { class:'muted' }, 'Điểm trung bình (lượt gần nhất)'), h('strong', {}, numberLabel(average))),
      h('section', { class:'panel padded' }, h('span', { class:'muted' }, 'Lượt làm'), h('strong', {}, attempts.length))),
    h('section', { class:'panel padded stack' }, h('div', { class:'heading-row' }, h('h2', {}, 'Chương và chủ đề'),
      button('Xem quiz của môn', () => ctx.navigate('bank', { subjectId:subject.id }))),
    chapters.length ? table(['Chương', 'Chủ đề trong kế hoạch', 'Quiz', ''], chapters.map(chapter => {
      const topics = ctx.data.topics.filter(topic => topic.chapterId === chapter.id && topic.planned !== false);
      return [chapter.name, topics.length ? topics.map(topic => topic.name).join(', ') : '—',
        quizzes.filter(quiz => quiz.chapterId === chapter.id).length,
        button('Chỉnh sửa', () => showChapter(ctx, subject, chapter), 'ghost')];
    })) : h('p', { class:'muted' }, 'Chương sẽ xuất hiện khi bạn thêm kế hoạch hoặc nhập quiz.')),
    attempts.length > 0 && h('section', { class:'panel padded stack' },
      h('h2', {}, 'Lượt làm gần đây'), table(['Quiz', 'Ngày nộp', 'Điểm', ''], attempts.slice(0, 5).map(attempt => [
        attempt.title, dateLabel(attempt.completedAt, true), numberLabel(attempt.score),
        button('Kết quả', () => ctx.navigate('result', { id:attempt.id }), 'ghost'),
      ]))));
}

export function subjectsView(ctx) {
  const subjects = ctx.data.subjects.filter(subject => subject.semesterId === ctx.semester?.id);
  const current = subjects.find(subject => subject.id === ctx.query.id);
  if (current) return subjectDetail(ctx, current);
  const addSubject = ctx.semester && button('Thêm môn học', () => showSubject(ctx), 'primary');
  const semesterAction = button('Thêm học kỳ', () => showSemester(ctx), ctx.semester ? 'secondary' : 'primary');
  return h('div', { class:'stack' },
    heading('Môn học', 'Quản lý các môn, chương và chủ đề theo từng học kỳ.', semesterAction, addSubject),
    h('section', { class:'panel padded stack' },
      h('div', { class:'heading-row' }, h('h2', {}, 'Học kỳ'),
        ctx.semester && button('Sao chép mã', () => ctx.task(async () => {
          await navigator.clipboard.writeText(ctx.semester.id);
          ctx.notify('Đã sao chép mã học kỳ.');
        }), 'ghost')),
      ctx.semesters.length ? h('div', { class:'term-list' }, ctx.semesters.map(term =>
        button(term.name + ' · ' + term.academicYear, () => ctx.setSemester(term.id),
          term.id === ctx.semester?.id ? 'primary' : 'secondary', { 'aria-pressed':term.id === ctx.semester?.id }))) :
        h('p', { class:'muted' }, 'Chưa có học kỳ.')),
    subjects.length ? h('section', { class:'panel padded stack' }, h('h2', {}, 'Danh sách môn học'),
      table(['Môn học', 'Mã môn', 'Tín chỉ', 'Trạng thái'], subjects.map(subject => [
        h('a', { href:'#subjects?' + new URLSearchParams({ id:subject.id }), class:'text-link' }, subject.name),
        subject.code, subject.credits ?? '—', badge(subject.archived ? 'Đã lưu trữ' : 'Đang theo dõi', subject.archived ? '' : 'positive'),
      ]))) : empty('Chưa có môn học', 'Bạn có thể thêm môn thủ công hoặc để Quiz Hub tạo môn từ thông tin trong JSON.'));
}

const ROW_LABELS = { new:'Quiz mới', version:'Phiên bản mới', restored:'Thêm lại', duplicate:'Đã có', conflict:'Xung đột' };
const SIZE_LIMIT = 64 * 1024 * 1024;

export function showImporter(ctx) {
  let files = [];
  let prepared = [];
  let ready = false;
  let sequence = 0;
  const uploadLimit = files => files.reduce((bytes, file) => bytes + file.size, 0);
  const fileInput = h('input', { id:'quiz-files', type:'file', accept:'.json,application/json', multiple:true });
  const json = h('textarea', { id:'quiz-paste', class:'control code-input', rows:5, spellcheck:'false', placeholder:'Dán một đối tượng hoặc mảng quiz JSON…' });
  const report = h('div', { class:'stack import-report', 'aria-live':'polite' });
  const fileList = h('p', { class:'muted import-filenames', 'aria-live':'polite' });
  const apply = button('Nhập quiz', () => {
    if (!ready || apply.disabled) return;
    apply.disabled = true;
    ctx.task(async () => {
      const result = await importQuizzes(ctx.db, prepared);
      if (!result.imported) {
        await preview();
        return;
      }
      ctx.closeDialog();
      await ctx.changed();
      ctx.notify('Đã nhập ' + result.imported + ' quiz hoặc phiên bản.' + (result.skipped ? ' Bỏ qua ' + result.skipped + ' mục.' : ''));
    }).finally(() => { apply.disabled = !ready; });
  }, 'primary', { disabled:true });

  async function preview() {
    const token = ++sequence;
    ready = false;
    apply.disabled = true;
    report.replaceChildren();
    const pasted = json.value.trim();
    if (!files.length && !pasted) return;
    if (uploadLimit(files) + new Blob([pasted]).size > SIZE_LIMIT) {
      report.replaceChildren(h('p', { class:'form-error', role:'alert' }, 'Vui lòng chia dữ liệu thành các lô dưới 64 MB.'));
      return;
    }
    report.replaceChildren(h('p', { class:'muted' }, 'Đang kiểm tra dữ liệu…'));
    const entries = await Promise.all([
      ...files.map(file => ({ name:file.name, read:() => file.text() })),
      ...(pasted ? [{ name:'Nội dung đã dán', read:async () => pasted }] : []),
    ].map(async source => {
      try { return { quizzes:parseQuizInput(await source.read()) }; }
      catch (error) { return { error:source.name + ' · ' + error.message }; }
    }));
    if (sequence !== token) return;
    const quizzes = entries.flatMap(entry => entry.quizzes ?? []);
    const errors = entries.flatMap(entry => entry.error ? [entry.error] : []);
    try {
      const rows = quizzes.length ? await previewImport(ctx.db, quizzes) : [];
      if (sequence !== token) return;
      prepared = quizzes;
      const readyCount = rows.filter(row => row.status !== 'duplicate' && row.status !== 'conflict').length;
      ready = readyCount > 0;
      apply.disabled = !ready;
      apply.textContent = ready ? 'Nhập ' + readyCount + ' mục hợp lệ' : 'Nhập quiz';
      report.replaceChildren(
        ...errors.map(error => h('p', { class:'form-error', role:'alert' }, error)),
        ...(rows.length ? [h('p', { class:'muted' }, readyCount + ' / ' + rows.length + ' mục có thể nhập.'),
          table(['Quiz', 'Môn / chương', 'Câu hỏi', 'Kiểm tra'], rows.slice(0, 30).map(({ quiz, status, message }) => [
            h('div', {}, quiz.title, h('small', { class:'muted block' }, quiz.quiz_id + ' · v' + quiz.quiz_version)),
            quiz.subject_name + ' / ' + quiz.chapter, quiz.questions.length,
            h('div', {}, badge(ROW_LABELS[status], status === 'conflict' ? 'danger' : status === 'duplicate' ? '' : 'positive'),
              h('small', { class:'muted block' }, message)),
          ]))] : []),
        ...(rows.length > 30 ? [h('p', { class:'muted' }, 'Đang xem 30 mục đầu. Tất cả mục đã được kiểm tra.')] : []));
    } catch (error) {
      if (sequence === token) report.replaceChildren(h('p', { class:'form-error', role:'alert' }, error.message));
    }
  }

  function choose(selected) {
    files = Array.from(selected);
    fileList.textContent = !files.length ? '' : files.length <= 4 ? files.map(file => file.name).join(', ') : files.length + ' tệp đã chọn';
    void preview();
  }
  fileInput.addEventListener('change', () => choose(fileInput.files));
  json.addEventListener('input', () => {
    ready = false;
    apply.disabled = true;
    sequence++;
  });
  const drop = h('div', { class:'dropzone', onDragOver:event => {
    event.preventDefault();
    event.currentTarget.classList.add('is-dragging');
  }, onDragLeave:event => event.currentTarget.classList.remove('is-dragging'), onDrop:event => {
    event.preventDefault();
    event.currentTarget.classList.remove('is-dragging');
    fileInput.value = '';
    choose(event.dataTransfer.files);
  } }, h('label', { htmlFor:'quiz-files' }, 'Kéo thả JSON vào đây hoặc chọn tệp'), fileInput, fileList);
  ctx.openDialog('Nhập quiz', 'Chọn nhiều tệp JSON hoặc dán nội dung để xem trước.', h('div', { class:'stack' },
    drop, field('Dán nội dung JSON', json),
    h('div', { class:'form-actions import-tools' },
      button('Kiểm tra dữ liệu', () => ctx.task(preview)),
      h('a', { href:'./samples/quiz-example.json', download:'quiz-mau.json', class:'text-link' }, 'Tải JSON mẫu kiểm thử')),
    report, h('div', { class:'form-actions' }, button('Đóng', ctx.closeDialog, 'ghost'), apply)), { wide:true });
}

export async function showQuizDetail(ctx, id) {
  const quiz = ctx.data.quizzes.find(item => item.id === id);
  if (!quiz) throw new Error('Quiz không còn tồn tại.');
  const data = await readQuiz(ctx.db, id);
  const attempts = ctx.data.attempts.filter(item => item.kind === 'quiz' && item.quizId === id);
  ctx.openDialog(data.title, data.subject_name + ' · ' + data.chapter, h('div', { class:'stack' },
    h('div', { class:'pill-list' }, badge('v' + data.quiz_version), badge(data.questions.length + ' câu'), badge(DIFFICULTIES[data.difficulty] ?? data.difficulty)),
    data.description && quizText(data.description, 'p'),
    h('dl', { class:'detail-list' }, h('div', {}, h('dt', {}, 'Chủ đề'), h('dd', {}, data.topics.join(', '))),
      h('div', {}, h('dt', {}, 'Lượt đã nộp'), h('dd', {}, attempts.length)),
      h('div', {}, h('dt', {}, 'Ngày tạo'), h('dd', {}, dateLabel(data.created_at))),
      data.source_references.length > 0 && h('div', {}, h('dt', {}, 'Nguồn'), h('dd', {}, data.source_references.join(' · ')))),
    h('div', { class:'form-actions' },
      button('Xuất JSON', () => download(id + '-v' + data.quiz_version + '.json', JSON.stringify(data, null, 2), 'application/json')),
      button('Xem lịch sử', () => { ctx.closeDialog(); ctx.navigate('history', { quizId:id }); }),
      !quiz.archived && button('Bắt đầu', () => ctx.action('start', id), 'primary'))));
}

export function showStart(ctx, quiz, active) {
  const mode = select([['practice', 'Luyện tập'], ['exam', 'Thi thử']], { name:'mode', value:'practice' });
  const minutes = input({ name:'minutes', type:'number', min:1, max:1440, step:1, placeholder:'Không giới hạn' });
  const timed = field('Thời gian (phút)', minutes, 'Bài thi tự nộp khi hết thời gian, kể cả khi bạn mở lại trang sau hạn.');
  timed.hidden = true;
  mode.addEventListener('change', () => { timed.hidden = mode.value !== 'exam'; });
  const form = h('form', { class:'stack', onSubmit:formHandler(ctx, async fields => {
    await ctx.startQuiz(quiz.id, {
      mode:fields.get('mode'), minutes:fields.get('minutes') ? Number(fields.get('minutes')) : null,
      shuffleQuestions:fields.has('shuffleQuestions'), shuffleOptions:fields.has('shuffleOptions'),
    });
  }) },
  field('Chế độ', mode), timed,
  h('p', { class:'muted' }, 'Luyện tập hiện đáp án sau khi xác nhận từng câu. Thi thử hiện đáp án sau khi nộp.'),
  h('label', { class:'inline' }, h('input', { type:'checkbox', name:'shuffleQuestions', checked:true }), 'Xáo trộn câu hỏi'),
  h('label', { class:'inline' }, h('input', { type:'checkbox', name:'shuffleOptions', checked:true }), 'Xáo trộn phương án'),
  formActions(ctx, 'Bắt đầu làm bài'));
  ctx.openDialog('Bắt đầu quiz', quiz.title, active ? h('div', { class:'stack' },
    h('p', {}, 'Bạn có một phiên đang làm cho quiz này.'),
    button('Tiếp tục', () => { ctx.closeDialog(); ctx.navigate('run', { id:active.id }); }, 'primary')) : form);
}
