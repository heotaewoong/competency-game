import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRpsTrials, RPS_MAX_HAND_RUN, RPS_MAX_PERSPECTIVE_RUN, summarizeRpsRounds } from './rps-game.ts';

test('같은 시드는 같은 가위바위보 문항을 만든다', () => {
  assert.deepEqual(buildRpsTrials(15, 20260829), buildRpsTrials(15, 20260829));
  assert.notDeepEqual(buildRpsTrials(15, 20260829), buildRpsTrials(15, 20260830));
});

test('모든 세션에 세 패가 나오고 혼합 단계에는 두 관점이 모두 나온다', () => {
  for (let seed = 1; seed <= 1000; seed += 1) {
    const trials = buildRpsTrials(15, seed);
    assert.deepEqual(new Set(trials.map((trial) => trial.shown)), new Set(['scissors', 'rock', 'paper']));
    const mixed = trials.filter((trial) => trial.phase === '관점 혼합');
    assert.deepEqual(new Set(mixed.map((trial) => trial.unknown)), new Set(['player', 'opponent']));
  }
});

test('물음표 위치에 맞는 이기는 관계를 정답으로 만든다', () => {
  const losesTo = { scissors: 'rock', rock: 'paper', paper: 'scissors' } as const;
  const beats = { scissors: 'paper', rock: 'scissors', paper: 'rock' } as const;
  for (const trial of buildRpsTrials(30, 77)) {
    assert.equal(trial.answer, trial.unknown === 'player' ? losesTo[trial.shown] : beats[trial.shown]);
  }
});

test('잘못된 문항 수를 거부한다', () => {
  assert.throws(() => buildRpsTrials(2, 1), RangeError);
  assert.equal(buildRpsTrials(1, 1, 'player').length, 1);
});

test('연습 집중 유형은 선택한 공식 라운드만 만든다', () => {
  assert.ok(buildRpsTrials(9, 4, 'player').every((trial) => trial.phase === '내 패 찾기' && trial.unknown === 'player'));
  assert.ok(buildRpsTrials(9, 4, 'opponent').every((trial) => trial.phase === '상대 패 찾기' && trial.unknown === 'opponent'));
  const mixed = buildRpsTrials(12, 4, 'mixed');
  assert.ok(mixed.every((trial) => trial.phase === '관점 혼합'));
  assert.deepEqual(new Set(mixed.map((trial) => trial.unknown)), new Set(['player', 'opponent']));
});

const rounds = ['내 패 찾기', '상대 패 찾기', '관점 혼합'] as const;
const byRound = (seed: number, quantity = 30) => rounds.map((phase) => buildRpsTrials(quantity, seed).filter((trial) => trial.phase === phase));
const longestRun = (items: readonly string[]) => items.reduce((state, item, index) => {
  const run = index > 0 && items[index - 1] === item ? state.run + 1 : 1;
  return { run, longest: Math.max(state.longest, run) };
}, { run: 0, longest: 0 }).longest;

test('3라운드 물음표 위치는 앞 문제로 정해지지 않는다', () => {
  // 예전에는 둘씩 끊어 섞어서 짝수 번째가 항상 직전과 반대(1.000)였다.
  let evenOpposite = 0; let evenTotal = 0; let changed = 0; let changeTotal = 0; let threeInARow = 0;
  const seeds = 3000;
  for (let seed = 1; seed <= seeds; seed += 1) {
    const mixed = byRound(seed)[2].map((trial) => trial.unknown);
    for (let index = 1; index < mixed.length; index += 1) {
      const opposite = mixed[index] !== mixed[index - 1];
      changed += Number(opposite); changeTotal += 1;
      if (index % 2 === 1) { evenOpposite += Number(opposite); evenTotal += 1; }
    }
    if (longestRun(mixed) >= 3) threeInARow += 1;
  }
  assert.ok(evenOpposite / evenTotal < 0.62, `짝수 번째 반대 비율 ${evenOpposite / evenTotal}`);
  assert.ok(changed / changeTotal > 0.5 && changed / changeTotal < 0.62, `전환 비율 ${changed / changeTotal}`);
  assert.ok(threeInARow / seeds > 0.4, `같은 관점이 세 번 이어진 세션 ${threeInARow / seeds}`);
});

test('앞의 패와 정답으로 다음 문제를 찍어도 우연 수준이다', () => {
  let determined = 0; let candidates = 0;
  const next = new Map<string, Map<string, number>>();
  for (let seed = 1; seed <= 3000; seed += 1) {
    for (const [round, trials] of byRound(seed).entries()) {
      for (let index = 2; index < trials.length; index += 3) {
        const shown = trials.slice(index - 2, index + 1).map((trial) => trial.shown);
        candidates += 1;
        if (new Set(shown).size === 3) determined += 1;
      }
      for (let index = 1; index < trials.length; index += 1) {
        const key = `${round}:${trials[index - 1].answer}`;
        const answers = next.get(key) ?? new Map<string, number>();
        answers.set(trials[index].answer, (answers.get(trials[index].answer) ?? 0) + 1);
        next.set(key, answers);
      }
    }
  }
  // 예전에는 1.000이었다. 완전히 무작위면 2/9, 개수를 맞추면 그보다 조금 높다.
  assert.ok(determined / candidates < 0.4, `세 패가 한 번씩만 나온 묶음 ${determined / candidates}`);
  for (const [key, answers] of next) {
    const counts = [...answers.values()];
    const best = Math.max(...counts) / counts.reduce((sum, value) => sum + value, 0);
    assert.ok(best < 0.42, `${key} 다음 답을 가장 잘 찍었을 때 ${best}`);
  }
});

test('섞은 뒤에도 라운드마다 개수가 고르고 같은 조건이 너무 길게 이어지지 않는다', () => {
  const spread = (items: readonly string[], values: readonly string[]) => {
    const counts = values.map((value) => items.filter((item) => item === value).length);
    return Math.max(...counts) - Math.min(...counts);
  };
  for (let seed = 1; seed <= 1000; seed += 1) {
    for (const quantity of [9, 15, 30]) {
      for (const trials of byRound(seed, quantity)) {
        assert.ok(spread(trials.map((trial) => trial.shown), ['scissors', 'rock', 'paper']) <= 1);
        assert.ok(longestRun(trials.map((trial) => trial.shown)) <= RPS_MAX_HAND_RUN);
      }
      const mixed = byRound(seed, quantity)[2].map((trial) => trial.unknown);
      assert.ok(spread(mixed, ['player', 'opponent']) <= 1);
      assert.ok(longestRun(mixed) <= RPS_MAX_PERSPECTIVE_RUN);
    }
    const focused = buildRpsTrials(30, seed, 'mixed');
    assert.ok(longestRun(focused.map((trial) => trial.unknown)) <= RPS_MAX_PERSPECTIVE_RUN);
    assert.ok(longestRun(focused.map((trial) => trial.shown)) <= RPS_MAX_HAND_RUN);
  }
});

test('라운드별 정확도와 중앙 반응은 무응답을 시간에서 빼고 계산한다', () => {
  const trials = buildRpsTrials(9, 3);
  const outcomes = [
    { correct: true, rtMs: 500 }, { correct: true, rtMs: 700 }, { correct: false, rtMs: null },
    { correct: true, rtMs: 900 }, { correct: false, rtMs: 1000 }, { correct: false, rtMs: 1400 },
    { correct: false, rtMs: null }, { correct: false, rtMs: null }, { correct: false, rtMs: null },
  ];
  assert.deepEqual(summarizeRpsRounds(trials, outcomes), {
    rpsRound1Accuracy: 67, rpsRound1MedianRt: 600,
    rpsRound2Accuracy: 33, rpsRound2MedianRt: 1000,
    rpsRound3Accuracy: 0,
  });
  assert.deepEqual(summarizeRpsRounds(buildRpsTrials(1, 3, 'opponent'), [{ correct: true, rtMs: 800 }]), { rpsRound2Accuracy: 100, rpsRound2MedianRt: 800 });
});
