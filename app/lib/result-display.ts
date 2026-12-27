import type { SessionResult } from './game-data.ts';
import { getReviewErrorMeta, isCompanionErrorCode, isTimeoutErrorCode, rankErrorCodes } from './review-data.ts';

export function usesPotionEvidenceScore(result: SessionResult) {
  return result.gameId === 'potion' && result.detail?.scoringVersion === 'potion-evidence-v1';
}

export function resultScoreLabel(result: SessionResult) {
  if (usesPotionEvidenceScore(result)) return '근거 정렬률';
  if (result.gameId === 'potion') return '결과 적중률';
  if (result.gameId === 'path') return '첫 제출 최대득점률';
  return '정확도';
}

export function resultErrorLabel(result: SessionResult) {
  if (usesPotionEvidenceScore(result)) return '근거 반대·무응답';
  if (result.gameId === 'potion') return '결과 미적중';
  if (result.gameId === 'path') return '첫 제출 최대득점 미달';
  return '오류';
}

export function formatResultScore(result: SessionResult) {
  if (usesPotionEvidenceScore(result) && result.detail?.evidenceTrials === 0) return '—';
  return `${result.accuracy}%`;
}

export const MIN_CONSISTENCY_RESPONSES = 10;
export const MAX_CONSISTENCY_TIMEOUT_RATE = 0.2;

export type ResultConsistency = { value: number | null; note: string };

/** 저장된 일관성 값은 그대로 두고, 표본이 적거나 섞여 뜻이 흔들릴 때만 화면에서 감춘다. */
export function resultConsistency(result: SessionResult): ResultConsistency {
  const meaning = '일관성은 답하는 데 걸린 시간이 얼마나 고른지를 보여 줍니다. 맞고 틀림과는 상관없어요.';
  const detail = result.detail ?? {};
  const trialCount = typeof detail.trialCount === 'number' ? detail.trialCount : 0;
  const responseCount = typeof detail.responseCount === 'number' ? detail.responseCount : result.medianRt ? trialCount : 0;
  if (responseCount < MIN_CONSISTENCY_RESPONSES) {
    return { value: null, note: `${meaning} 이번에는 응답이 ${MIN_CONSISTENCY_RESPONSES}개보다 적어서 표시하지 않았습니다.` };
  }
  const timeouts = result.review?.summary.errorCounts.timeout ?? Math.max(0, trialCount - responseCount);
  if (timeouts / (responseCount + timeouts) > MAX_CONSISTENCY_TIMEOUT_RATE) {
    return { value: null, note: `${meaning} 이번에는 시간 안에 답하지 못한 문제가 많아서 표시하지 않았습니다.` };
  }
  // 숫자 하나만 누르는 문제와 순서대로 모두 누르는 문제는 걸리는 시간 자체가 다르다.
  if (result.gameId === 'number' && detail.practiceFocus !== 'flash' && detail.practiceFocus !== 'rules') {
    return { value: null, note: `${meaning} 숫자 누르기는 두 라운드의 문제 길이가 달라서 한 라운드만 골라 연습할 때 표시합니다.` };
  }
  return { value: result.stability, note: `${meaning} 100%에 가까울수록 문제마다 비슷한 속도로 답했다는 뜻입니다.` };
}

export type ResultCoaching = {
  title: string;
  copy: string;
  /** 코칭에서 다룬 항목 다음으로 많이 나온 것. 같은 문장을 두 번 보여 주지 않는다. */
  next: { label: string; count: number; tip: string } | null;
};

/** 이번 판에서 실제로 많이 나온 오류로 코칭한다. 점검할 항목이 없으면 null. */
export function resultCoaching(result: SessionResult): ResultCoaching | null {
  const summary = result.review?.summary;
  if (!summary) return null;
  const ranked = rankErrorCodes(summary.errorCounts).map(({ errorCode, count }) => ({ errorCode, count, ...getReviewErrorMeta(result.gameId, errorCode) }));
  if (!ranked.length) return null;
  const [top, second] = ranked;
  const next = second ? { label: second.label, count: second.count, tip: second.tip } : null;
  const wrong = ranked.filter(({ errorCode }) => !isCompanionErrorCode(errorCode));
  if (!wrong.length) return { title: '틀린 문제는 없었어요. 이제 조작 수만 줄여 보세요.', copy: top.tip, next };
  if (wrong.every(({ errorCode }) => isTimeoutErrorCode(errorCode))) {
    const title = top.count >= summary.attemptedCount
      ? '시간 안에 답한 문제가 없었어요. 연습 모드에서 제한시간을 늘려 규칙부터 익혀 보세요.'
      : `잘못 고른 답은 없고, 시간 안에 답하지 못한 문제가 ${top.count}개 있었어요.`;
    return { title, copy: top.tip, next };
  }
  const total = result.gameId === 'path' ? `확인 ${summary.attemptedCount}번` : `${summary.attemptedCount}문제`;
  return { title: `이번에 가장 많이 나온 실수는 '${top.label}'입니다. ${total} 중 ${top.count}번이에요.`, copy: top.tip, next };
}
