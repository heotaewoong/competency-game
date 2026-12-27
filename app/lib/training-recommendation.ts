import type { GameId, SessionResult } from './game-data';
import { MIN_NOTABLE_ERROR_RATE, getReviewErrorMeta, isCompanionErrorCode, rankErrorCodes } from './review-data.ts';

export const onboardingGameOrder: readonly GameId[] = [
  'rps', 'number', 'count', 'rotation', 'potion', 'mouse', 'appointment', 'path', 'nback',
];

export type RecommendationReason = 'first-session' | 'unpracticed' | 'recurring-error' | 'needs-more-data' | 'least-recent';

export type RecommendationError = {
  gameId: GameId;
  label: string;
  count: number;
  sessionCount: number;
  /** 최근 판들의 오류율(%). 값이 있으면 이 값이 높은 게임부터 추천한다. */
  rate?: number;
  attemptedCount?: number;
};

export type TrainingRecommendation = {
  gameId: GameId;
  reason: RecommendationReason;
  error?: RecommendationError;
  /** 오류율은 더 높지만 방금 연속으로 연습해서 이번에는 건너뛴 게임. */
  restedGameId?: GameId;
};

export const RECENT_SESSION_WINDOW = 3;
export const MAX_CONSECUTIVE_GAME_SESSIONS = 2;

function completedAt(result: SessionResult) {
  const value = Date.parse(result.completedAt);
  return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY;
}

function newestFirst(results: readonly SessionResult[]) {
  return [...results].sort((left, right) => completedAt(right) - completedAt(left));
}

/**
 * 게임별 최근 3판의 오류율을 구한다. 많이 연습한 게임이 유리해지지 않도록 누적 횟수는 보지 않고,
 * 최근 2판에 나오지 않은 오류는 이미 고친 것으로 보고 뺀다.
 */
export function summarizeRecentErrors(results: readonly SessionResult[]): RecommendationError[] {
  const recentByGame = new Map<GameId, SessionResult[]>();
  newestFirst(results).forEach((result) => {
    if (!result.review?.summary.attemptedCount) return;
    const recent = recentByGame.get(result.gameId) ?? [];
    if (recent.length < RECENT_SESSION_WINDOW) recentByGame.set(result.gameId, [...recent, result]);
  });
  return [...recentByGame].flatMap(([gameId, sessions]): RecommendationError[] => {
    const summaries = sessions.map((session) => session.review!.summary);
    const wrongCounts = summaries.map((summary) => Math.max(0, summary.attemptedCount - summary.correctCount - summary.neutralCount));
    const activeCodes = new Set(summaries.slice(0, 2).flatMap((summary) => Object.keys(summary.errorCounts).filter((code) => summary.errorCounts[code] > 0)));
    const activeCounts: Record<string, number> = {};
    activeCodes.forEach((code) => {
      if (!isCompanionErrorCode(code)) activeCounts[code] = summaries.reduce((sum, summary) => sum + (summary.errorCounts[code] ?? 0), 0);
    });
    const [top] = rankErrorCodes(activeCounts);
    if (!top) return [];
    const count = wrongCounts.reduce((sum, value) => sum + value, 0);
    const attemptedCount = summaries.reduce((sum, summary) => sum + summary.attemptedCount, 0);
    return [{
      gameId,
      label: getReviewErrorMeta(gameId, top.errorCode).label,
      count,
      sessionCount: wrongCounts.filter((value) => value > 0).length,
      rate: Math.round((count / attemptedCount) * 100),
      attemptedCount,
    }];
  }).sort((left, right) => right.rate! - left.rate! || right.count - left.count);
}

/** 가장 최근 판부터 같은 게임이 몇 판 이어졌는지 보고, 한도에 닿으면 그 게임을 돌려준다. */
function gameToRest(results: readonly SessionResult[]): GameId | null {
  const latest = newestFirst(results).slice(0, MAX_CONSECUTIVE_GAME_SESSIONS);
  return latest.length === MAX_CONSECUTIVE_GAME_SESSIONS && latest.every(({ gameId }) => gameId === latest[0].gameId) ? latest[0].gameId : null;
}

/** Picks a transparent next exercise without treating the latest click or a
 * single noisy result as a personalised weakness. */
export function chooseTrainingRecommendation(
  results: readonly SessionResult[],
  recurringErrors: readonly RecommendationError[],
  availableGames: readonly GameId[] = onboardingGameOrder,
): TrainingRecommendation {
  const available = new Set(availableGames);
  const fallback = onboardingGameOrder.find((gameId) => available.has(gameId)) ?? availableGames[0] ?? 'rps';
  if (!results.length) return { gameId: fallback, reason: 'first-session' };

  const practiced = new Set(results.map((result) => result.gameId));
  const unpracticed = onboardingGameOrder.find((gameId) => available.has(gameId) && !practiced.has(gameId));
  if (unpracticed) return { gameId: unpracticed, reason: 'unpracticed' };

  const repeated = recurringErrors.filter((error) => available.has(error.gameId) && error.sessionCount >= 2 && error.count >= 2
    && (error.rate === undefined || error.rate >= MIN_NOTABLE_ERROR_RATE))
    .sort((left, right) => (right.rate ?? 0) - (left.rate ?? 0));
  const restedGameId = gameToRest(results);
  const lastPlayed = new Map<GameId, number>();
  results.forEach((result) => lastPlayed.set(result.gameId, Math.max(lastPlayed.get(result.gameId) ?? Number.NEGATIVE_INFINITY, completedAt(result))));
  const byLeastRecent = [...availableGames].sort((left, right) => (lastPlayed.get(left) ?? Number.NEGATIVE_INFINITY) - (lastPlayed.get(right) ?? Number.NEGATIVE_INFINITY));

  // 한 판만 한 게임은 약한지 비교할 수 없다. 약한 게임을 쉬는 차례에 먼저 채워야
  // 앞에서 약점으로 잡힌 게임끼리만 번갈아 추천되는 일이 없다.
  if (restedGameId && repeated.some((error) => error.gameId === restedGameId)) {
    const undersampled = byLeastRecent.find((gameId) => results.filter((result) => result.gameId === gameId).length < 2);
    if (undersampled) return { gameId: undersampled, reason: 'needs-more-data', restedGameId };
  }
  const next = repeated.find((error) => error.gameId !== restedGameId);
  if (next) return { gameId: next.gameId, reason: 'recurring-error', error: next, ...(restedGameId && repeated[0] !== next ? { restedGameId } : {}) };

  return { gameId: byLeastRecent[0] ?? fallback, reason: 'least-recent' };
}
