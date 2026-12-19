import { versionKey } from './catalog.js';
import { gradeAttempt, normalizeAnswer } from './grading.js';

const activityKey = 'activity-lease';
const activityWindowMs = 6_000;
const runStores = ['versions', 'sessions', 'attempts', 'settings'];

function shuffled(values, random) {
  const order = values.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function makeSession(meta, items, { mode = 'practice', minutes = null, shuffleQuestions = false, shuffleOptions = false, now = Date.now(), random = Math.random } = {}) {
  if (!['practice', 'exam'].includes(mode)) throw new Error('Chế độ làm bài không hợp lệ.');
  if (!items.length) throw new Error('Quiz chưa có câu hỏi.');
  let deadlineAt = null;
  if (mode === 'exam' && minutes !== null && minutes !== '') {
    const limit = Number(minutes);
    if (!Number.isInteger(limit) || limit < 1 || limit > 1_440) throw new Error('Thời gian thi phải từ 1 đến 1.440 phút.');
    deadlineAt = now + limit * 60_000;
  }

  const keys = items.map(item => item.key);
  const optionOrder = Object.fromEntries(items.map(item => {
    const options = item.question.options.map(option => option.id);
    return [item.key, shuffleOptions ? shuffled(options, random) : options];
  }));
  return {
    id: crypto.randomUUID(), ...meta, mode, startedAt: now, deadlineAt,
    questionOrder: shuffleQuestions ? shuffled(keys, random) : keys,
    optionOrder, answers: {}, confirmed: [], flagged: [], cursor: 0, activeMs: 0, activeByDay: {}
  };
}

function quizItems(meta, data) {
  const { quizId, version, subjectId, chapterId } = meta;
  return data.questions.map(question => ({ key: question.question_id, quizId, version, subjectId, chapterId, question }));
}

async function sessionItems(tx, session) {
  let items = session.items;
  if (session.kind === 'quiz') {
    const record = await tx.get('versions', versionKey(session.quizId, session.version));
    if (!record) throw new Error('Phiên bản dùng trong bài làm không còn tồn tại.');
    items = quizItems(session, record.data);
  }
  const byKey = new Map(items.map(item => [item.key, item]));
  return session.questionOrder.map(key => {
    const item = byKey.get(key);
    if (!item) throw new Error('Không tìm thấy câu hỏi đã lưu của phiên làm bài.');
    return item;
  });
}

function expired(session, now) {
  return session.deadlineAt !== null && now >= session.deadlineAt;
}

async function finish(tx, session, items, completedAt, reason) {
  const prior = await tx.get('attempts', session.id);
  const attempt = prior ?? gradeAttempt(session, items, Math.max(completedAt, session.startedAt), reason);
  if (!prior) await tx.add('attempts', attempt);
  await tx.delete('sessions', session.id);
  const lease = await tx.get('settings', activityKey);
  if (lease?.sessionId === session.id) await tx.delete('settings', activityKey);
  return attempt;
}

export async function deleteQuiz(db, quizId) {
  return db.transact(['quizzes', ...runStores], 'readwrite', async tx => {
    const quiz = await tx.get('quizzes', quizId);
    if (!quiz || quiz.deleted) return;
    const [sessions, attempts, lease] = await Promise.all([
      tx.getAll('sessions'), tx.getAll('attempts'), tx.get('settings', activityKey)
    ]);
    const drafts = sessions.filter(session => session.kind === 'quiz' && session.quizId === quizId);
    await Promise.all(drafts.map(session => tx.delete('sessions', session.id)));
    if (drafts.some(session => session.id === lease?.sessionId)) await tx.delete('settings', activityKey);

    const hasHistory = attempts.some(attempt => attempt.quizId === quizId ||
      (attempt.kind === 'mistakes' && attempt.details.some(detail => detail.quizId === quizId)));
    const hasReview = sessions.some(session => session.kind === 'mistakes' && session.items.some(item => item.quizId === quizId));
    if (hasHistory || hasReview) {
      // Saved results and mistake-review sessions still reference immutable versions.
      await tx.put('quizzes', { ...quiz, deleted: true });
      return;
    }
    const versions = await tx.indexAll('versions', 'byQuiz', quizId);
    await Promise.all([tx.delete('quizzes', quizId), ...versions.map(version => tx.delete('versions', version.id))]);
  });
}

export async function startQuiz(db, quizId, options = {}) {
  const now = options.now ?? Date.now();
  return db.transact(['quizzes', 'subjects', ...runStores], 'readwrite', async tx => {
    const [quiz, sessions] = await Promise.all([tx.get('quizzes', quizId), tx.getAll('sessions')]);
    if (!quiz || quiz.deleted) throw new Error('Quiz không còn tồn tại.');
    const existing = sessions.find(session => session.kind === 'quiz' && session.quizId === quizId);
    if (existing) {
      if (!expired(existing, now)) return existing;
      const items = await sessionItems(tx, existing);
      await finish(tx, existing, items, existing.deadlineAt, 'time-limit');
    }

    const version = options.version ?? quiz.latestVersion;
    const [record, subject] = await Promise.all([
      tx.get('versions', versionKey(quiz.id, version)), tx.get('subjects', quiz.subjectId)
    ]);
    if (!subject || !record) throw new Error('Thiếu môn học hoặc phiên bản của quiz.');
    if (quiz.archived || subject.archived) throw new Error('Bỏ lưu trữ quiz và môn học trước khi bắt đầu lượt mới.');
    const meta = {
      kind: 'quiz', quizId: quiz.id, version, semesterId: subject.semesterId,
      subjectId: subject.id, chapterId: quiz.chapterId, title: record.data.title
    };
    const session = makeSession(meta, quizItems(meta, record.data), { ...options, now });
    await tx.add('sessions', session);
    return session;
  });
}

function oneValue(values) {
  return values.every(value => value === values[0]) ? values[0] : null;
}

export async function startMistakes(db, selection, options = {}) {
  if (!Array.isArray(selection) || !selection.length) throw new Error('Chọn ít nhất một câu để luyện lại.');
  return db.transact(['quizzes', 'subjects', 'versions', 'sessions'], 'readwrite', async tx => {
    const quizIds = [...new Set(selection.map(item => item.quizId))];
    const versionIds = [...new Set(selection.map(item => versionKey(item.quizId, item.version)))];
    const [quizzes, versions] = await Promise.all([
      Promise.all(quizIds.map(id => tx.get('quizzes', id))), Promise.all(versionIds.map(id => tx.get('versions', id)))
    ]);
    if (quizzes.some(quiz => !quiz) || versions.some(version => !version)) throw new Error('Có câu sai thiếu phiên bản quiz gốc.');
    const quizRecords = new Map(quizzes.map(quiz => [quiz.id, quiz]));
    const questionMaps = new Map(versions.map(version => [version.id, new Map(version.data.questions.map(question => [question.question_id, question]))]));
    const unique = new Map();
    for (const source of selection) {
      const { quizId, version } = source;
      const questionId = source.questionId ?? source.question?.question_id;
      const question = questionMaps.get(versionKey(quizId, version)).get(questionId);
      if (!question) throw new Error('Không tìm thấy câu hỏi gốc để luyện lại.');
      const { subjectId, chapterId } = quizRecords.get(quizId);
      const key = JSON.stringify([quizId, version, questionId]);
      unique.set(key, { key, quizId, version, subjectId, chapterId, question });
    }
    const items = [...unique.values()];
    const subjectIds = [...new Set(items.map(item => item.subjectId))];
    const subjects = await Promise.all(subjectIds.map(id => tx.get('subjects', id)));
    if (subjects.some(subject => !subject)) throw new Error('Có câu sai thiếu môn học gốc.');
    const semesterId = oneValue(subjects.map(subject => subject.semesterId));
    if (!semesterId) throw new Error('Tạo một phiên luyện câu sai cho từng học kỳ.');
    const meta = {
      kind: 'mistakes', quizId: null, version: null, semesterId,
      subjectId: oneValue(items.map(item => item.subjectId)), chapterId: oneValue(items.map(item => item.chapterId)),
      title: options.title?.trim().slice(0, 180) || 'Luyện câu sai', items
    };
    const session = makeSession(meta, items, { ...options, mode: 'practice' });
    await tx.add('sessions', session);
    return session;
  });
}

export async function getRun(db, id, options = {}) {
  return updateSession(db, id, null, options);
}

function addActivity(session, from, to) {
  if (from >= to) return;
  session.activeMs += to - from;
  if (!session.activeByDay) return;

  // Each accepted interval is at most six seconds and can cross local midnight.
  for (let cursor = from; cursor < to;) {
    const date = new Date(cursor);
    const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
    const end = Math.min(to, date.setHours(24, 0, 0, 0));
    session.activeByDay[day] = (session.activeByDay[day] ?? 0) + end - cursor;
    cursor = end;
  }
}

async function touchActivity(tx, session, owner, now, release) {
  if (!owner) return;
  const lease = await tx.get('settings', activityKey);
  const gap = lease ? now - lease.lastAt : Infinity;
  const heldHere = lease?.owner === owner && lease.sessionId === session.id;
  if (gap < 0) return;
  const recent = gap <= activityWindowMs;
  if (heldHere && recent) addActivity(session, Math.max(lease.lastAt, session.startedAt), now);

  if (release) {
    if (heldHere) await tx.delete('settings', activityKey);
  } else if (heldHere || !recent) {
    await tx.put('settings', { id: activityKey, owner, sessionId: session.id, lastAt: now });
  }
}

function changeSession(session, items, action) {
  switch (action.type) {
    case 'answer':
    case 'confirm': {
      const item = items.find(item => item.key === action.questionId);
      if (!item) throw new Error('Không tìm thấy câu hỏi trong bài làm.');
      if (session.mode === 'practice' && session.confirmed.includes(item.key)) return;
      if (action.type === 'confirm' && session.mode !== 'practice') throw new Error('Đáp án thi thử được xác nhận khi nộp bài.');
      const saved = Object.hasOwn(session.answers, item.key) ? session.answers[item.key] : null;
      const value = Object.hasOwn(action, 'answer') ? action.answer : saved;
      const answer = normalizeAnswer(item.question, value);
      if (action.type === 'confirm' && answer === null) throw new Error('Chọn đáp án trước khi xác nhận.');
      if (answer === null) delete session.answers[item.key];
      else session.answers = { ...session.answers, [item.key]: answer };
      if (action.type === 'confirm') session.confirmed.push(item.key);
      break;
    }
    case 'navigate':
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= items.length) throw new Error('Vị trí câu hỏi không hợp lệ.');
      session.cursor = action.index;
      break;
    case 'flag':
      if (!items.some(item => item.key === action.questionId)) throw new Error('Không tìm thấy câu hỏi để đánh dấu.');
      session.flagged = session.flagged.includes(action.questionId)
        ? session.flagged.filter(key => key !== action.questionId)
        : [...session.flagged, action.questionId];
      break;
    case 'activity':
    case 'release':
      break;
    default:
      throw new Error('Thao tác làm bài không hợp lệ.');
  }
}

export async function updateSession(db, id, action, { now = Date.now(), owner, includeItems = true } = {}) {
  return db.transact(runStores, 'readwrite', async tx => {
    const session = await tx.get('sessions', id);
    if (!session) return { session: null, attempt: (await tx.get('attempts', id)) ?? null, items: [] };
    if (expired(session, now)) {
      const items = await sessionItems(tx, session);
      await touchActivity(tx, session, owner, session.deadlineAt, true);
      return { session: null, attempt: await finish(tx, session, items, session.deadlineAt, 'time-limit'), items: [] };
    }
    const clockAction = action?.type === 'activity' || action?.type === 'release';
    const items = clockAction && !includeItems ? [] : await sessionItems(tx, session);
    if (!action) return { session, attempt: null, items };
    await touchActivity(tx, session, owner, now, action.type === 'submit' || action.type === 'release');
    if (action.type === 'submit') {
      return { session: null, attempt: await finish(tx, session, items, now, 'submitted'), items: [] };
    }
    changeSession(session, items, action);
    await tx.put('sessions', session);
    return { session, attempt: null, items };
  });
}

export async function reconcileSessions(db, { now = Date.now() } = {}) {
  return db.transact(runStores, 'readwrite', async tx => {
    const sessions = await tx.getAll('sessions');
    const completed = [];
    for (const session of sessions.filter(session => expired(session, now))) {
      const items = await sessionItems(tx, session);
      completed.push(await finish(tx, session, items, session.deadlineAt, 'time-limit'));
    }
    return completed;
  });
}
