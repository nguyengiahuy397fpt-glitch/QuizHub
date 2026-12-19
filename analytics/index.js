import { DEFAULT_PREFERENCES } from '../config.js';
import { dateWindow } from '../scope.js';
import { scoreDistribution, scoreTrend, studyTime } from './calendar.js';
import {
  addEvidence, attemptScores, createEvidence, groupBy, percent, summarizeEvidence,
  summarizeLifecycle, topicKey,
} from './evidence.js';
import { buildNotebook, buildReview, quizProgress } from './review.js';

function coverageCounts(topics, coveredTopics, complete) {
  const planned = topics.filter(row => row.planned !== false);
  const covered = planned.filter(topic => coveredTopics.has(topicKey(topic.chapterId, topic.name))).length;
  if (!complete || !planned.length) return { coverage: null, coverageCount: null, plannedTopicCount: null };
  return { coverage: percent(covered, planned.length), coverageCount: covered, plannedTopicCount: planned.length };
}

function collectEvidence(attempts, eligible) {
  const overall = createEvidence();
  const bySubject = new Map();
  const byChapter = new Map();
  const byTopic = new Map();
  const byQuiz = new Map();
  const coveredTopics = new Set();
  let reviewAttemptCount = 0;

  function record(groups, id, detail, attempt, bank) {
    let group = groups.get(id);
    if (!group) {
      group = createEvidence();
      groups.set(id, group);
    }
    addEvidence(group, detail, attempt, bank);
  }

  for (const attempt of attempts) {
    const bank = attempt.kind === 'quiz';
    let included = false;
    for (const detail of attempt.details) {
      if (!eligible(detail)) continue;
      included = true;
      const topic = topicKey(detail.chapterId, detail.topic);
      addEvidence(overall, detail, attempt, bank);
      record(bySubject, detail.subjectId, detail, attempt, bank);
      record(byChapter, detail.chapterId, detail, attempt, bank);
      record(byTopic, topic, detail, attempt, bank);
      if (bank) {
        record(byQuiz, detail.quizId, detail, attempt, true);
        if (detail.status !== 'skipped') coveredTopics.add(topic);
      }
    }
    if (!bank && included) reviewAttemptCount++;
  }
  return { overall, bySubject, byChapter, byTopic, byQuiz, coveredTopics, reviewAttemptCount };
}

export function buildAnalytics(scope, preferences, filters = {}, now = Date.now()) {
  const settings = { ...DEFAULT_PREFERENCES, ...preferences };
  const subjects = scope.subjects.filter(subject => !subject.archived);
  const subjectIds = new Set(subjects.map(row => row.id));
  const chapters = scope.chapters.filter(chapter => subjectIds.has(chapter.subjectId));
  const chapterIds = new Set(chapters.map(row => row.id));
  const topics = scope.topics.filter(topic => chapterIds.has(topic.chapterId));
  const quizzes = scope.quizzes.filter(quiz => !quiz.archived && subjectIds.has(quiz.subjectId) && chapterIds.has(quiz.chapterId));
  const quizIds = new Set(quizzes.map(row => row.id));
  const includesDetail = detail => quizIds.has(detail.quizId) && chapterIds.has(detail.chapterId);
  const notebookChapterIds = new Set(scope.chapters.map(row => row.id));
  const includesNotebookDetail = detail => notebookChapterIds.has(detail.chapterId);
  const matchesDate = dateWindow(filters.from, filters.to);
  const attempts = scope.attempts.filter(attempt => matchesDate(attempt.completedAt));
  const fullAttempts = scope.allAttempts ?? scope.attempts;
  const fullBankAttempts = fullAttempts.filter(row => row.kind === 'quiz' && quizIds.has(row.quizId));
  const bankAttempts = attempts.filter(row => row.kind === 'quiz' && quizIds.has(row.quizId));
  const sessions = scope.sessions.filter(row => row.kind === 'mistakes' || quizIds.has(row.quizId));
  const completed = new Set(fullBankAttempts.map(row => row.quizId));
  const completedInPeriod = new Set(bankAttempts.map(row => row.quizId));
  const activeSessions = new Map(sessions.filter(row => row.kind === 'quiz').map(row => [row.quizId, row]));
  const evidence = collectEvidence(attempts, includesDetail);
  const overall = summarizeEvidence(evidence.overall, settings);
  const mistakes = buildNotebook(attempts, includesNotebookDetail);
  const allMistakes = filters.from || filters.to ? buildNotebook(fullAttempts, includesNotebookDetail) : mistakes;
  const { recommendations, reviewQuizIds, schedules } = buildReview({
    quizzes, sessions, bankAttempts: fullBankAttempts, attempts: fullAttempts,
    notebook: allMistakes, includesDetail,
  }, settings, now);

  const workRows = new Map();
  for (const row of [...sessions, ...fullAttempts]) {
    const belongs = row.kind === 'quiz' ? quizIds.has(row.quizId) :
      (!filters.subjectId || row.subjectId === filters.subjectId) &&
        (!filters.chapterId || row.chapterId === filters.chapterId) &&
        (row.details ?? row.items ?? []).some(includesDetail);
    if (belongs) workRows.set(row.id, row);
  }
  const timing = studyTime(workRows.values(), filters);

  const chaptersBySubject = groupBy(chapters, row => row.subjectId);
  const topicsByChapter = groupBy(topics, row => row.chapterId);
  const quizzesBySubject = groupBy(quizzes, row => row.subjectId);
  const quizzesByChapter = groupBy(quizzes, row => row.chapterId);
  const attemptsBySubject = groupBy(bankAttempts, row => row.subjectId);
  const attemptsByChapter = groupBy(bankAttempts, row => row.chapterId);
  const attemptsByQuiz = groupBy(bankAttempts, row => row.quizId);

  function chapterPlanReady(chapter) {
    return chapter.topicsComplete && (topicsByChapter.get(chapter.id) ?? []).some(topic => topic.planned !== false);
  }
  function subjectPlanReady(rows) {
    return rows.length > 0 && rows.every(chapterPlanReady);
  }
  function rowsSummary(rows, attemptRows, detailEvidence) {
    return {
      ...summarizeLifecycle(rows, completed, activeSessions),
      ...attemptScores(attemptRows, filters.scoreMode),
      ...summarizeEvidence(detailEvidence, settings),
      attemptCount: attemptRows.length,
    };
  }

  const bySubject = subjects.map(row => {
    const subjectChapters = chaptersBySubject.get(row.id) ?? [];
    const subjectTopics = subjectChapters.flatMap(chapter => topicsByChapter.get(chapter.id) ?? []);
    return {
      id: row.id, name: row.name, label: row.name, subjectId: row.id,
      ...rowsSummary(quizzesBySubject.get(row.id) ?? [], attemptsBySubject.get(row.id) ?? [], evidence.bySubject.get(row.id)),
      ...coverageCounts(subjectTopics, evidence.coveredTopics, subjectPlanReady(subjectChapters)),
    };
  });
  const byChapter = chapters.map(row => ({
    id: row.id, name: row.name, label: row.name, subjectId: row.subjectId, chapterId: row.id,
    ...rowsSummary(quizzesByChapter.get(row.id) ?? [], attemptsByChapter.get(row.id) ?? [], evidence.byChapter.get(row.id)),
    ...coverageCounts(topicsByChapter.get(row.id) ?? [], evidence.coveredTopics, chapterPlanReady(row)),
  }));
  const chapterMap = new Map(chapters.map(row => [row.id, row]));
  const byTopic = topics.map(row => {
    const key = topicKey(row.chapterId, row.name);
    const chapter = chapterMap.get(row.chapterId);
    const stats = summarizeEvidence(evidence.byTopic.get(key), settings);
    return {
      id: row.id, name: row.name, label: row.name, topic: row.name,
      chapterId: row.chapterId, subjectId: chapter.subjectId,
      ...stats, averageScore: stats.mastery.score,
      ...coverageCounts([row], evidence.coveredTopics, chapterPlanReady(chapter)),
    };
  });
  const dueSet = new Set(reviewQuizIds);
  const byQuiz = quizzes.map(row => {
    const session = activeSessions.get(row.id);
    const history = attemptsByQuiz.get(row.id) ?? [];
    const compared = history.filter(attempt => attempt.version === row.latestVersion)
      .sort((a, b) => a.completedAt - b.completedAt || a.startedAt - b.startedAt || a.id.localeCompare(b.id));
    return {
      id: row.id, name: row.title, label: row.title, quizId: row.id,
      subjectId: row.subjectId, chapterId: row.chapterId,
      ...rowsSummary([row], attemptsByQuiz.get(row.id) ?? [], evidence.byQuiz.get(row.id)),
      coverage: null,
      needsReview: dueSet.has(row.id),
      sessionId: session?.id ?? null,
      progress: session ? quizProgress(session) : null,
      dueAt: schedules.get(row.id)?.dueAt ?? null,
      improvement: compared.length >= 2 ? compared.at(-1).score - compared[0].score : null,
    };
  });
  const weakTopics = byTopic.filter(row => row.mastery.evidenceCount >= settings.minEvidence &&
    row.mastery.score !== null && row.mastery.score < settings.thresholds[2])
    .sort((a, b) => a.mastery.score - b.mastery.score || b.mastery.evidenceCount - a.mastery.evidenceCount ||
      a.label.localeCompare(b.label, 'vi'));
  const outcomes = { correct: overall.correct, incorrect: overall.incorrect, skipped: overall.skipped };
  const summary = {
    subjects: subjects.length,
    ...summarizeLifecycle(quizzes, completed, activeSessions),
    completedInPeriod: completedInPeriod.size,
    ...attemptScores(bankAttempts, filters.scoreMode),
    ...overall,
    ...coverageCounts(topics, evidence.coveredTopics, subjects.length > 0 &&
      subjects.every(row => subjectPlanReady(chaptersBySubject.get(row.id) ?? []))),
    review: reviewQuizIds.length,
    attemptCount: bankAttempts.length + evidence.reviewAttemptCount,
    quizAttemptCount: bankAttempts.length,
    reviewAttemptCount: evidence.reviewAttemptCount,
    durationMs: timing.durationMs,
    weakTopicCount: weakTopics.length,
    weakTopics: weakTopics.length,
  };
  const metrics = {
    summary, bySubject, byChapter, byTopic, byQuiz, reviewQuizIds, weakTopics, outcomes,
    accuracyBreakdown: outcomes,
    trend: scoreTrend(bankAttempts),
    distribution: scoreDistribution(bankAttempts),
    studyTime: { day: timing.day, week: timing.week, month: timing.month },
  };
  return { metrics, mistakes, recommendations };
}
