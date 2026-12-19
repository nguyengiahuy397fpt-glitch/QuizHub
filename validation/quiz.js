export const QUIZ_SCHEMA_VERSION = 1;
export const MAX_QUIZ_IMPORT_LENGTH = 64 * 1024 * 1024;
export const SUBJECT_CODE_MAX_LENGTH = 64;
export const SUBJECT_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const academicYearPattern = /^[1-9]\d{3}-[1-9]\d{3}$/;
const timestampPattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const difficulties = ['easy', 'medium', 'hard'];
const types = ['single_choice', 'multiple_choice', 'true_false', 'numeric'];

const quizFields = [
  'schema_version', 'quiz_id', 'quiz_version', 'title', 'description', 'academic_year',
  'semester_id', 'subject_code', 'subject_name', 'chapter', 'topics', 'difficulty',
  'created_at', 'source_references', 'questions',
];

const questionFields = [
  'question_id', 'type', 'topic', 'difficulty', 'question', 'options',
  'correct_answers', 'explanation', 'points', 'source_reference', 'tags',
];

function invalid(path, reason) {
  throw new Error(`${path} — ${reason}`);
}

function exactObject(value, fields, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, 'cần một đối tượng JSON.');
  const allowed = new Set(fields);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) invalid(`${path}.${key}`, 'trường không thuộc chuẩn dữ liệu.');
  }
  for (const key of fields) {
    if (!Object.hasOwn(value, key)) invalid(`${path}.${key}`, 'thiếu trường bắt buộc.');
  }
}

function text(value, max, path, required = true) {
  if (typeof value !== 'string' || (value.length > max && [...value].length > max)) {
    invalid(path, `cần chuỗi tối đa ${max} ký tự.`);
  }
  const normalized = value.trim();
  if (required && !normalized) invalid(path, 'không được để trống.');
  return normalized;
}

function id(value, path) {
  if (typeof value !== 'string' || !idPattern.test(value) || Object.hasOwn(Object.prototype, value)) {
    invalid(path, 'cần ID ổn định, dài 1–128 ký tự, bắt đầu bằng chữ ASCII hoặc số.');
  }
  return value;
}

function choice(value, choices, path) {
  if (!choices.includes(value)) invalid(path, `chọn một giá trị trong ${choices.join(', ')}.`);
  return value;
}

function array(value, min, max, path, read) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    invalid(path, `cần mảng có từ ${min} đến ${max} phần tử.`);
  }
  return Array.from(value, (entry, index) => read(entry, `${path}[${index}]`));
}

function unique(values, path) {
  if (new Set(values).size !== values.length) invalid(path, 'có giá trị trùng.');
  return values;
}

export function isAcademicYear(value) {
  return typeof value === 'string' && academicYearPattern.test(value)
    && Number(value.slice(5)) === Number(value.slice(0, 4)) + 1;
}

function academicYear(value, path) {
  if (!isAcademicYear(value)) {
    invalid(path, 'cần hai năm liên tiếp ở dạng YYYY-YYYY, ví dụ 2026-2027.');
  }
  return value;
}

function timestamp(value, path) {
  const match = typeof value === 'string' && timestampPattern.exec(value);
  if (!match) invalid(path, 'cần ngày giờ ISO 8601 có múi giờ, ví dụ 2026-11-26T08:00:00+07:00.');
  const [, year, month, day, hour, minute, second] = match;
  const calendar = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (Number(year) < 1000 || !Number.isFinite(+calendar) || calendar.getUTCDate() !== Number(day)
    || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59 || !Number.isFinite(Date.parse(value))) {
    invalid(path, 'ngày giờ không hợp lệ.');
  }
  const normalized = new Date(value).toISOString();
  if (!/^[1-9]\d{3}-/.test(normalized)) invalid(path, 'năm UTC phải có bốn chữ số.');
  return normalized;
}

function option(value, path) {
  exactObject(value, ['id', 'text'], path);
  return { id: id(value.id, `${path}.id`), text: text(value.text, 4000, `${path}.text`) };
}

function question(value, path, topicSet) {
  const type = choice(value?.type, types, `${path}.type`);
  const numeric = type === 'numeric';
  exactObject(value, numeric ? [...questionFields, 'tolerance', 'unit'] : questionFields, path);

  const topic = text(value.topic, 200, `${path}.topic`);
  if (!topicSet.has(topic)) invalid(`${path}.topic`, 'chủ đề phải có trong danh sách topics của quiz.');
  if (!Number.isFinite(value.points) || value.points <= 0 || value.points > 1000000) {
    invalid(`${path}.points`, 'điểm cần là số lớn hơn 0 và không vượt 1.000.000.');
  }
  const optionsPath = `${path}.options`;
  const answersPath = `${path}.correct_answers`;
  const options = numeric
    ? array(value.options, 0, 0, optionsPath, option)
    : array(value.options, 2, type === 'true_false' ? 2 : 26, optionsPath, option);
  const optionIds = new Set(unique(options.map(item => item.id), optionsPath));
  let answers;
  if (numeric) {
    answers = array(value.correct_answers, 1, 1, answersPath, (answer, answerPath) => {
      if (!Number.isFinite(answer)) invalid(answerPath, 'cần một số JSON hữu hạn.');
      return answer === 0 ? 0 : answer;
    });
    if (!Number.isFinite(value.tolerance) || value.tolerance < 0) {
      invalid(`${path}.tolerance`, 'sai số tuyệt đối cần là số hữu hạn từ 0 trở lên.');
    }
  } else {
    if (type === 'true_false' && (!optionIds.has('T') || !optionIds.has('F'))) {
      invalid(optionsPath, 'câu đúng/sai cần hai lựa chọn có ID T và F.');
    }
    const maxAnswers = type === 'multiple_choice' ? options.length : 1;
    answers = unique(array(value.correct_answers, 1, maxAnswers, answersPath, (answer, answerPath) => {
      if (!optionIds.has(answer)) invalid(answerPath, 'không tìm thấy ID đáp án trong options.');
      return answer;
    }), answersPath);
  }

  const normalized = {
    question_id: id(value.question_id, `${path}.question_id`),
    type,
    topic,
    difficulty: choice(value.difficulty, difficulties, `${path}.difficulty`),
    question: text(value.question, 12000, `${path}.question`),
    options,
    correct_answers: answers,
    explanation: text(value.explanation, 12000, `${path}.explanation`, false),
    points: value.points,
    source_reference: text(value.source_reference, 2000, `${path}.source_reference`, false),
    tags: unique(array(value.tags, 0, 50, `${path}.tags`, (entry, itemPath) => text(entry, 120, itemPath)), `${path}.tags`),
  };
  if (numeric) {
    normalized.tolerance = value.tolerance === 0 ? 0 : value.tolerance;
    normalized.unit = text(value.unit, 120, `${path}.unit`, false);
  }
  return normalized;
}

export function validateQuiz(value, path = 'Quiz') {
  exactObject(value, quizFields, path);
  if (value.schema_version !== QUIZ_SCHEMA_VERSION) {
    invalid(`${path}.schema_version`, `hiện hỗ trợ phiên bản ${QUIZ_SCHEMA_VERSION}.`);
  }
  if (!Number.isSafeInteger(value.quiz_version) || value.quiz_version < 1) {
    invalid(`${path}.quiz_version`, 'cần số nguyên dương không vượt giới hạn số nguyên an toàn.');
  }
  const topics = unique(array(value.topics, 1, 100, `${path}.topics`, (value, itemPath) => text(value, 200, itemPath)), `${path}.topics`);
  const topicSet = new Set(topics);
  const subjectCode = text(value.subject_code, SUBJECT_CODE_MAX_LENGTH, `${path}.subject_code`);
  if (!SUBJECT_CODE_PATTERN.test(subjectCode)) {
    invalid(`${path}.subject_code`, 'mã môn học chỉ dùng chữ ASCII, số, dấu chấm, gạch ngang hoặc gạch dưới.');
  }
  const questions = array(value.questions, 1, 2000, `${path}.questions`, (value, itemPath) => question(value, itemPath, topicSet));
  unique(questions.map(item => item.question_id), `${path}.questions.question_id`);
  return {
    schema_version: QUIZ_SCHEMA_VERSION,
    quiz_id: id(value.quiz_id, `${path}.quiz_id`),
    quiz_version: value.quiz_version,
    title: text(value.title, 240, `${path}.title`),
    description: text(value.description, 6000, `${path}.description`, false),
    academic_year: academicYear(value.academic_year, `${path}.academic_year`),
    semester_id: id(value.semester_id, `${path}.semester_id`),
    subject_code: subjectCode,
    subject_name: text(value.subject_name, 240, `${path}.subject_name`),
    chapter: text(value.chapter, 240, `${path}.chapter`),
    topics,
    difficulty: choice(value.difficulty, difficulties, `${path}.difficulty`),
    created_at: timestamp(value.created_at, `${path}.created_at`),
    source_references: array(value.source_references, 0, 100, `${path}.source_references`, (value, itemPath) => text(value, 2000, itemPath)),
    questions,
  };
}

export function parseQuizInput(input) {
  let value = input;
  if (typeof input === 'string') {
    if (input.length > MAX_QUIZ_IMPORT_LENGTH) invalid('JSON', 'nội dung vượt giới hạn 64 Mi ký tự.');
    try {
      value = JSON.parse(input.replace(/^\uFEFF/, ''));
    } catch {
      invalid('JSON', 'cú pháp không hợp lệ. Hãy dùng tệp .json hoặc dán JSON thuần.');
    }
  }
  if (!Array.isArray(value)) return [validateQuiz(value)];
  return array(value, 1, 5000, 'Danh sách quiz', (entry, path) => validateQuiz(entry, path));
}
