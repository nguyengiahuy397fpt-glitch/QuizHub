import { calendarDaysAfter } from './calendar.js';
import { chronological, groupBy, percent, questionKey, topicKey } from './evidence.js';

export function buildNotebook(attempts, includesDetail) {
  const rows = new Map();
  for (const attempt of attempts.slice().sort(chronological)) {
    for (const detail of attempt.details) {
      if (!includesDetail(detail)) continue;
      const id = questionKey(detail, true);
      const previous = rows.get(id);
      if (detail.status === 'incorrect') {
        rows.set(id, {
          id, quizId: detail.quizId, version: detail.version, questionId: detail.questionId,
          subjectId: detail.subjectId, chapterId: detail.chapterId, topic: detail.topic,
          question: detail.question, answer: detail.answer, wrongCount: (previous?.wrongCount ?? 0) + 1,
          correctAfter: 0, lastWrongAt: attempt.completedAt, needsReview: true, flagged: detail.flagged,
        });
      } else if (previous && detail.status === 'correct') {
        previous.correctAfter++;
        previous.flagged = detail.flagged;
        previous.needsReview = detail.flagged;
      } else if (previous && detail.flagged) {
        previous.flagged = true;
        previous.needsReview = true;
      }
    }
  }
  return [...rows.values()].sort((a, b) =>
    Number(b.needsReview) - Number(a.needsReview) || b.lastWrongAt - a.lastWrongAt ||
    b.wrongCount - a.wrongCount || a.id.localeCompare(b.id));
}

export function quizSchedule(attempts, { intervals, lowScore }) {
  let dueAt = null;
  let step = 0;
  let version = null;
  for (const attempt of attempts.slice().sort(chronological)) {
    if (dueAt === null || version !== attempt.version || attempt.score < lowScore) {
      step = 0;
    } else if (attempt.completedAt >= dueAt) {
      step = Math.min(step + 1, intervals.length - 1);
    } else {
      continue;
    }
    version = attempt.version;
    dueAt = calendarDaysAfter(attempt.completedAt, intervals[step]);
  }
  return { dueAt, step };
}

export function quizProgress(session) {
  const total = session.questionOrder.length;
  const answered = session.mode === 'practice' ? session.confirmed.length : Object.keys(session.answers).length;
  return { total, answered, rate: percent(answered, total) };
}

function reviewObservations(attempts, includesDetail) {
  const flags = new Map();
  const mostRecent = new Map();
  for (const attempt of attempts.slice().sort(chronological)) {
    for (const detail of attempt.details) {
      if (!includesDetail(detail)) continue;
      const questionId = questionKey(detail, true);
      if (detail.flagged) flags.set(questionId, detail.quizId);
      else if (detail.status !== 'skipped') flags.delete(questionId);
      if (detail.status !== 'skipped') {
        const key = topicKey(detail.chapterId, detail.topic);
        mostRecent.set(key, { detail, at: attempt.completedAt });
      }
    }
  }
  return { flaggedQuizIds: new Set(flags.values()), topics: mostRecent };
}

export function buildReview({ quizzes, sessions, bankAttempts, attempts, notebook, includesDetail }, settings, now) {
  const histories = groupBy(bankAttempts, row => row.quizId);
  const active = new Map(sessions.filter(row => row.kind === 'quiz').map(row => [row.quizId, row]));
  const pending = notebook.filter(item => item.needsReview);
  const mistakesByQuiz = groupBy(pending, item => item.quizId);
  const mistakesByTopic = groupBy(pending, item => topicKey(item.chapterId, item.topic));
  const { flaggedQuizIds, topics } = reviewObservations(attempts, includesDetail);
  const staleAt = calendarDaysAfter(now, -settings.intervals.at(-1));
  const managed = new Set(quizzes.map(quiz => quiz.id));
  const schedules = new Map();
  const reviewQuizIds = new Set();
  const recommendations = [];

  for (const quiz of quizzes) {
    const history = histories.get(quiz.id) ?? [];
    const latest = history.reduce((max, row) => !max || chronological(row, max) > 0 ? row : max, null);
    const schedule = quizSchedule(history, settings);
    if (latest) schedules.set(quiz.id, schedule);
    const due = schedule.dueAt !== null && schedule.dueAt <= now;
    const low = latest && latest.score < settings.lowScore;
    const marked = flaggedQuizIds.has(quiz.id);
    const mistakeCount = mistakesByQuiz.get(quiz.id)?.length ?? 0;
    const updated = latest && latest.version !== quiz.latestVersion;
    if (due || low || marked || mistakeCount || updated) reviewQuizIds.add(quiz.id);

    const session = active.get(quiz.id);
    const reasons = [];
    if (session) {
      const progress = quizProgress(session);
      reasons.push('Bài đang làm · ' + progress.answered + '/' + progress.total + ' câu đã trả lời');
    }
    if (due) reasons.push('Đã đến hạn ôn theo lịch giãn cách');
    if (low) reasons.push('Điểm gần nhất dưới ngưỡng ôn tập');
    if (mistakeCount) reasons.push(mistakeCount + ' câu sai chưa khắc phục');
    if (marked) reasons.push('Có câu đã đánh dấu cần ôn');
    if (updated) reasons.push('Có phiên bản mới của quiz');
    if (!latest && !session) reasons.push('Chưa bắt đầu');
    if (!reasons.length && schedule.dueAt !== null) reasons.push('Đã có lịch ôn tiếp theo');
    const priority = session ? 0 : due ? 1 : low ? 3 : mistakeCount || marked || updated ? 4 : !latest ? 5 : 7;
    recommendations.push({
      id: quiz.id, title: quiz.title, quizId: quiz.id, subjectId: quiz.subjectId, chapterId: quiz.chapterId,
      kind: 'quiz', reasons, priority, dueAt: schedule.dueAt, due,
      ...(session && { sessionId: session.id }),
    });
  }

  for (const session of sessions.filter(row => row.kind === 'mistakes')) {
    const progress = quizProgress(session);
    recommendations.push({
      id: session.id, kind: 'session', title: session.title, sessionId: session.id,
      subjectId: session.subjectId, chapterId: session.chapterId, priority: 0, dueAt: null,
      reasons: ['Bài luyện câu sai đang làm · ' + progress.answered + '/' + progress.total + ' câu đã trả lời'],
    });
  }

  for (const [id, { detail, at }] of topics) {
    if (!managed.has(detail.quizId)) continue;
    const errors = (mistakesByTopic.get(id) ?? []).filter(row => managed.has(row.quizId));
    const wrongCount = errors.reduce((sum, row) => sum + row.wrongCount, 0);
    const stale = at <= staleAt;
    if (wrongCount < 2 && !stale) continue;
    const reasons = [];
    if (wrongCount >= 2) reasons.push('Ghi nhận ' + wrongCount + ' lượt sai ở chủ đề này');
    if (stale) reasons.push('Chủ đề chưa được ôn trong ' + settings.intervals.at(-1) + ' ngày');
    recommendations.push({
      id, kind: 'topic', title: detail.topic, topic: detail.topic, subjectId: detail.subjectId,
      chapterId: detail.chapterId, studyQuizId: detail.quizId, hasMistakes: errors.length > 0,
      priority: wrongCount >= 2 ? 2 : 6, dueAt: null, reasons,
    });
  }

  recommendations.sort((a, b) => a.priority - b.priority ||
    (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || a.title.localeCompare(b.title, 'vi') || a.id.localeCompare(b.id));
  return { recommendations, reviewQuizIds: [...reviewQuizIds], schedules };
}
