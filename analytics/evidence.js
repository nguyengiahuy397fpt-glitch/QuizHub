export function topicKey(chapterId, topic) {
  return JSON.stringify([chapterId, topic.normalize('NFC').trim().toLocaleLowerCase('vi')]);
}

export function questionKey(detail, separateVersions = false) {
  const keys = [detail.quizId, detail.questionId];
  if (separateVersions) keys.push(detail.version);
  return JSON.stringify(keys);
}

export function percent(numerator, denominator) {
  return denominator > 0 ? numerator / denominator * 100 : null;
}

export function chronological(a, b) {
  return a.completedAt - b.completedAt || a.startedAt - b.startedAt || a.id.localeCompare(b.id);
}

export function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function mean(values) {
  return values.length ? values.reduce((sum, item) => sum + item, 0) / values.length : null;
}

export function attemptScores(attempts, method = 'latest') {
  const byQuiz = new Map();
  for (const row of attempts) {
    const stats = byQuiz.get(row.quizId);
    if (!stats) {
      byQuiz.set(row.quizId, { first: row, latest: row, best: row });
      continue;
    }
    if (chronological(row, stats.first) < 0) stats.first = row;
    if (chronological(row, stats.latest) > 0) stats.latest = row;
    if (row.score > stats.best.score) stats.best = row;
  }
  const perQuiz = [...byQuiz.values()];
  const highest = perQuiz.reduce((best, row) => Math.max(best, row.best.score), -Infinity);
  const averages = {
    latest: mean(perQuiz.map(row => row.latest.score)),
    all: mean(attempts.map(row => row.score)),
    first: mean(perQuiz.map(row => row.first.score)),
    best: mean(perQuiz.map(row => row.best.score)),
  };
  return {
    averageScore: Object.hasOwn(averages, method) ? averages[method] : averages.latest,
    averageLatest: averages.latest,
    averageAll: averages.all,
    averageFirst: averages.first,
    averageBest: averages.best,
    bestScore: Number.isFinite(highest) ? highest : null,
  };
}

export function createEvidence() {
  return { correct: 0, incorrect: 0, skipped: 0, latest: new Map() };
}

export function addEvidence(evidence, detail, attempt, bank) {
  evidence[detail.status]++;
  if (!bank) return;
  const key = questionKey(detail);
  const previous = evidence.latest.get(key);
  if (!previous || chronological(previous.attempt, attempt) <= 0) {
    evidence.latest.set(key, { detail, attempt });
  }
}

export function summarizeEvidence(data, settings) {
  const { correct, incorrect, skipped, latest } = data ?? createEvidence();
  let evidenceCount = 0;
  let earned = 0;
  let possible = 0;
  for (const { detail } of latest.values()) {
    evidenceCount += Number(detail.status !== 'skipped');
    earned += detail.earnedPoints;
    possible += detail.maxPoints;
  }
  const score = possible > 0 ? earned * 10 / possible : null;
  const mastery = { score, evidenceCount, label: 'Chưa đánh giá' };
  const meetsEvidence = evidenceCount >= settings.minEvidence;
  if (latest.size && !meetsEvidence) mastery.label = 'Chưa đủ dữ liệu';
  if (meetsEvidence && score !== null) {
    const names = ['Thành thạo', 'Tốt', 'Khá', 'Chưa vững'];
    const level = settings.thresholds.findIndex(threshold => score >= threshold);
    mastery.label = names[level] ?? 'Yếu';
  }
  const answered = correct + incorrect;
  return {
    correct, incorrect, skipped, answered, evidenceCount, evidence: evidenceCount,
    accuracy: percent(correct, answered + skipped),
    answeredAccuracy: percent(correct, answered),
    mastery,
  };
}

export function summarizeLifecycle(quizzes, completed, active) {
  let done = 0;
  let ongoing = 0;
  let retakes = 0;
  for (const quiz of quizzes) {
    const hasAttempt = completed.has(quiz.id);
    done += Number(hasAttempt);
    if (!active.has(quiz.id)) continue;
    ongoing++;
    retakes += Number(hasAttempt);
  }
  const primaryInProgress = ongoing - retakes;
  return {
    totalQuizzes: quizzes.length,
    completed: done,
    inProgress: ongoing,
    primaryInProgress,
    retakeCount: retakes,
    notStarted: quizzes.length - done - primaryInProgress,
    completionRate: percent(done, quizzes.length),
  };
}
