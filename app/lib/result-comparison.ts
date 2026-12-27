import type { GameId, SessionResult } from './game-data';

export type ResultMode = 'practice' | 'simulation' | 'unknown';
// v5: 약속 메뉴 정답 자리, 회전 미완료 처리, 문항 섞는 방식이 바뀌어 v4 점수와 같은 조건으로 비교하지 않는다.
export const SIMULATION_PRESET_VERSION = 'public-rules-training-v5-2026-12';
type ComparisonDetailKey =
  | 'quantity' | 'paceMs' | 'practiceFocus' | 'evidenceHint' | 'scoringVersion'
  | 'rotationContent' | 'rotationLetters' | 'rotationTargetIds' | 'previewUsed' | 'rotationPhaseCount' | 'rotationPhaseDurationMs'
  | 'appointmentRounds' | 'guidedPacing'
  | 'nbackTask' | 'nbackGroupSetting' | 'nbackProgression' | 'nbackNameLabels' | 'nbackMnemonics'
  | 'accessibilityProfile'
  | 'simulationPresetVersion';

const comparisonDetailKeys: readonly ComparisonDetailKey[] = [
  'quantity', 'paceMs', 'practiceFocus', 'evidenceHint', 'scoringVersion',
  'rotationContent', 'rotationLetters', 'rotationTargetIds', 'previewUsed', 'rotationPhaseCount', 'rotationPhaseDurationMs',
  'appointmentRounds', 'guidedPacing',
  'nbackTask', 'nbackGroupSetting', 'nbackProgression', 'nbackNameLabels', 'nbackMnemonics',
  'accessibilityProfile',
  'simulationPresetVersion',
];

const practiceSpecificKeys: Record<GameId, readonly ComparisonDetailKey[]> = {
  rps: ['practiceFocus', 'guidedPacing'],
  rotation: ['rotationContent', 'rotationLetters', 'rotationTargetIds', 'previewUsed', 'guidedPacing'],
  appointment: ['appointmentRounds', 'guidedPacing'],
  path: ['practiceFocus', 'guidedPacing'],
  potion: ['practiceFocus', 'evidenceHint', 'scoringVersion', 'guidedPacing'],
  nback: ['nbackTask', 'nbackGroupSetting', 'nbackProgression', 'nbackNameLabels', 'nbackMnemonics', 'guidedPacing'],
  number: ['practiceFocus', 'guidedPacing'],
  count: ['practiceFocus', 'guidedPacing'],
  mouse: ['practiceFocus', 'guidedPacing'],
};

const simulationSpecificKeys: Partial<Record<GameId, readonly ComparisonDetailKey[]>> = {
  rotation: ['rotationContent', 'rotationLetters', 'rotationTargetIds', 'previewUsed', 'rotationPhaseCount', 'rotationPhaseDurationMs'],
  appointment: ['appointmentRounds'],
  nback: ['nbackTask', 'nbackGroupSetting', 'nbackProgression'],
  potion: ['scoringVersion'],
};

export function getResultMode(result: SessionResult): ResultMode {
  const value = result.detail?.sessionMode;
  if (typeof value !== 'string') return 'unknown';
  if (value.includes('실전') || value === 'simulation') return 'simulation';
  if (value.includes('연습') || value === 'practice') return 'practice';
  return 'unknown';
}

function hasUsableDetail(detail: Record<string, string | number>, key: ComparisonDetailKey) {
  const value = detail[key];
  if (key === 'quantity' || key === 'paceMs' || key === 'rotationPhaseCount' || key === 'rotationPhaseDurationMs') return typeof value === 'number' && Number.isFinite(value);
  return typeof value === 'string' && value.trim().length > 0;
}

/** 설정이 같아도 최고 기록 비교에서 빼는 이유. 수동 멈춤은 실전형에서만 기록된다. */
export function getComparisonExclusion(result: SessionResult): 'visibility' | 'manual-pause' | null {
  const { visibilityPauses, manualPauses } = result.detail ?? {};
  if (typeof visibilityPauses === 'number' && visibilityPauses > 0) return 'visibility';
  if (typeof manualPauses === 'number' && manualPauses > 0) return 'manual-pause';
  return null;
}

/** Returns null when a legacy record lacks enough metadata for a fair claim
 * that another session used the same settings. */
export function getResultComparisonKey(result: SessionResult) {
  const mode = getResultMode(result);
  if (mode === 'unknown') return null;
  const detail = result.detail ?? {};
  if (getComparisonExclusion(result)) return null;
  const requiredKeys = mode === 'practice'
    ? (['quantity', 'paceMs', ...practiceSpecificKeys[result.gameId]] as const)
    : (['quantity', 'paceMs', 'simulationPresetVersion', ...(simulationSpecificKeys[result.gameId] ?? [])] as const);
  if (requiredKeys.some((key) => !hasUsableDetail(detail, key))) return null;

  return JSON.stringify([
    mode,
    ...comparisonDetailKeys.map((key) => detail[key] ?? null),
  ]);
}

export type ModeBest = {
  best: number;
  /** 비교할 수 있는 판 수. */
  count: number;
  /** 최고 점수가 이 모드의 가장 최근 설정이 아닌 다른 설정에서 나왔다. */
  fromOtherSettings: boolean;
};

/**
 * 마지막 한 판의 모드나 설정과 상관없이 그 모드의 최고 점수를 찾는다. 점수 정의가 다른 기록은 섞지 않고,
 * 설정이 바뀐 뒤의 최고 점수는 다른 설정에서 나왔다고 표시할 수 있게 알려 준다.
 */
export function summarizeModeBest(sessions: readonly SessionResult[], mode: 'practice' | 'simulation'): ModeBest | null {
  const comparable = sessions.flatMap((result) => {
    if (getResultMode(result) !== mode || (result.gameId === 'potion' && result.detail?.evidenceTrials === 0)) return [];
    const key = getResultComparisonKey(result);
    return key ? [{ result, key }] : [];
  }).sort((left, right) => Date.parse(right.result.completedAt) - Date.parse(left.result.completedAt));
  const latest = comparable[0];
  if (!latest) return null;
  const sameScoring = comparable.filter(({ result }) => result.detail?.scoringVersion === latest.result.detail?.scoringVersion);
  const best = Math.max(...sameScoring.map(({ result }) => result.accuracy));
  return {
    best,
    count: sameScoring.length,
    fromOtherSettings: !sameScoring.some(({ result, key }) => key === latest.key && result.accuracy === best),
  };
}
