import { isAcademicYear, SUBJECT_CODE_MAX_LENGTH, validateQuiz } from '../validation/quiz.js';

const catalogStores = ['years', 'semesters', 'subjects', 'chapters', 'topics', 'quizzes', 'versions'];
const identifier = /^[a-z0-9][a-z0-9._-]{0,127}$/i;

export function versionKey(quizId, version) {
  return JSON.stringify([quizId, version]);
}

function key(...values) {
  return JSON.stringify(values);
}

function normalized(value) {
  return value.normalize('NFC').trim().toLocaleLowerCase('vi');
}

function requiredText(value, name, maxLength = 240) {
  const text = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (!text || (text.length > maxLength && [...text].length > maxLength)) {
    throw new Error(`${name} phải có nội dung từ 1 đến ${maxLength} ký tự.`);
  }
  return text;
}

function requiredId(value, name) {
  if (typeof value !== 'string' || !identifier.test(value)) {
    throw new Error(`${name} chỉ dùng chữ cái Latin, chữ số, dấu chấm, gạch ngang hoặc gạch dưới.`);
  }
  return value;
}

function yearLabel(value) {
  const year = String(value ?? '').trim();
  if (!isAcademicYear(year)) {
    throw new Error('Năm học phải gồm hai năm liên tiếp, ví dụ 2026-2027.');
  }
  return year;
}

function semesterIdentifier(academicYear, name) {
  const slug = normalized(name)
    .normalize('NFD')
    .replace(/\p{Mark}/gu, '')
    .replaceAll('đ', 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110);
  return slug ? `${academicYear}-${slug}` : `${academicYear}-${crypto.randomUUID()}`;
}

export async function saveSemester(db, { id, academicYear, name }) {
  academicYear = yearLabel(academicYear);
  name = requiredText(name, 'Tên học kỳ');
  id = requiredId(id || semesterIdentifier(academicYear, name), 'Mã học kỳ');
  return db.transact(['years', 'semesters'], 'readwrite', async tx => {
    const [existing, semesters, year] = await Promise.all([
      tx.get('semesters', id), tx.getAll('semesters'), tx.get('years', academicYear)
    ]);
    if (existing && existing.academicYear !== academicYear) {
      throw new Error('Mã học kỳ đã thuộc một năm học khác.');
    }
    if (semesters.some(item => item.id !== id && item.academicYear === academicYear && normalized(item.name) === normalized(name))) {
      throw new Error('Tên học kỳ đã có trong năm học này.');
    }
    if (!year) await tx.add('years', { id: academicYear });
    const semester = { id, academicYear, name };
    await tx.put('semesters', semester);
    return semester;
  });
}

export async function saveSubject(db, { id, semesterId, code, name, credits = null, goal = '', archived }) {
  name = requiredText(name, 'Tên môn học');
  code = requiredId(String(code ?? '').trim(), 'Mã môn học');
  goal = String(goal ?? '').trim();
  credits = credits === null || credits === undefined || String(credits).trim() === '' ? null : Number(credits);
  if (credits !== null && (!Number.isInteger(credits) || credits < 0 || credits > 99)) {
    throw new Error('Số tín chỉ phải là số nguyên từ 0 đến 99.');
  }
  if (goal.length > 2000) throw new Error('Mục tiêu ôn tập tối đa 2.000 ký tự.');
  return db.transact(['semesters', 'subjects'], 'readwrite', async tx => {
    const [semester, existing, subjects] = await Promise.all([
      tx.get('semesters', semesterId), id ? tx.get('subjects', id) : null, tx.getAll('subjects')
    ]);
    if (!semester) throw new Error('Học kỳ không còn tồn tại.');
    if (id && !existing) throw new Error('Môn học không còn tồn tại.');
    if (existing && existing.semesterId !== semesterId) throw new Error('Mỗi môn học thuộc một học kỳ cố định.');
    if (code.length > SUBJECT_CODE_MAX_LENGTH && code !== existing?.code) {
      throw new Error('Mã môn học mới tối đa 64 ký tự.');
    }
    if (subjects.some(item => item.id !== id && item.semesterId === semesterId && normalized(item.code) === normalized(code))) {
      throw new Error('Mã môn học đã được dùng trong học kỳ này.');
    }
    const subject = { id: id ?? availableId(subjects, key(semesterId, normalized(code))), semesterId, code, name, credits, goal, archived: archived ?? existing?.archived ?? false };
    await tx.put('subjects', subject);
    return subject;
  });
}

function availableId(records, preferred) {
  return records.some(record => record.id === preferred) ? crypto.randomUUID() : preferred;
}

export async function saveChapter(db, { id, subjectId, name, topicsComplete, topics }) {
  name = requiredText(name, 'Tên chương');
  if (topics !== undefined && !Array.isArray(topics)) throw new Error('Danh sách chủ đề cần có từng mục riêng.');
  const planned = topics === undefined ? null : new Map(topics.map(topic => {
    const label = requiredText(topic, 'Tên chủ đề', 200);
    return [normalized(label), label];
  }));
  return db.transact(['subjects', 'chapters', 'topics'], 'readwrite', async tx => {
    const [subject, existing, chapters, storedTopics] = await Promise.all([
      tx.get('subjects', subjectId), id ? tx.get('chapters', id) : null, tx.getAll('chapters'), tx.getAll('topics')
    ]);
    if (!subject) throw new Error('Môn học không còn tồn tại.');
    if (id && !existing) throw new Error('Chương không còn tồn tại.');
    if (existing && existing.subjectId !== subjectId) throw new Error('Mỗi chương thuộc một môn học cố định.');
    if (chapters.some(item => item.id !== id && item.subjectId === subjectId && normalized(item.name) === normalized(name))) {
      throw new Error('Tên chương đã có trong môn học này.');
    }
    const chapterId = id ?? availableId(chapters, key(subjectId, normalized(name)));
    const chapterTopics = storedTopics.filter(topic => topic.chapterId === chapterId);
    const complete = topicsComplete ?? existing?.topicsComplete ?? false;
    if (complete && (planned ? !planned.size : !chapterTopics.some(item => item.planned !== false))) {
      throw new Error('Thêm chủ đề vào kế hoạch trước khi đánh dấu danh sách hoàn chỉnh.');
    }
    const chapter = { id: chapterId, subjectId, name, topicsComplete: complete };
    const writes = [tx.put('chapters', chapter)];
    if (planned) {
      for (const topic of chapterTopics) {
        const label = planned.get(normalized(topic.name));
        writes.push(tx.put('topics', { ...topic, planned: Boolean(label) }));
        if (label) planned.delete(normalized(topic.name));
      }
      for (const label of planned.values()) {
        writes.push(tx.add('topics', { id: key(chapterId, normalized(label)), chapterId, name: label, planned: true }));
      }
    }
    await Promise.all(writes);
    return chapter;
  });
}

export async function archiveQuiz(db, quizId, archived = true) {
  return db.transact(['quizzes'], 'readwrite', async tx => {
    const quiz = await tx.get('quizzes', quizId);
    if (!quiz || quiz.deleted) throw new Error('Quiz không còn tồn tại.');
    const updated = { ...quiz, archived: Boolean(archived) };
    await tx.put('quizzes', updated);
    return updated;
  });
}

export async function readQuiz(db, quizId, version) {
  return db.transact(['quizzes', 'versions'], 'readonly', async tx => {
    const quiz = await tx.get('quizzes', quizId);
    if (!quiz || quiz.deleted) throw new Error('Quiz không còn tồn tại.');
    const record = await tx.get('versions', versionKey(quizId, version ?? quiz.latestVersion));
    if (!record) throw new Error('Phiên bản quiz không còn tồn tại.');
    return record.data;
  });
}

function sameValue(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(field => Object.hasOwn(b, field) && sameValue(a[field], b[field]));
}

function inputsForImport(quizArray) {
  if (!Array.isArray(quizArray) || !quizArray.length) throw new Error('Chưa có quiz hợp lệ để nhập.');
  return quizArray.map(quiz => validateQuiz(quiz));
}

async function planImport(tx, quizArray, courseOverrides) {
  const quizIds = [...new Set(quizArray.map(quiz => quiz.quiz_id))];
  const versionIds = [...new Set(quizArray.map(quiz => versionKey(quiz.quiz_id, quiz.quiz_version)))];
  const [years, semesters, subjects, chapters, topics, quizRecords, versionRecords] = await Promise.all([
    tx.getAll('years'), tx.getAll('semesters'), tx.getAll('subjects'), tx.getAll('chapters'), tx.getAll('topics'),
    Promise.all(quizIds.map(id => tx.get('quizzes', id))),
    Promise.all(versionIds.map(id => tx.get('versions', id)))
  ]);
  const yearsById = new Map(years.map(year => [year.id, year]));
  const semestersById = new Map(semesters.map(semester => [semester.id, semester]));
  const subjectsById = new Map(subjects.map(subject => [subject.id, subject]));
  const subjectsByCode = new Map(subjects.map(subject => [key(subject.semesterId, normalized(subject.code)), subject]));
  const chaptersById = new Map(chapters.map(chapter => [chapter.id, chapter]));
  const chaptersByName = new Map(chapters.map(chapter => [key(chapter.subjectId, normalized(chapter.name)), chapter]));
  const topicKeys = new Set(topics.map(topic => key(topic.chapterId, normalized(topic.name))));
  const quizzes = new Map(quizRecords.filter(Boolean).map(quiz => [quiz.id, quiz]));
  const versions = new Map(versionRecords.filter(Boolean).map(version => [version.id, version]));
  const additions = { years: [], semesters: [], subjects: [], chapters: [], topics: [], quizzes: [], versions: [] };
  const rows = new Array(quizArray.length);
  const indexed = quizArray.map((quiz, index) => ({ quiz, index }));
  indexed.sort((a, b) => a.quiz.quiz_id.localeCompare(b.quiz.quiz_id) || a.quiz.quiz_version - b.quiz.quiz_version);

  for (const { quiz, index } of indexed) {
    const { quiz_id: quizId, quiz_version: version, semester_id: semesterId, academic_year: academicYear } = quiz;
    const id = versionKey(quizId, version);
    const existing = quizzes.get(quizId);
    const previous = versions.get(id);
    const semester = semestersById.get(semesterId);
    const overrideId = Object.hasOwn(courseOverrides ?? {}, quizId) ? courseOverrides[quizId] : null;
    const selectedSubject = overrideId ? subjectsById.get(overrideId) : subjectsByCode.get(key(semesterId, normalized(quiz.subject_code)));
    const newSubjectId = key(semesterId, normalized(quiz.subject_code));
    const subjectId = selectedSubject?.id ?? (subjectsById.has(newSubjectId) ? key(newSubjectId, quizId) : newSubjectId);
    const chapterName = key(subjectId, normalized(quiz.chapter));
    const chapter = chaptersByName.get(chapterName);
    const chapterId = chapter?.id ?? (chaptersById.has(chapterName) ? key(chapterName, quizId) : chapterName);
    const row = (status, message) => { rows[index] = { quiz, status, message }; };

    if (previous) {
      const identical = sameValue(previous.data, quiz);
      if (identical && existing?.deleted && version === existing.latestVersion) {
        const { deleted: _deleted, ...restored } = existing;
        restored.archived = false;
        quizzes.set(quizId, restored);
        additions.quizzes.push(restored);
        row('restored', 'Thêm lại quiz với phiên bản mới nhất đã lưu.');
      } else {
        row(identical ? 'duplicate' : 'conflict', identical ? 'Phiên bản này đã có.' : 'Cùng mã và phiên bản nhưng nội dung khác. Hãy tăng số phiên bản.');
      }
      continue;
    }
    if (semester && semester.academicYear !== academicYear) {
      row('conflict', 'Mã học kỳ đã thuộc một năm học khác.');
      continue;
    }
    if (overrideId && (!selectedSubject || selectedSubject.semesterId !== semesterId || normalized(selectedSubject.code) !== normalized(quiz.subject_code))) {
      row('conflict', 'Môn đã chọn phải khớp mã môn và học kỳ trong JSON.');
      continue;
    }
    if (existing && (existing.subjectId !== subjectId || existing.chapterId !== chapterId)) {
      row('conflict', 'Quiz đã thuộc môn hoặc chương khác. Dùng mã quiz mới cho phân loại khác.');
      continue;
    }
    if (existing && version <= existing.latestVersion) {
      row('conflict', `Phiên bản mới phải lớn hơn phiên bản hiện tại (${existing.latestVersion}).`);
      continue;
    }

    if (!yearsById.has(academicYear)) {
      const year = { id: academicYear };
      yearsById.set(academicYear, year);
      additions.years.push(year);
    }
    if (!semester) {
      const newSemester = { id: semesterId, academicYear, name: semesterId };
      semestersById.set(semesterId, newSemester);
      additions.semesters.push(newSemester);
    }
    if (!selectedSubject) {
      const subject = { id: subjectId, semesterId, code: quiz.subject_code, name: quiz.subject_name, credits: null, goal: '', archived: false };
      subjectsById.set(subjectId, subject);
      subjectsByCode.set(key(semesterId, normalized(subject.code)), subject);
      additions.subjects.push(subject);
    }
    if (!chapter) {
      const newChapter = { id: chapterId, subjectId, name: quiz.chapter, topicsComplete: false };
      chaptersById.set(chapterId, newChapter);
      chaptersByName.set(chapterName, newChapter);
      additions.chapters.push(newChapter);
    }
    for (const name of quiz.topics) {
      const topicId = key(chapterId, normalized(name));
      if (topicKeys.has(topicId)) continue;
      additions.topics.push({ id: topicId, chapterId, name, planned: false });
      topicKeys.add(topicId);
    }
    const quizRecord = {
      id: quizId, subjectId, chapterId, title: quiz.title, archived: Boolean(existing?.archived && !existing.deleted),
      latestVersion: version, createdAt: existing?.createdAt ?? quiz.created_at, difficulty: quiz.difficulty, topics: quiz.topics
    };
    quizzes.set(quizId, quizRecord);
    additions.quizzes.push(quizRecord);
    const versionRecord = { id, quizId, version, data: quiz };
    versions.set(id, versionRecord);
    additions.versions.push(versionRecord);
    if (existing?.deleted) row('restored', `Thêm lại quiz với phiên bản ${version} và giữ lịch sử.`);
    else row(existing ? 'version' : 'new', existing ? `Lưu phiên bản ${version} và giữ các phiên bản trước.` : 'Thêm quiz mới.');
  }
  return { rows, additions };
}

export async function previewImport(db, quizArray, { courseOverrides } = {}) {
  const quizzes = inputsForImport(quizArray);
  return db.transact(catalogStores, 'readonly', async tx => (await planImport(tx, quizzes, courseOverrides)).rows);
}

export async function importQuizzes(db, quizArray, { courseOverrides } = {}) {
  const quizzes = inputsForImport(quizArray);
  return db.transact(catalogStores, 'readwrite', async tx => {
    const { rows, additions } = await planImport(tx, quizzes, courseOverrides);
    const writes = [];
    for (const store of catalogStores) {
      for (const record of additions[store]) {
        writes.push(store === 'quizzes' ? tx.put(store, record) : tx.add(store, record));
      }
    }
    await Promise.all(writes);
    const skipped = rows.filter(row => row.status === 'duplicate' || row.status === 'conflict').length;
    return { rows, imported: rows.length - skipped, skipped };
  });
}
