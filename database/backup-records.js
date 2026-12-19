import { SUBJECT_CODE_PATTERN, validateQuiz } from '../validation/quiz.js';
import { gradeQuestion, normalizeAnswer } from '../logic/grading.js';
import { STORE_NAMES } from './storage.js';

const difficultyLevels = ['easy', 'medium', 'hard'];
const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const catalogKeys = {
  years: ['id'],
  semesters: ['id', 'academicYear', 'name'],
  subjects: ['id', 'semesterId', 'code', 'name', 'credits', 'goal', 'archived'],
  chapters: ['id', 'subjectId', 'name', 'topicsComplete'],
  topics: ['id', 'chapterId', 'name', 'planned'],
  quizzes: ['id', 'subjectId', 'chapterId', 'title', 'createdAt', 'difficulty', 'archived', 'deleted', 'latestVersion', 'topics'],
  versions: ['id', 'quizId', 'version', 'data'],
  backups: ['id', 'createdAt', 'scope', 'semesterId'],
};
const runKeys = ['id', 'kind', 'quizId', 'version', 'semesterId', 'subjectId', 'chapterId', 'title', 'mode',
  'startedAt', 'questionOrder', 'optionOrder', 'answers', 'flagged', 'activeByDay'];
const sessionKeys = [...runKeys, 'deadlineAt', 'confirmed', 'cursor', 'activeMs', 'items'];
const attemptKeys = [...runKeys, 'completedAt', 'durationMs', 'reason', 'score', 'earnedPoints', 'maxPoints',
  'correct', 'incorrect', 'skipped', 'details'];
const reviewItemKeys = ['key', 'quizId', 'version', 'subjectId', 'chapterId', 'question'];
const detailKeys = [...reviewItemKeys, 'questionId', 'topic', 'answer', 'status', 'earnedPoints', 'maxPoints', 'flagged', 'optionOrder'];

export function requireBackup(condition, path, description) {
  if (!condition) throw new Error(`Bản sao lưu · ${path} — ${description}`);
}

function object(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function text(value, max = 10000) {
  return typeof value === 'string' && (value.length <= max || [...value].length <= max);
}

function identifier(value) {
  return text(value, 4096) && Boolean(value.trim());
}

function date(value) {
  return typeof value === 'string' && isoPattern.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

function epoch(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
}

function nonnegative(value) {
  return Number.isFinite(value) && value >= 0;
}

function positiveInt(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function optional(row, key, test) {
  return !Object.hasOwn(row, key) || test(row[key]);
}

function restrictedKeys(value, names, path) {
  requireBackup(object(value) && Object.keys(value).every(key => names.includes(key)), path, 'có trường không hợp lệ.');
}

function uniqueSubset(values, allowed) {
  return Array.isArray(values) && new Set(values).size === values.length && values.every(value => allowed.has(value));
}

function permutation(values, expected) {
  return uniqueSubset(values, expected) && values.length === expected.size;
}

export function sameJson(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right)
      && left.length === right.length && left.every((item, i) => sameJson(item, right[i]));
  }
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && sameJson(left[key], right[key]));
}

function mapRows(rows, name) {
  requireBackup(Array.isArray(rows), name, 'cần danh sách bản ghi.');
  const result = new Map();
  for (const [i, row] of rows.entries()) {
    requireBackup(object(row) && identifier(row.id), `${name}[${i}]`, 'thiếu ID bản ghi hợp lệ.');
    requireBackup(!result.has(row.id), `${name}[${i}]`, 'ID xuất hiện nhiều lần.');
    result.set(row.id, row);
  }
  return result;
}

function lookup(map, id, path) {
  const entity = map.get(id);
  requireBackup(entity, path, 'tham chiếu đến ID không có trong bản sao.');
  return entity;
}

function each(map, name, validate) {
  for (const [id, row] of map) validate(row, `${name}[${id}]`);
}

function checkPreferences(row, semesters, path) {
  const keys = ['id', 'semesterId', 'intervals', 'thresholds', 'minEvidence', 'lowScore', 'backupDays'];
  restrictedKeys(row, keys, path);
  requireBackup(row.id === 'preferences', path, 'mã cài đặt không hợp lệ.');
  requireBackup(optional(row, 'semesterId', value => value == null || semesters.has(value)), path, 'học kỳ cài đặt không có trong bản sao.');
  requireBackup(optional(row, 'intervals', value => Array.isArray(value) && value.length >= 1 && value.length <= 20
    && value.every((item, i) => positiveInt(item) && item <= 36500 && (!i || item > value[i - 1]))), path, 'khoảng ôn tập không hợp lệ.');
  requireBackup(optional(row, 'thresholds', value => Array.isArray(value) && value.length === 4
    && value.every((item, i) => nonnegative(item) && item <= 10 && (!i || item < value[i - 1]))), path, 'ngưỡng năng lực không hợp lệ.');
  requireBackup(optional(row, 'minEvidence', positiveInt), path, 'ngưỡng số câu cần là số nguyên dương.');
  requireBackup(optional(row, 'lowScore', value => nonnegative(value) && value <= 10), path, 'ngưỡng điểm ôn lại phải nằm giữa 0 và 10.');
  requireBackup(optional(row, 'backupDays', positiveInt), path, 'chu kỳ nhắc sao lưu cần là số nguyên dương.');
}

function checkAnswer(value, question) {
  try {
    const normalized = normalizeAnswer(question, value);
    return normalized !== null && sameJson(normalized, value);
  } catch {
    return false;
  }
}

function uniqueLabels(map, group, label, path) {
  const keys = new Set();
  for (const row of map.values()) {
    const normalized = row[label].normalize('NFC').trim().toLocaleLowerCase('vi');
    const key = JSON.stringify([row[group], normalized]);
    requireBackup(!keys.has(key), `${path}[${row.id}]`, 'tên hoặc mã đã được dùng trong cùng phạm vi.');
    keys.add(key);
  }
}

function checkDailyTime(row, duration, path) {
  if (!Object.hasOwn(row, 'activeByDay')) return;
  const value = row.activeByDay;
  requireBackup(object(value), path, 'thời gian theo ngày cần là đối tượng.');
  let total = 0;
  for (const [day, milliseconds] of Object.entries(value)) {
    requireBackup(/^\d{4}-\d{2}-\d{2}$/.test(day) && date(`${day}T00:00:00.000Z`)
      && Number.isSafeInteger(milliseconds) && milliseconds > 0, path, 'ngày hoặc thời lượng hoạt động không hợp lệ.');
    total += milliseconds;
  }
  requireBackup(total === duration, path, 'tổng thời gian theo ngày không khớp thời lượng hoạt động.');
}

function checkContainers(tables) {
  each(tables.years, 'years', (row, path) => {
    // Earlier catalog builds allowed leading zeroes in manually created, quiz-free years.
    const match = /^(\d{4})-(\d{4})$/.exec(row.id);
    requireBackup(match && +match[2] === +match[1] + 1, path, 'năm học phải là hai năm liên tiếp.');
  });
  each(tables.semesters, 'semesters', (row, path) => {
    lookup(tables.years, row.academicYear, `${path}.academicYear`);
    requireBackup(text(row.name, 240) && row.name.trim(), path, 'tên học kỳ không hợp lệ.');
  });
  each(tables.subjects, 'subjects', (row, path) => {
    lookup(tables.semesters, row.semesterId, `${path}.semesterId`);
    requireBackup(text(row.name, 240) && row.name.trim(), path, 'tên môn học không hợp lệ.');
    // Existing catalog codes up to 128 characters remain portable in backups.
    requireBackup(text(row.code, 128) && SUBJECT_CODE_PATTERN.test(row.code), path, 'mã môn học không hợp lệ.');
    requireBackup(optional(row, 'credits', value => value === null || (Number.isInteger(value) && value >= 0 && value <= 99))
      && optional(row, 'goal', value => value === null || text(value, 2000))
      && optional(row, 'archived', value => typeof value === 'boolean'), path, 'thiết lập môn học không hợp lệ.');
  });
  each(tables.chapters, 'chapters', (row, path) => {
    lookup(tables.subjects, row.subjectId, `${path}.subjectId`);
    requireBackup(text(row.name, 240) && row.name.trim()
      && optional(row, 'topicsComplete', value => typeof value === 'boolean'), path, 'thông tin chương không hợp lệ.');
  });
  each(tables.topics, 'topics', (row, path) => {
    lookup(tables.chapters, row.chapterId, `${path}.chapterId`);
    requireBackup(text(row.name, 200) && row.name.trim()
      && optional(row, 'planned', value => typeof value === 'boolean'), path, 'thông tin chủ đề không hợp lệ.');
  });
  uniqueLabels(tables.subjects, 'semesterId', 'code', 'subjects');
  uniqueLabels(tables.chapters, 'subjectId', 'name', 'chapters');
  uniqueLabels(tables.topics, 'chapterId', 'name', 'topics');
  const plannedChapterIds = new Set([...tables.topics.values()].filter(topic => topic.planned !== false).map(topic => topic.chapterId));
  each(tables.chapters, 'chapters', (row, path) => {
    requireBackup(!row.topicsComplete || plannedChapterIds.has(row.id), path, 'chương đã xác nhận danh sách cần ít nhất một chủ đề kế hoạch.');
  });
  each(tables.settings, 'settings', (row, path) => checkPreferences(row, tables.semesters, path));
  each(tables.backups, 'backups', (row, path) => {
    requireBackup(date(row.createdAt) && ['all', 'semester'].includes(row.scope), path, 'nhật ký xuất bản sao không hợp lệ.');
    if (row.scope === 'semester') lookup(tables.semesters, row.semesterId, `${path}.semesterId`);
    else requireBackup(row.semesterId == null, path, 'bản sao toàn bộ không gắn với một học kỳ.');
  });
}

function checkVersions(tables) {
  each(tables.quizzes, 'quizzes', (row, path) => {
    const chapter = lookup(tables.chapters, row.chapterId, `${path}.chapterId`);
    requireBackup(chapter.subjectId === row.subjectId && text(row.title, 240) && row.title.trim()
      && optional(row, 'archived', value => typeof value === 'boolean')
      && optional(row, 'deleted', value => typeof value === 'boolean')
      && difficultyLevels.includes(row.difficulty) && (date(row.createdAt) || epoch(row.createdAt)),
    path, 'thông tin quiz hoặc quan hệ với chương không hợp lệ.');
    requireBackup(positiveInt(row.latestVersion) && tables.versions.has(JSON.stringify([row.id, row.latestVersion])),
      `${path}.latestVersion`, 'không tìm thấy phiên bản mới nhất.');
  });
  each(tables.versions, 'versions', (row, path) => {
    const quiz = lookup(tables.quizzes, row.quizId, `${path}.quizId`);
    const subject = tables.subjects.get(quiz.subjectId);
    const semester = tables.semesters.get(subject.semesterId);
    const data = validateQuiz(row.data, `Bản sao lưu · ${path}.data`);
    requireBackup(sameJson(data, row.data), path, 'nội dung phiên bản chưa được chuẩn hóa.');
    requireBackup(row.id === JSON.stringify([row.quizId, row.version])
      && data.quiz_id === row.quizId && data.quiz_version === row.version && row.version <= quiz.latestVersion
      && data.academic_year === semester.academicYear && data.semester_id === semester.id,
    path, 'phiên bản quiz hoặc quan hệ với học kỳ không hợp lệ.');
    if (row.version === quiz.latestVersion) {
      requireBackup(data.title === quiz.title && data.difficulty === quiz.difficulty
        && (!Object.hasOwn(quiz, 'topics') || sameJson(quiz.topics, data.topics)),
      path, 'tiêu đề, độ khó hoặc chủ đề của phiên bản mới nhất không khớp ngân hàng.');
    }
  });
}

function checkAttempts(tables) {
  const versionQuestions = new Map();

  function pinnedQuestion(ref, questionId, semesterId, path) {
    const quiz = lookup(tables.quizzes, ref.quizId, `${path}.quizId`);
    const versionId = JSON.stringify([ref.quizId, ref.version]);
    const version = lookup(tables.versions, versionId, `${path}.version`);
    requireBackup(quiz.subjectId === ref.subjectId && quiz.chapterId === ref.chapterId
      && tables.subjects.get(quiz.subjectId).semesterId === semesterId,
    path, 'phạm vi phiên bản quiz không khớp lượt làm.');
    if (!versionQuestions.has(versionId)) {
      versionQuestions.set(versionId, new Map(version.data.questions.map(question => [question.question_id, question])));
    }
    return { version, question: lookup(versionQuestions.get(versionId), questionId, `${path}.question_id`) };
  }

  function itemsFor(row, path, isSession) {
    if (row.kind === 'quiz') {
      requireBackup(!Object.hasOwn(row, 'items'), path, 'phiên quiz đọc câu hỏi từ phiên bản đã lưu.');
      const version = lookup(tables.versions, JSON.stringify([row.quizId, row.version]), `${path}.version`);
      const questions = version.data.questions;
      pinnedQuestion(row, questions[0].question_id, row.semesterId, path);
      return new Map(questions.map(question => [question.question_id, {
        quizId: row.quizId, version: row.version, subjectId: row.subjectId, chapterId: row.chapterId, question,
      }]));
    }
    const refs = isSession ? row.items : row.details;
    requireBackup(Array.isArray(refs) && refs.length > 0 && row.quizId === null && row.version === null,
      path, 'lượt luyện câu sai cần danh sách câu gốc và không có ID quiz riêng.');
    const items = new Map();
    for (const [i, ref] of refs.entries()) {
      const refPath = `${path}.${isSession ? 'items' : 'details'}[${i}]`;
      restrictedKeys(ref, isSession ? reviewItemKeys : detailKeys, refPath);
      requireBackup(object(ref) && object(ref.question), refPath, 'thiếu ảnh chụp nội dung câu hỏi.');
      const questionId = ref.question.question_id;
      const { question } = pinnedQuestion(ref, questionId, row.semesterId, refPath);
      const key = JSON.stringify([ref.quizId, ref.version, questionId]);
      requireBackup(ref.key === key && !items.has(key) && sameJson(question, ref.question),
        refPath, 'ID hoặc ảnh chụp câu hỏi không khớp phiên bản gốc.');
      requireBackup((row.subjectId === null || row.subjectId === ref.subjectId)
        && (row.chapterId === null || row.chapterId === ref.chapterId), refPath, 'câu hỏi nằm ngoài phạm vi luyện tập.');
      items.set(key, ref);
    }
    return items;
  }

  function checkAttempt(row, path, isSession) {
    restrictedKeys(row, isSession ? sessionKeys : attemptKeys, path);
    lookup(tables.semesters, row.semesterId, `${path}.semesterId`);
    requireBackup(['quiz', 'mistakes'].includes(row.kind) && ['practice', 'exam'].includes(row.mode)
      && (row.kind !== 'mistakes' || row.mode === 'practice')
      && epoch(row.startedAt) && text(row.title, 240) && row.title.trim(), path, 'thông tin lượt làm không hợp lệ.');
    const items = itemsFor(row, path, isSession);
    const keys = new Set(items.keys());
    requireBackup(permutation(row.questionOrder, keys) && uniqueSubset(row.flagged, keys),
      path, 'thứ tự câu hỏi hoặc đánh dấu câu không hợp lệ.');
    requireBackup(object(row.answers) && Object.entries(row.answers).every(([key, answer]) =>
      items.has(key) && checkAnswer(answer, items.get(key).question)), `${path}.answers`, 'đáp án đã lưu không khớp kiểu câu hỏi.');
    requireBackup(object(row.optionOrder) && Object.keys(row.optionOrder).length === keys.size
      && [...items].every(([key, item]) => Object.hasOwn(row.optionOrder, key)
        && permutation(row.optionOrder[key], new Set(item.question.options.map(option => option.id)))),
    `${path}.optionOrder`, 'thứ tự phương án không khớp câu hỏi.');

    if (isSession) {
      requireBackup(Number.isSafeInteger(row.cursor) && row.cursor >= 0 && row.cursor < keys.size
        && epoch(row.activeMs) && uniqueSubset(row.confirmed, keys) && (row.mode !== 'exam' || !row.confirmed.length)
        && row.confirmed.every(key => Object.hasOwn(row.answers, key))
        && (row.deadlineAt === null || (row.mode === 'exam' && epoch(row.deadlineAt) && row.deadlineAt > row.startedAt)),
      path, 'tiến độ phiên, số câu xác nhận hoặc giới hạn thời gian không hợp lệ.');
      checkDailyTime(row, row.activeMs, `${path}.activeByDay`);
      return;
    }

    requireBackup(epoch(row.completedAt) && row.completedAt >= row.startedAt && epoch(row.durationMs)
      && row.durationMs <= row.completedAt - row.startedAt && ['submitted', 'time-limit'].includes(row.reason)
      && (row.reason !== 'time-limit' || row.mode === 'exam')
      && Array.isArray(row.details) && row.details.length === keys.size, path, 'thời gian hoặc chi tiết kết quả không hợp lệ.');
    checkDailyTime(row, row.durationMs, `${path}.activeByDay`);
    const flagged = new Set(row.flagged);
    const counts = { correct: 0, incorrect: 0, skipped: 0 };
    let earned = 0;
    let maximum = 0;
    for (const [i, detail] of row.details.entries()) {
      const detailPath = `${path}.details[${i}]`;
      restrictedKeys(detail, detailKeys, detailPath);
      const ref = items.get(detail.key);
      requireBackup(ref && row.questionOrder[i] === detail.key, detailPath, 'chi tiết dùng ID câu hoặc thứ tự không hợp lệ.');
      const question = ref.question;
      const answer = Object.hasOwn(row.answers, detail.key) ? row.answers[detail.key] : null;
      requireBackup(detail.questionId === question.question_id && detail.topic === question.topic
        && detail.quizId === ref.quizId && detail.version === ref.version && detail.subjectId === ref.subjectId
        && detail.chapterId === ref.chapterId && sameJson(question, detail.question)
        && sameJson(detail.answer, answer) && sameJson(detail.optionOrder, row.optionOrder[detail.key])
        && detail.flagged === flagged.has(detail.key), detailPath, 'chi tiết câu hỏi không khớp nội dung lượt làm.');
      const grade = gradeQuestion(question, answer);
      requireBackup(detail.status === grade.status && detail.maxPoints === grade.maxPoints && detail.earnedPoints === grade.earnedPoints,
      detailPath, 'trạng thái hoặc điểm câu hỏi không hợp lệ.');
      counts[detail.status]++;
      earned += detail.earnedPoints;
      maximum += detail.maxPoints;
    }
    requireBackup(row.correct === counts.correct && row.incorrect === counts.incorrect && row.skipped === counts.skipped
      && row.earnedPoints === earned && row.maxPoints === maximum && row.score === earned / maximum * 10,
    path, 'điểm tổng hoặc số câu không khớp chi tiết.');
  }

  const activeQuizzes = new Set();
  each(tables.sessions, 'sessions', (row, path) => {
    requireBackup(!tables.attempts.has(row.id), path, 'lượt làm này đã nộp bài.');
    checkAttempt(row, path, true);
    if (row.kind === 'quiz') {
      requireBackup(!tables.quizzes.get(row.quizId).deleted, path, 'quiz của bài đang làm đã bị xóa.');
      requireBackup(!activeQuizzes.has(row.quizId), path, 'quiz đã có một phiên đang làm khác.');
      activeQuizzes.add(row.quizId);
    }
  });
  each(tables.attempts, 'attempts', (row, path) => checkAttempt(row, path, false));
}

export function checkBackupRecords(records) {
  restrictedKeys(records, STORE_NAMES, 'records');
  const tables = Object.fromEntries(STORE_NAMES.map(store => [store, mapRows(records[store], store)]));
  for (const [name, keys] of Object.entries(catalogKeys)) {
    each(tables[name], name, (row, path) => restrictedKeys(row, keys, path));
  }
  checkContainers(tables);
  checkVersions(tables);
  checkAttempts(tables);
}

export function isBackupDate(value) {
  return date(value);
}
