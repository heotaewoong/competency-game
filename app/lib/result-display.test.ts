import assert from 'node:assert/strict';
import test from 'node:test';
import type { SessionResult } from './game-data.ts';
import { formatResultScore, resultCoaching, resultConsistency, resultErrorLabel, resultScoreLabel } from './result-display.ts';

function result(overrides: Partial<SessionResult> = {}): SessionResult {
  return {
    id: 'session-1',
    gameId: 'rps',
    accuracy: 75,
    medianRt: 520,
    stability: 80,
    errors: 1,
    completedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  };
}

test('새 마법약 기록은 근거 점수 이름과 판정 보류 표기를 사용한다', () => {
  const potion = result({
    gameId: 'potion',
    accuracy: 0,
    detail: { scoringVersion: 'potion-evidence-v1', evidenceTrials: 0 },
  });
  assert.equal(resultScoreLabel(potion), '근거 정렬률');
  assert.equal(resultErrorLabel(potion), '근거 반대·무응답');
  assert.equal(formatResultScore(potion), '—');
});

test('이전 마법약 기록과 길 만들기 최대득점 의미를 구분한다', () => {
  const legacyPotion = result({ gameId: 'potion', accuracy: 64 });
  const path = result({ gameId: 'path', accuracy: 80 });
  assert.equal(resultScoreLabel(legacyPotion), '결과 적중률');
  assert.equal(formatResultScore(legacyPotion), '64%');
  assert.equal(resultScoreLabel(path), '첫 제출 최대득점률');
  assert.equal(resultErrorLabel(path), '첫 제출 최대득점 미달');
});

function reviewed(gameId: SessionResult['gameId'], attemptedCount: number, wrong: number, errorCounts: Record<string, number>): SessionResult {
  return result({ gameId, review: { version: 2, gameId, attempts: [], summary: { attemptedCount, correctCount: attemptedCount - wrong, neutralCount: 0, reviewPointCount: wrong, errorCounts, omittedDetailCount: 0, coverage: 'sampled' } } });
}

test('일관성은 응답이 10개 이상이고 시간 초과가 적을 때만 보여 준다', () => {
  const shown = (detail: Record<string, string | number>) => resultConsistency(result({ detail })).value;
  assert.equal(shown({ trialCount: 30, responseCount: 30 }), 80);
  assert.equal(shown({ trialCount: 30, responseCount: 25 }), 80);
  assert.equal(shown({ trialCount: 30, responseCount: 2 }), null);
  assert.equal(shown({ trialCount: 9, responseCount: 9 }), null);
  assert.equal(shown({ trialCount: 30, responseCount: 15 }), null);
  assert.match(resultConsistency(result({ detail: { trialCount: 30, responseCount: 15 } })).note, /시간 안에 답하지 못한/);
  assert.match(resultConsistency(result({ detail: { trialCount: 30, responseCount: 30 } })).note, /얼마나 고른지/);
});

test('두 라운드가 섞인 숫자 누르기는 일관성을 감추고 한 라운드만 연습하면 보여 준다', () => {
  const number = (practiceFocus?: string) => resultConsistency(result({ gameId: 'number', detail: { trialCount: 12, responseCount: 12, ...(practiceFocus ? { practiceFocus } : {}) } })).value;
  assert.equal(number(), null);
  assert.equal(number('full'), null);
  assert.equal(number('flash'), 80);
});

test('코칭은 이번 판에서 가장 많이 나온 오류의 이름과 조언을 쓴다', () => {
  const coaching = resultCoaching(reviewed('rps', 30, 5, { 'rps-tie': 1, 'rps-loss': 3, timeout: 1 }));
  assert.match(coaching?.title ?? '', /지는 관계 선택.*30문제 중 3번/);
  // 원래 기대값은 /승리 고리/였다. 짐·비김 조언이 서로 바뀌어 있던 것을 고치면서 '지는 패' 조언이 물음표 위치 확인으로 바뀌었다.
  assert.match(coaching?.copy ?? '', /물음표 위치/);
  assert.equal(coaching?.next?.label, '비기는 패 선택');
  assert.notEqual(coaching?.next?.tip, coaching?.copy);
});

test('시간 초과만 있을 때와 맞혔지만 조작만 많을 때는 틀린 이유로 말하지 않는다', () => {
  assert.match(resultCoaching(reviewed('rps', 30, 30, { timeout: 30 }))?.title ?? '', /시간 안에 답한 문제가 없었어요/);
  assert.match(resultCoaching(reviewed('rps', 30, 4, { timeout: 4 }))?.title ?? '', /답하지 못한 문제가 4개/);
  assert.match(resultCoaching(reviewed('rotation', 10, 0, { 'rotation-redundant': 2 }))?.title ?? '', /틀린 문제는 없었어요/);
  // 조작 점검은 맞힌 문제에도 붙으므로 실제로 틀린 이유가 먼저다.
  assert.match(resultCoaching(reviewed('rotation', 10, 2, { 'rotation-redundant': 5, 'rotation-angle': 2 }))?.title ?? '', /회전 각도 보정/);
  assert.equal(resultCoaching(reviewed('rps', 30, 0, {})), null);
});
