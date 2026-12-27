import assert from 'node:assert/strict';
import test from 'node:test';
import type { GameId, SessionResult } from './game-data.ts';
import { chooseTrainingRecommendation, onboardingGameOrder, summarizeRecentErrors } from './training-recommendation.ts';

function result(gameId: GameId, completedAt: string): SessionResult {
  return { id: `${gameId}-${completedAt}`, gameId, completedAt, accuracy: 80, medianRt: 900, stability: 70, errors: 1 };
}

test('첫 방문과 미연습 게임은 쉬운 조작 순서로 추천한다', () => {
  assert.deepEqual(chooseTrainingRecommendation([], []), { gameId: 'rps', reason: 'first-session' });
  assert.deepEqual(chooseTrainingRecommendation([result('rps', '2026-09-01T00:00:00.000Z')], []), { gameId: 'number', reason: 'unpracticed' });
});

test('모든 게임을 해본 뒤에는 두 세션 이상 반복된 오류를 우선한다', () => {
  const results = onboardingGameOrder.map((gameId, index) => result(gameId, `2026-08-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`));
  const recommendation = chooseTrainingRecommendation(results, [{ gameId: 'nback', label: '간격 혼동', count: 3, sessionCount: 2 }]);
  assert.equal(recommendation.gameId, 'nback');
  assert.equal(recommendation.reason, 'recurring-error');
  assert.equal(recommendation.error?.label, '간격 혼동');
});

test('한 세션의 오류는 약점으로 단정하지 않고 가장 오래 쉰 게임을 고른다', () => {
  const results = onboardingGameOrder.map((gameId, index) => result(gameId, `2026-08-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`));
  const recommendation = chooseTrainingRecommendation(results, [{ gameId: 'nback', label: '간격 혼동', count: 1, sessionCount: 1 }]);
  assert.deepEqual(recommendation, { gameId: 'rps', reason: 'least-recent' });
});

let clock = Date.UTC(2026, 9, 1);
function played(gameId: GameId, attemptedCount: number, errorCounts: Record<string, number>): SessionResult {
  clock += 60_000;
  const wrong = Object.values(errorCounts).reduce((sum, count) => sum + count, 0);
  return {
    ...result(gameId, new Date(clock).toISOString()),
    accuracy: Math.round(((attemptedCount - wrong) / attemptedCount) * 100),
    review: { version: 2, gameId, attempts: [], summary: { attemptedCount, correctCount: attemptedCount - wrong, neutralCount: 0, reviewPointCount: wrong, errorCounts, omittedDetailCount: attemptedCount, coverage: 'sampled' } },
  };
}
const recommend = (results: SessionResult[]) => chooseTrainingRecommendation(results, summarizeRecentErrors(results));
const onceEach = () => onboardingGameOrder.map((gameId) => played(gameId, 20, {}));

test('많이 한 게임보다 최근 오류율이 높은 게임을 추천한다', () => {
  const results = [...onceEach(),
    ...Array.from({ length: 12 }, () => played('rps', 20, { 'rps-loss': 1 })),
    played('rotation', 10, { 'rotation-angle': 5 }), played('rotation', 10, { 'rotation-angle': 5 }),
    played('count', 20, {})];
  const recommendation = recommend(results);
  assert.equal(recommendation.gameId, 'rotation');
  assert.equal(recommendation.error?.rate, 25);
  assert.equal(recommendation.error?.count, 10);
  assert.equal(recommendation.error?.attemptedCount, 40);
});

test('최근 2판에 나오지 않은 오류로는 추천하지 않는다', () => {
  const missed = [played('mouse', 10, { 'mouse-miss': 5 }), played('mouse', 10, { 'mouse-miss': 5 })];
  assert.equal(recommend([...onceEach(), ...missed, played('rps', 20, {})]).gameId, 'mouse');
  const recovered = [...onceEach(), ...missed, played('mouse', 10, {}), played('mouse', 10, {}), played('rps', 20, {})];
  assert.notEqual(recommend(recovered).reason, 'recurring-error');
  const switched = summarizeRecentErrors([played('mouse', 10, { 'mouse-miss': 9 }), played('mouse', 10, { 'mouse-false-alarm': 2 }), played('mouse', 10, { 'mouse-false-alarm': 2 })]);
  assert.equal(switched[0].label, '빈 칸에서 찾았다고 판단');
});

test('같은 게임은 두 판까지만 이어서 추천하고 다음으로 약한 게임을 권한다', () => {
  const results = [...onceEach(), ...onceEach(), played('nback', 20, { 'nback-miss': 6 }), played('nback', 20, { 'nback-miss': 6 }), played('rotation', 10, { 'rotation-angle': 8 }), played('rotation', 10, { 'rotation-angle': 8 })];
  const recommendation = recommend(results);
  assert.equal(recommendation.gameId, 'nback');
  assert.equal(recommendation.restedGameId, 'rotation');
  assert.equal(recommend([...results, played('nback', 20, { 'nback-miss': 6 })]).gameId, 'rotation');
});

test('약한 게임을 두 판 이어서 했으면 한 판만 한 게임부터 비교할 기록을 채운다', () => {
  const results = [...onceEach(), played('rotation', 10, { 'rotation-angle': 8 }), played('rotation', 10, { 'rotation-angle': 8 })];
  assert.deepEqual(recommend(results), { gameId: 'rps', reason: 'needs-more-data', restedGameId: 'rotation' });
});

test('오류율이 10% 미만이면 약점으로 보지 않고 오래 쉰 게임을 고른다', () => {
  const results = [...onceEach(), ...Array.from({ length: 3 }, () => played('rps', 50, { 'rps-loss': 1 })), played('count', 20, {})];
  assert.deepEqual(recommend(results), { gameId: 'number', reason: 'least-recent' });
});

test('추천만 계속 따라가도 한 게임에 갇히지 않고 약한 게임이 더 자주 나온다', () => {
  const errorRate: Record<GameId, number> = { rps: 0.05, rotation: 0.35, appointment: 0.25, path: 0.4, potion: 0.25, nback: 0.45, number: 0.08, count: 0.12, mouse: 0.3 };
  const code: Record<GameId, string> = { rps: 'rps-loss', rotation: 'rotation-angle', appointment: 'appointment-not-common', path: 'path-route', potion: 'potion-evidence-opposed', nback: 'nback-miss', number: 'number-order', count: 'count-side', mouse: 'mouse-miss' };
  let state = 20261227;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const totals = new Map<GameId, number>();
  let topShare = 0;
  const users = 200;
  for (let user = 0; user < users; user += 1) {
    const results: SessionResult[] = [];
    const picks: GameId[] = [];
    for (let index = 0; index < 40; index += 1) {
      const { gameId } = recommend(results);
      picks.push(gameId);
      const wrong = Array.from({ length: 15 }, random).filter((value) => value < errorRate[gameId]).length;
      results.push(played(gameId, 15, wrong ? { [code[gameId]]: wrong } : {}));
    }
    for (let index = 2; index < picks.length; index += 1) assert.ok(new Set(picks.slice(index - 2, index + 1)).size > 1, '세 판 연속 같은 게임');
    const later = picks.slice(9);
    const counts = new Map<GameId, number>();
    later.forEach((gameId) => { counts.set(gameId, (counts.get(gameId) ?? 0) + 1); totals.set(gameId, (totals.get(gameId) ?? 0) + 1); });
    topShare += Math.max(...counts.values()) / later.length;
  }
  assert.ok(topShare / users < 0.7, `한 게임 비율 평균 ${topShare / users}`);
  assert.ok((totals.get('nback') ?? 0) > (totals.get('rps') ?? 0) * 3, JSON.stringify([...totals]));
});
