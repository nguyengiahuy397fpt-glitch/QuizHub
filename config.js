export const DEFAULT_PREFERENCES = Object.freeze({
  id: 'preferences',
  semesterId: '2026-2027-hk2',
  intervals: [1, 3, 7, 14, 30],
  thresholds: [9, 8, 6.5, 5],
  minEvidence: 8,
  lowScore: 6.5,
  backupDays: 14,
});

export const DIFFICULTIES = { easy: 'Dễ', medium: 'Vừa', hard: 'Khó', mixed: 'Tổng hợp' };
export const MODE_NAMES = { practice: 'Luyện tập', exam: 'Thi thử' };

export function preferences(data) {
  return { ...DEFAULT_PREFERENCES, ...data.settings?.find(item => item.id === 'preferences') };
}
