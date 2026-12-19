import { STORE_NAMES } from './storage.js';
import { checkBackupRecords, isBackupDate, requireBackup, sameJson } from './backup-records.js';

export const BACKUP_FORMAT = 'quiz-hub-backup';
export const BACKUP_VERSION = 1;
const MAX_BACKUP_LENGTH = 256 * 1024 * 1024;
const activityLease = 'activity-lease';

function persistedSettings(rows) {
  return rows.filter(row => row.id !== activityLease);
}

function semesterRecords(records, semesterId) {
  const semester = records.semesters.find(row => row.id === semesterId);
  if (!semester) throw new Error('Không tìm thấy học kỳ để xuất bản sao lưu.');
  const subjects = records.subjects.filter(row => row.semesterId === semesterId);
  const subjectIds = new Set(subjects.map(row => row.id));
  const chapters = records.chapters.filter(row => subjectIds.has(row.subjectId));
  const chapterIds = new Set(chapters.map(row => row.id));
  const quizzes = records.quizzes.filter(row => subjectIds.has(row.subjectId));
  const quizIds = new Set(quizzes.map(row => row.id));
  return {
    years: records.years.filter(row => row.id === semester.academicYear),
    semesters: [semester],
    subjects,
    chapters,
    topics: records.topics.filter(row => chapterIds.has(row.chapterId)),
    quizzes,
    versions: records.versions.filter(row => quizIds.has(row.quizId)),
    sessions: records.sessions.filter(row => row.semesterId === semesterId),
    attempts: records.attempts.filter(row => row.semesterId === semesterId),
    settings: persistedSettings(records.settings).map(row => ({ ...row, semesterId })),
    backups: records.backups.filter(row => row.scope === 'semester' && row.semesterId === semesterId),
  };
}

export function createBackup(snapshot, semesterId, now = Date.now()) {
  const records = Object.fromEntries(STORE_NAMES.map(name => [name, snapshot[name] ?? []]));
  records.settings = persistedSettings(records.settings);
  const scoped = semesterId !== undefined && semesterId !== null;
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date(now).toISOString(),
    scope: scoped ? { type: 'semester', semesterId } : { type: 'all' },
    records: scoped ? semesterRecords(records, semesterId) : records,
  };
}

export function inspectBackup(input) {
  let backup = input;
  if (typeof input === 'string') {
    requireBackup(input.length <= MAX_BACKUP_LENGTH, 'JSON', 'nội dung vượt giới hạn 256 Mi ký tự.');
    try {
      backup = JSON.parse(input.replace(/^\uFEFF/, ''));
    } catch {
      requireBackup(false, 'JSON', 'không đọc được cú pháp JSON.');
    }
  }
  requireBackup(backup && typeof backup === 'object' && backup.format === BACKUP_FORMAT, 'format', 'tệp này không phải bản sao lưu Quiz Hub.');
  requireBackup(backup.version === BACKUP_VERSION, 'version', `hiện hỗ trợ bản sao lưu phiên bản ${BACKUP_VERSION}.`);
  requireBackup(Object.keys(backup).every(key => ['format', 'version', 'createdAt', 'scope', 'records'].includes(key))
    && isBackupDate(backup.createdAt), 'createdAt', 'thông tin bản sao hoặc ngày giờ tạo không hợp lệ.');
  const scope = backup.scope;
  requireBackup(scope && typeof scope === 'object'
    && ((scope.type === 'all' && Object.keys(scope).length === 1)
      || (scope.type === 'semester' && Object.keys(scope).length === 2 && typeof scope.semesterId === 'string')),
  'scope', 'phạm vi học kỳ không hợp lệ.');
  checkBackupRecords(backup.records);
  if (scope.type === 'semester') {
    const terms = backup.records.semesters;
    requireBackup(terms.length === 1 && terms[0].id === scope.semesterId
      && backup.records.years.length === 1 && backup.records.backups.every(row => row.scope === 'semester'),
    'scope', 'dữ liệu không nằm trọn trong học kỳ đã chọn.');
  }
  const counts = Object.fromEntries(STORE_NAMES.map(name => [name, backup.records[name].length]));
  counts.questions = backup.records.versions.reduce((total, row) => total + row.data.questions.length, 0);
  return { backup, counts };
}

const mutableLinks = {
  years: [],
  semesters: ['academicYear'],
  subjects: ['semesterId'],
  chapters: ['subjectId'],
  topics: ['chapterId'],
  quizzes: ['subjectId', 'chapterId'],
  sessions: ['kind', 'quizId', 'version', 'semesterId', 'subjectId', 'chapterId', 'mode', 'startedAt'],
  settings: [],
};

function reconcile(name, local, incoming) {
  if (sameJson(local, incoming)) return local;
  const identities = mutableLinks[name];
  const compatible = identities?.every(key => sameJson(local[key], incoming[key]));
  requireBackup(compatible, `${name}[${local.id}]`, 'trùng ID nhưng dữ liệu gốc khác nhau. Giao dịch hợp nhất đã hủy.');
  if (name === 'quizzes' && incoming.latestVersion > local.latestVersion) {
    const { latestVersion, title, difficulty, topics } = incoming;
    const { topics: _previousTopics, ...retained } = local;
    return { ...retained, latestVersion, title, difficulty, ...(topics ? { topics } : {}) };
  }
  return local;
}

export async function restoreBackup(db, input, mode) {
  requireBackup(['merge', 'replace'].includes(mode), 'khôi phục', 'cần chọn hợp nhất hoặc thay thế.');
  const { backup, counts } = inspectBackup(input);
  if (mode === 'replace') {
    requireBackup(backup.scope.type === 'all', 'khôi phục', 'bản sao một học kỳ chỉ hỗ trợ hợp nhất.');
    // Detach inspected records from app state before awaiting transaction requests.
    const records = structuredClone(backup.records);
    await db.transact(STORE_NAMES, 'readwrite', async tx => {
      await Promise.all(STORE_NAMES.map(name => tx.clear(name)));
      await Promise.all(STORE_NAMES.flatMap(name => records[name].map(row => tx.add(name, row))));
    });
    return { mode, counts };
  }
  const incoming = structuredClone(backup.records);
  return db.transact(STORE_NAMES, 'readwrite', async tx => {
    const local = Object.fromEntries(await Promise.all(STORE_NAMES.map(async name => [name, await tx.getAll(name)])));
    const rows = {};
    const changes = {};
    let added = 0;
    let updated = 0;
    let kept = 0;
    let retiredSessions = 0;
    for (const name of STORE_NAMES) {
      const map = new Map(local[name].map(row => [row.id, row]));
      changes[name] = new Map();
      for (const row of incoming[name]) {
        const previous = map.get(row.id);
        const selected = previous ? reconcile(name, previous, row) : row;
        if (!previous) added++;
        else if (selected !== previous) updated++;
        else kept++;
        if (selected !== previous) changes[name].set(row.id, selected);
        map.set(row.id, selected);
      }
      rows[name] = map;
    }

    const removals = [];
    for (const [id, session] of rows.sessions) {
      if (rows.attempts.has(id) || (session.kind === 'quiz' && rows.quizzes.get(session.quizId)?.deleted)) {
        rows.sessions.delete(id);
        // Older backups can contain drafts that were submitted or deleted locally.
        if (changes.sessions.delete(id)) {
          added--;
        } else {
          removals.push(['sessions', id]);
          retiredSessions++;
        }
      }
    }
    const lease = rows.settings.get(activityLease);
    if (lease && !rows.sessions.has(lease.sessionId)) removals.push(['settings', activityLease]);
    rows.settings.delete(activityLease);
    const candidate = Object.fromEntries(STORE_NAMES.map(name => [name, [...rows[name].values()]]));
    checkBackupRecords(candidate);
    await Promise.all([
      ...removals.map(([name, id]) => tx.delete(name, id)),
      ...STORE_NAMES.flatMap(name => [...changes[name].values()].map(row => tx.put(name, row))),
    ]);
    return { mode, counts, added, updated, kept, retiredSessions };
  });
}
