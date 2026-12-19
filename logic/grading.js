const numericInput = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i;

export function normalizeAnswer(question, value) {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return null;

  if (question.type === 'numeric') {
    if (typeof value === 'string' && numericInput.test(value.trim())) {
      value = Number(value.trim().replace(',', '.'));
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error('Nhập một số hữu hạn. Dùng dấu phẩy hoặc dấu chấm thập phân và bỏ đơn vị.');
    }
    return value;
  }

  const optionIds = question.options.map(option => option.id);
  if (question.type === 'multiple_choice') {
    if (!Array.isArray(value) || new Set(value).size !== value.length || value.some(id => !optionIds.includes(id))) {
      throw new Error('Chọn các phương án hợp lệ của câu hỏi.');
    }
    return value.length ? optionIds.filter(id => value.includes(id)) : null;
  }
  if (!optionIds.includes(value)) throw new Error('Chọn một phương án hợp lệ của câu hỏi.');
  return value;
}

function withinTolerance(answer, expected, tolerance) {
  if (tolerance === 0) return answer === expected;
  const distance = Math.abs(answer - expected);
  if (!Number.isFinite(distance)) return false;
  const rounding = Math.min(tolerance * 1e-9, Number.EPSILON * Math.max(Math.abs(answer), Math.abs(expected), tolerance) * 2);
  return distance <= tolerance + rounding;
}

export function gradeQuestion(question, value) {
  const answer = normalizeAnswer(question, value);
  if (answer === null) return { status: 'skipped', answer, earnedPoints: 0, maxPoints: question.points };

  const expected = question.correct_answers;
  let correct;
  switch (question.type) {
    case 'numeric':
      correct = withinTolerance(answer, expected[0], question.tolerance);
      break;
    case 'multiple_choice':
      correct = answer.length === expected.length && answer.every(id => expected.includes(id));
      break;
    default:
      correct = answer === expected[0];
  }
  return { status: correct ? 'correct' : 'incorrect', answer, earnedPoints: correct ? question.points : 0, maxPoints: question.points };
}

export function gradeAttempt(session, items, completedAt, reason = 'submitted') {
  const byKey = new Map(items.map(item => [item.key, item]));
  const confirmed = new Set(session.confirmed);
  const flagged = new Set(session.flagged);
  const totals = { earnedPoints: 0, maxPoints: 0, correct: 0, incorrect: 0, skipped: 0 };
  const recordedAnswers = [];
  const details = session.questionOrder.map(key => {
    const item = byKey.get(key);
    if (!item) throw new Error('Không tìm thấy câu hỏi của phiên làm bài.');
    const answered = Object.hasOwn(session.answers, key) && (session.mode === 'exam' || confirmed.has(key));
    const result = gradeQuestion(item.question, answered ? session.answers[key] : null);
    totals[result.status]++;
    totals.earnedPoints += result.earnedPoints;
    totals.maxPoints += result.maxPoints;
    if (result.answer !== null) recordedAnswers.push([key, result.answer]);
    return {
      ...item,
      questionId: item.question.question_id,
      topic: item.question.topic,
      flagged: flagged.has(key),
      optionOrder: session.optionOrder[key],
      ...result
    };
  });

  const { id, kind, quizId, version, semesterId, subjectId, chapterId, title, mode, startedAt, questionOrder, optionOrder } = session;
  const durationMs = Math.min(session.activeMs, Math.max(0, completedAt - startedAt));
  const score = totals.maxPoints ? totals.earnedPoints / totals.maxPoints * 10 : 0;
  const attempt = {
    id, kind, quizId, version, semesterId, subjectId, chapterId, title, mode,
    startedAt, completedAt, durationMs, questionOrder, optionOrder, reason,
    answers: Object.fromEntries(recordedAnswers), flagged: session.flagged, score, ...totals, details
  };
  if (session.activeByDay) {
    let remaining = durationMs;
    attempt.activeByDay = {};
    for (const day of Object.keys(session.activeByDay).sort()) {
      const credited = Math.min(remaining, session.activeByDay[day]);
      if (credited > 0) attempt.activeByDay[day] = credited;
      remaining -= credited;
    }
  }
  return attempt;
}
