import { MODE_NAMES } from '../config.js';
import { gradeQuestion, normalizeAnswer } from '../logic/grading.js';
import { badge, button, dateLabel, durationLabel, empty, field, h, heading, input, numberLabel, optionLabel, preciseNumber, table } from './dom.js';
import { quizText } from './math.js';

const TYPES = { single_choice:'Một đáp án', multiple_choice:'Nhiều đáp án', true_false:'Đúng / sai', numeric:'Nhập số' };
const STATUS = { correct:'Đúng', incorrect:'Sai', skipped:'Bỏ qua' };

function correctChoice(question, key) {
  return question.correct_answers.includes(key);
}

function correctLabel(question) {
  const answer = question.type === 'multiple_choice' ? question.correct_answers : question.correct_answers[0];
  return optionLabel(question, answer);
}

function feedback(question, answer) {
  const grade = gradeQuestion(question, answer);
  return h('div', { class:['answer-feedback', 'answer-feedback-' + grade.status], role:'status' },
    h('strong', {}, grade.status === 'correct' ? 'Chính xác' : 'Chưa chính xác'),
    h('p', {}, 'Đáp án đúng · ', quizText(correctLabel(question))),
    question.explanation && quizText(question.explanation, 'p'),
    question.source_reference && h('small', { class:'muted' }, 'Nguồn · ', question.source_reference));
}

function questionControl(ctx, session, item, locked, updateValidity) {
  const question = item.question;
  const selected = Object.hasOwn(session.answers, item.key) ? session.answers[item.key] : null;
  const persist = answer => ctx.sessionAction({ type:'answer', questionId:item.key, answer }, false);

  if (question.type === 'numeric') {
    const error = h('span', { class:'form-error', 'aria-live':'polite' });
    const control = input({
      id:'numeric-answer', inputmode:'decimal', type:'text', autocomplete:'off', maxlength:100, value:selected ?? '', disabled:locked,
      'aria-label':'Giá trị số', placeholder:'Ví dụ 12,5',
    });
    let saved = selected;
    let current = selected;
    control.addEventListener('input', () => {
      try {
        current = normalizeAnswer(question, control.value);
        error.textContent = '';
        control.removeAttribute('aria-invalid');
      } catch (e) {
        current = null;
        error.textContent = e.message;
        control.setAttribute('aria-invalid', 'true');
      }
      updateValidity(current !== null);
      if (current !== saved) {
        saved = current;
        void persist(current);
      }
    });
    return {
      value:() => current,
      content:h('div', { class:'numeric-answer stack' },
        field(question.unit ? 'Giá trị (' + question.unit + ')' : 'Đáp án số', control,
          'Dùng dấu phẩy hoặc dấu chấm thập phân. Sai số cho phép ' + preciseNumber(question.tolerance) + (question.unit ? ' ' + question.unit : '') + '.'),
        error),
    };
  }

  const multi = question.type === 'multiple_choice';
  const controls = [];
  function value() {
    const checked = controls.filter(control => control.checked).map(control => control.value);
    return multi ? checked : checked[0] ?? null;
  }
  const rows = session.optionOrder[item.key].map((id, index) => {
    const option = question.options.find(option => option.id === id);
    const picked = multi ? selected?.includes(id) : selected === id;
    const correct = locked && correctChoice(question, id);
    const wrong = locked && picked && !correct;
    const control = h('input', {
      type:multi ? 'checkbox' : 'radio', name:'quiz-choice', value:id, checked:picked, disabled:locked,
      onChange:() => {
        const current = value();
        updateValidity(multi ? current.length > 0 : current !== null);
        void persist(current);
      },
    });
    controls.push(control);
    return h('label', { class:['answer-option', correct && 'is-correct', wrong && 'is-wrong'] },
      control, h('span', { class:'choice-letter', 'aria-hidden':'true' }, String.fromCharCode(65 + index)),
      quizText(option.text), correct && h('span', { class:'answer-label' }, 'Đáp án đúng'), wrong && h('span', { class:'answer-label' }, 'Bạn đã chọn'));
  });
  return { value, content:h('fieldset', { class:'choice-grid', 'aria-label':TYPES[question.type] }, rows) };
}

export function runView(ctx, run) {
  const { session, items } = run;
  if (!session || !items.length) return empty('Không tìm thấy phiên làm bài', '', button('Đang làm', () => ctx.navigate('active')));
  const total = items.length;
  const item = items[session.cursor];
  const practice = session.mode === 'practice';
  const locked = practice && session.confirmed.includes(item.key);
  const flagged = session.flagged.includes(item.key);
  const answeredKeys = new Set(practice ? session.confirmed : Object.keys(session.answers));
  const answered = answeredKeys.size;
  const remaining = total - answered;
  const atEnd = session.cursor === total - 1;
  const label = h('span', { id:'run-progress-label', class:'muted', 'aria-live':'polite' }, answered + ' / ' + total + ' câu đã trả lời');
  const bar = h('progress', { class:'progress-track', id:'run-progress', max:total, value:answered, 'aria-label':'Số câu đã trả lời', 'aria-valuetext':answered + ' trên ' + total + ' câu' });
  const missingLabel = h('p', { id:'run-missing-label', class:'muted' }, remaining ? remaining + ' câu chưa trả lời' : 'Đã trả lời tất cả câu');
  const clock = session.deadlineAt !== null ? h('span', { id:'quiz-timer', class:'timer', role:'timer' }, clockText(session.deadlineAt - Date.now())) : null;
  const move = index => ctx.sessionAction({ type:'navigate', index }, true);
  const submit = () => ctx.requestSubmit();
  let verify;
  const control = questionControl(ctx, session, item, locked, valid => { if (verify) verify.disabled = !valid; });
  if (practice && !locked) {
    verify = button('Xác nhận đáp án', () => ctx.sessionAction({ type:'confirm', questionId:item.key, answer:control.value() }, true),
      'primary', { disabled:!Object.hasOwn(session.answers, item.key) });
  }
  const buttons = h('div', { class:'run-actions form-actions' },
    button('Câu trước', () => move(session.cursor - 1), 'ghost', { disabled:session.cursor === 0 }),
    practice && !locked && !atEnd && button('Bỏ qua và tiếp', () => move(session.cursor + 1), 'secondary'),
    verify,
    (!practice || locked) && !atEnd && button('Câu tiếp theo', () => move(session.cursor + 1), 'primary'),
    atEnd && button('Nộp bài', submit, locked || !practice ? 'primary' : 'secondary'));
  const earned = practice ? items.reduce((sum, row) => sum + (answeredKeys.has(row.key) ? gradeQuestion(row.question, session.answers[row.key]).earnedPoints : 0), 0) : 0;
  const questionPanel = h('section', { class:'panel question-card stack' },
    h('div', { class:'heading-row' }, h('div', { class:'pill-list' }, badge('Câu ' + (session.cursor + 1) + ' / ' + total), badge(TYPES[item.question.type])),
      button(flagged ? 'Đã đánh dấu' : 'Đánh dấu ôn', () => ctx.sessionAction({ type:'flag', questionId:item.key }, true), 'ghost', { 'aria-pressed':flagged })),
    quizText(item.question.question, 'h2', { class:'quiz-text question-prompt', tabindex:'-1', id:'question-prompt' }),
    control.content, locked && feedback(item.question, session.answers[item.key]),
    h('footer', { class:'heading-row run-footer' },
      practice && h('span', { class:'muted' }, 'Điểm hiện tại · ' + numberLabel(earned) + ' / ' + numberLabel(items.reduce((sum, row) => sum + row.question.points, 0))),
      buttons));
  const navigation = !practice && h('aside', { class:'panel padded stack question-map', 'aria-label':'Điều hướng câu hỏi' },
    h('div', { class:'heading-row' }, h('h2', {}, 'Câu hỏi'), badge(total + ' câu')),
    missingLabel,
    h('div', { class:'question-numbers' }, items.map((row, index) => {
      const known = answeredKeys.has(row.key), tagged = session.flagged.includes(row.key);
      return button(String(index + 1), () => move(index), 'secondary', {
        id:'jump-question-' + index, class:['btn', 'question-jump', known && 'is-answered', tagged && 'is-flagged'],
        'aria-current':index === session.cursor ? 'step' : null,
        'aria-label':'Câu ' + (index + 1) + (known ? ', đã trả lời' : ', chưa trả lời') + (tagged ? ', đã đánh dấu' : ''),
      });
    })), button('Nộp bài', submit, 'primary'));
  return h('div', { class:'stack run-page' },
    h('a', { href:'#active', class:'back-link' }, '‹ Về danh sách đang làm'),
    heading(session.title, MODE_NAMES[session.mode] + ' · ' + (session.kind === 'mistakes' ? 'Luyện câu sai' : 'Phiên bản ' + session.version), clock),
    h('div', { class:'run-progress-group' }, label, bar),
    h('div', { class:['session-layout', practice && 'session-practice'] }, questionPanel, navigation));
}

export function refreshRunProgress(run) {
  const { session } = run;
  const total = session.questionOrder.length;
  const answered = session.mode === 'practice' ? session.confirmed.length : Object.keys(session.answers).length;
  const label = document.getElementById('run-progress-label');
  const progress = document.getElementById('run-progress');
  const missing = document.getElementById('run-missing-label');
  if (label) label.textContent = answered + ' / ' + total + ' câu đã trả lời';
  if (progress) {
    progress.value = answered;
    progress.setAttribute('aria-valuetext', answered + ' trên ' + total + ' câu');
  }
  if (missing) missing.textContent = total - answered ? (total - answered) + ' câu chưa trả lời' : 'Đã trả lời tất cả câu';
  session.questionOrder.forEach((key, index) => {
    const jump = document.getElementById('jump-question-' + index);
    if (!jump) return;
    const answered = Object.hasOwn(session.answers, key);
    jump.classList.toggle('is-answered', answered);
    jump.setAttribute('aria-label', 'Câu ' + (index + 1) + (answered ? ', đã trả lời' : ', chưa trả lời') +
      (session.flagged.includes(key) ? ', đã đánh dấu' : ''));
  });
}

export function clockText(remaining) {
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const format = value => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  return (hours ? format(hours) + ':' : '') + format(Math.floor(seconds / 60) % 60) + ':' + format(seconds % 60);
}

export function activeView(ctx) {
  const sessions = ctx.scope.sessions.slice().sort((a, b) => b.startedAt - a.startedAt);
  return h('div', { class:'stack' },
    heading('Đang làm', 'Tiếp tục từ vị trí và đáp án đã lưu.'),
    ctx.filterBar,
    sessions.length ? h('section', { class:'panel padded' }, table(['Bài làm', 'Chế độ', 'Đã trả lời', 'Bắt đầu', ''],
      sessions.map(session => [
        h('div', {}, session.title, session.kind === 'mistakes' && h('small', { class:'muted block' }, 'Ôn câu sai')),
        MODE_NAMES[session.mode],
        (session.mode === 'practice' ? session.confirmed.length : Object.keys(session.answers).length) + ' / ' + session.questionOrder.length,
        dateLabel(session.startedAt, true), button('Tiếp tục', () => ctx.action('resume', session.id), 'primary'),
      ]))) : empty('Chưa có bài đang làm', 'Các bài chưa nộp sẽ được lưu ở đây.', button('Mở ngân hàng quiz', () => ctx.navigate('bank'))));
}

export function historyView(ctx) {
  const rows = ctx.scope.attempts.filter(attempt => !ctx.query.quizId || attempt.quizId === ctx.query.quizId)
    .sort((a, b) => b.completedAt - a.completedAt);
  const quiz = ctx.data.quizzes.find(quiz => quiz.id === ctx.query.quizId);
  return h('div', { class:'stack' },
    heading('Lịch sử làm bài', quiz ? 'Đang xem · ' + quiz.title : 'Xem kết quả đã lưu và so sánh các lần làm.'),
    ctx.filterBar,
    quiz && button('Xóa bộ lọc quiz', () => ctx.navigate('history', ctx.filters), 'ghost'),
    rows.length ? h('section', { class:'panel padded' }, table(['Quiz', 'Đã nộp', 'Chế độ', 'Điểm / 10', 'Đúng / sai / bỏ qua', ''],
      rows.map(attempt => [
        h('div', {}, attempt.title, h('small', { class:'muted block' }, attempt.kind === 'mistakes' ? 'Ôn câu sai' : 'Phiên bản ' + attempt.version)),
        dateLabel(attempt.completedAt, true), MODE_NAMES[attempt.mode], numberLabel(attempt.score),
        attempt.correct + ' / ' + attempt.incorrect + ' / ' + attempt.skipped,
        button('Xem kết quả', () => ctx.action('result', attempt.id), 'ghost'),
      ]))) : empty('Chưa có lượt làm trong phạm vi này', 'Các bài đã nộp sẽ xuất hiện trong lịch sử.'));
}

function summaryStat(label, value) {
  return h('div', { class:'panel padded summary-stat' }, h('span', { class:'muted' }, label), h('strong', {}, value));
}

function detailCard(detail, index) {
  const { question } = detail;
  return h('details', { class:'panel padded result-question' },
    h('summary', {}, h('span', {}, 'Câu ' + (index + 1) + ' · ' + question.topic), badge(STATUS[detail.status], detail.status === 'correct' ? 'positive' : detail.status === 'incorrect' ? 'danger' : '')),
    h('div', { class:'stack result-answer' },
      quizText(question.question, 'p'),
      detail.optionOrder.length > 0 && h('ol', { type:'A', class:'result-options' }, detail.optionOrder.map(id =>
        h('li', {}, quizText(question.options.find(option => option.id === id).text)))),
      h('p', {}, 'Bạn trả lời · ', quizText(optionLabel(question, detail.answer))),
      h('p', {}, 'Đáp án đúng · ', quizText(correctLabel(question))),
      h('p', { class:'muted' }, 'Điểm · ' + numberLabel(detail.earnedPoints) + ' / ' + numberLabel(detail.maxPoints)),
      question.explanation && quizText(question.explanation, 'p'),
      question.source_reference && h('small', { class:'muted' }, 'Nguồn · ' + question.source_reference),
      detail.flagged && badge('Đã đánh dấu ôn')));
}

export function resultView(ctx, attempt) {
  if (!attempt) return empty('Không tìm thấy kết quả', '', button('Xem lịch sử', () => ctx.navigate('history')));
  const total = attempt.correct + attempt.incorrect + attempt.skipped;
  const earlier = attempt.kind === 'quiz' ? ctx.data.attempts.filter(row => row.quizId === attempt.quizId && row.kind === 'quiz' && row.id !== attempt.id) : [];
  const compatible = earlier.filter(row => row.version === attempt.version && row.completedAt <= attempt.completedAt)
    .sort((a, b) => b.completedAt - a.completedAt);
  const best = attempt.kind === 'quiz' ? earlier.reduce((score, row) => Math.max(score, row.score), attempt.score) : null;
  const delta = compatible.length ? attempt.score - compatible[0].score : null;
  const improvement = compatible.length ? attempt.score - compatible.at(-1).score : null;
  const topics = new Map();
  for (const detail of attempt.details) {
    const topic = detail.question.topic;
    const stats = topics.get(topic) ?? { correct:0, total:0, earned:0, max:0, review:false };
    stats.correct += Number(detail.status === 'correct');
    stats.total++;
    stats.earned += detail.earnedPoints;
    stats.max += detail.maxPoints;
    stats.review ||= detail.status !== 'correct' || detail.flagged;
    topics.set(topic, stats);
  }
  const quiz = ctx.data.quizzes.find(row => row.id === attempt.quizId);
  const subject = quiz && ctx.data.subjects.find(row => row.id === quiz.subjectId);
  const inReview = [...topics].filter(([, stats]) => stats.review).map(([topic]) => topic);
  return h('div', { class:'stack result-page' },
    h('a', { href:'#history', class:'back-link' }, '‹ Lịch sử làm bài'),
    heading(attempt.title, dateLabel(attempt.completedAt, true) + ' · ' + MODE_NAMES[attempt.mode] +
      (attempt.reason === 'time-limit' ? ' · Tự nộp khi hết giờ' : '') +
      (attempt.version ? ' · Phiên bản ' + attempt.version : ''),
    quiz && !quiz.deleted && !quiz.archived && !subject?.archived && button('Làm lại', () => ctx.action('start', quiz.id), 'primary')),
    h('div', { class:'result-grid' },
      summaryStat('Điểm / 10', numberLabel(attempt.score)),
      summaryStat('Tỷ lệ đúng', numberLabel(100 * attempt.correct / total) + '%'),
      summaryStat('Đúng / sai / bỏ qua', attempt.correct + ' / ' + attempt.incorrect + ' / ' + attempt.skipped),
      summaryStat('Thời gian hoạt động', durationLabel(attempt.durationMs))),
    attempt.kind === 'quiz' && h('section', { class:'panel padded stack' },
      h('h2', {}, 'So sánh lượt làm'),
      h('div', { class:'pill-list' }, badge('Điểm cao nhất · ' + numberLabel(best)),
        badge('So với lần trước cùng phiên bản · ' + (delta === null ? '—' : (delta > 0 ? '+' : '') + numberLabel(delta))),
        badge('So với lần đầu cùng phiên bản · ' + (improvement === null ? '—' : (improvement > 0 ? '+' : '') + numberLabel(improvement))))),
    h('section', { class:'panel padded stack' },
      h('h2', {}, 'Kết quả theo chủ đề'),
      table(['Chủ đề', 'Câu đúng', 'Điểm', 'Ôn tập'],
        [...topics].map(([topic, stats]) => [topic, stats.correct + ' / ' + stats.total,
          numberLabel(stats.earned) + ' / ' + numberLabel(stats.max), stats.review ? badge('Nên ôn', 'warning') : '—'])),
      inReview.length > 0 && h('div', { class:'heading-row' }, h('p', { class:'muted' }, 'Nên ôn · ' + inReview.join(', ')),
        button('Mở sổ tay câu sai', () => ctx.navigate('mistakes', { subjectId:attempt.subjectId ?? '', chapterId:attempt.chapterId ?? '' })))),
    h('section', { class:'stack' }, h('h2', {}, 'Chi tiết từng câu'), attempt.details.map(detailCard)));
}
