function boundary(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00');
  return Number.isFinite(+date) ? date : null;
}

export function dateWindow(from, to) {
  const start = boundary(from);
  const end = boundary(to);
  if (end) end.setDate(end.getDate() + 1);
  return timestamp => (!start || timestamp >= +start) && (!end || timestamp < +end);
}

export function scopeData(data, filters) {
  const { semesterId, subjectId, chapterId, from, to } = filters;
  const parentId = chapterId ? data.chapters.find(chapter => chapter.id === chapterId)?.subjectId : null;
  const subjects = data.subjects.filter(subject => subject.semesterId === semesterId &&
    (!subjectId || subject.id === subjectId) && (!parentId || subject.id === parentId));
  const subjectsById = new Set(subjects.map(subject => subject.id));
  const chapters = data.chapters.filter(chapter => subjectsById.has(chapter.subjectId) && (!chapterId || chapter.id === chapterId));
  const chaptersById = new Set(chapters.map(chapter => chapter.id));
  const quizzes = data.quizzes.filter(quiz => !quiz.deleted && subjectsById.has(quiz.subjectId) && chaptersById.has(quiz.chapterId));
  const belongs = row => subjectsById.has(row.subjectId) && chaptersById.has(row.chapterId);
  const matchesDate = dateWindow(from, to);
  const subset = row => {
    if (row.semesterId !== semesterId) return false;
    if (!subjectId && !chapterId) return true;
    return belongs(row) || (row.kind === 'mistakes' && (row.details ?? row.items ?? []).some(belongs));
  };
  const allAttempts = data.attempts.filter(subset);
  return {
    years:data.years, semesters:data.semesters, settings:data.settings, backups:data.backups,
    subjects, chapters, topics:data.topics.filter(topic => chaptersById.has(topic.chapterId)),
    quizzes, allAttempts, attempts:allAttempts.filter(row => matchesDate(row.completedAt)),
    sessions:data.sessions.filter(subset),
  };
}
