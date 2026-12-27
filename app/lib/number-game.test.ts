import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNumberRounds, classifyNumberInputError, describeNumberError, numberExpected, numberParticle, numberRoundPosition, numberRuleSentence, summarizeNumberRounds, type NumberRound } from './number-game.ts';

test('같은 시드는 같은 숫자 라운드를 만든다', () => {
  assert.deepEqual(buildNumberRounds(10, 91), buildNumberRounds(10, 91));
});

test('전반은 강조 숫자, 후반은 건너뛰기·두 번 누르기로 구성한다', () => {
  const rounds = buildNumberRounds(10, 17);
  assert.ok(rounds.slice(0, 5).every((round) => round.mode === 'flash'));
  assert.ok(rounds.slice(5).every((round) => round.mode === 'rules' && round.skip !== null && round.double.length === 2));
});

test('1라운드는 매 문항 숫자판을 섞고 점등 숫자 하나만 누르게 한다', () => {
  const rounds = buildNumberRounds(10, 17).filter((round) => round.mode === 'flash');
  assert.ok(rounds.every((round) => numberExpected(round).length === 1 && numberExpected(round)[0] === round.target));
  assert.ok(rounds.every((round) => round.board.toSorted((a, b) => a - b).join(',') === '1,2,3,4,5,6,7,8,9'));
  assert.ok(rounds.some((round) => round.board.join(',') !== '1,2,3,4,5,6,7,8,9'));
});

test('짧은 점등 세션에서는 같은 목표 숫자를 반복하지 않는다', () => {
  for (let seed = 1; seed <= 500; seed += 1) {
    const targets = buildNumberRounds(6, seed, 'flash').map((round) => round.target);
    assert.equal(new Set(targets).size, targets.length);
  }
});

test('긴 점등 세션에서도 숫자별 출현 횟수 차이는 하나 이하다', () => {
  const targets = buildNumberRounds(20, 38464, 'flash').map((round) => round.target);
  const counts = Array.from({ length: 9 }, (_, index) => targets.filter((target) => target === index + 1).length);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
});

test('연습 집중 유형은 선택한 라운드만 만든다', () => {
  assert.ok(buildNumberRounds(5, 8, 'flash').every((round) => round.mode === 'flash'));
  assert.ok(buildNumberRounds(5, 8, 'rules').every((round) => round.mode === 'rules'));
});

test('홀수·짝수 전체 세션에서 라운드 번호와 라운드 내 진행을 분리한다', () => {
  const even = buildNumberRounds(10, 17);
  assert.deepEqual(numberRoundPosition(even, 0), { round: 1, index: 1, total: 5, startsRound: true, endsRound: false });
  assert.deepEqual(numberRoundPosition(even, 4), { round: 1, index: 5, total: 5, startsRound: false, endsRound: true });
  assert.deepEqual(numberRoundPosition(even, 5), { round: 2, index: 1, total: 5, startsRound: true, endsRound: false });

  const odd = buildNumberRounds(5, 23);
  assert.deepEqual(numberRoundPosition(odd, 1), { round: 1, index: 2, total: 2, startsRound: false, endsRound: true });
  assert.deepEqual(numberRoundPosition(odd, 2), { round: 2, index: 1, total: 3, startsRound: true, endsRound: false });
  assert.deepEqual(numberRoundPosition(odd, 4), { round: 2, index: 3, total: 3, startsRound: false, endsRound: true });
});

test('집중 연습도 원래 라운드 번호를 유지한다', () => {
  const flash = buildNumberRounds(3, 8, 'flash');
  const rules = buildNumberRounds(3, 8, 'rules');
  assert.deepEqual(numberRoundPosition(flash, 0), { round: 1, index: 1, total: 3, startsRound: true, endsRound: false });
  assert.deepEqual(numberRoundPosition(rules, 0), { round: 2, index: 1, total: 3, startsRound: true, endsRound: false });
  assert.throws(() => numberRoundPosition(rules, 3), RangeError);
});

test('건너뛸 숫자는 빠지고 두 번 누를 숫자는 정확히 두 번 나온다', () => {
  for (const round of buildNumberRounds(10, 37).filter((item) => item.mode === 'rules')) {
    const expected = numberExpected(round);
    assert.equal(expected.includes(round.skip!), false);
    for (const value of round.double) assert.equal(expected.filter((item) => item === value).length, 2);
  }
});

test('잘못된 라운드 수를 거부한다', () => {
  assert.throws(() => buildNumberRounds(1, 1), RangeError);
  assert.throws(() => buildNumberRounds(2.5, 1), RangeError);
  assert.equal(buildNumberRounds(1, 1, 'flash').length, 1);
});

test('일반 숫자 반복 오답을 두 번 누르기 초과로 잘못 분류하지 않는다', () => {
  const round: NumberRound = { mode: 'rules', board: [1, 2, 3, 4, 5, 6, 7, 8, 9], target: null, skip: 9, double: [2, 7] };
  const expected = numberExpected(round);
  assert.equal(classifyNumberInputError(round, expected, 1, 1), 'number-order');
  assert.equal(classifyNumberInputError(round, expected, 3, 2), 'number-extra');
  assert.equal(classifyNumberInputError(round, expected, 2, 3), 'number-double-miss');
  assert.equal(classifyNumberInputError(round, expected, 0, 9), 'number-skip');
});

const sessionSeeds = Array.from({ length: 4000 }, (_, index) => Math.imul(index + 1, 2654435761) >>> 0);

test('숫자판은 칸마다 독립으로 섞여 직전 숫자가 남는 비율이 9분의 1에 가깝다', () => {
  // 수정 전에는 오른쪽 아래 칸 숫자가 98.9% 그대로였고 가운데 칸도 52.4%였다.
  const repeated = Array.from({ length: 9 }, () => 0);
  const frozen = Array.from({ length: 9 }, () => 0);
  for (const seed of sessionSeeds) {
    const boards = buildNumberRounds(12, seed).map((round) => round.board);
    for (let cell = 0; cell < 9; cell += 1) {
      for (let index = 1; index < boards.length; index += 1) if (boards[index][cell] === boards[index - 1][cell]) repeated[cell] += 1;
      if (boards.every((board) => board[cell] === boards[0][cell])) frozen[cell] += 1;
    }
  }
  repeated.forEach((count, cell) => {
    const rate = count / (sessionSeeds.length * 11);
    assert.ok(Math.abs(rate - 1 / 9) < .015, `${cell + 1}번째 칸 반복 ${rate}`);
  });
  assert.deepEqual(frozen, Array.from({ length: 9 }, () => 0));
});

test('불이 들어오는 칸은 아홉 칸에 고르게 나온다', () => {
  // 수정 전에는 오른쪽 아래 칸에 불이 들어온 비율이 0.2%였다.
  const lit = Array.from({ length: 9 }, () => 0);
  for (const seed of sessionSeeds) for (const round of buildNumberRounds(6, seed, 'flash')) lit[round.board.indexOf(round.target!)] += 1;
  lit.forEach((count, cell) => {
    const rate = count / (sessionSeeds.length * 6);
    assert.ok(Math.abs(rate - 1 / 9) < .015, `${cell + 1}번째 칸 점등 ${rate}`);
  });
});

test('건너뛸 숫자는 1~8에서 고르고 두 번 누를 숫자는 작은 수부터 보여 준다', () => {
  const skips = Array.from({ length: 10 }, () => 0);
  const doubles = Array.from({ length: 10 }, () => 0);
  for (const seed of sessionSeeds) for (const round of buildNumberRounds(6, seed, 'rules')) {
    skips[round.skip!] += 1;
    assert.equal(round.double.length, 2);
    assert.ok(round.double[0] < round.double[1]);
    assert.equal(round.double.includes(round.skip!), false);
    assert.equal(numberExpected(round).length, 10);
    // 9를 건너뛰면 8까지만 눌러도 끝나므로 마지막 입력은 언제나 9여야 한다.
    assert.equal(numberExpected(round).at(-1), 9);
    round.double.forEach((value) => { doubles[value] += 1; });
  }
  const total = sessionSeeds.length * 6;
  assert.equal(skips[9], 0);
  for (let value = 1; value <= 8; value += 1) assert.ok(Math.abs(skips[value] / total - 1 / 8) < .015, `건너뛰기 ${value}: ${skips[value] / total}`);
  for (let value = 1; value <= 9; value += 1) assert.ok(doubles[value] / total > .18, `두 번 ${value}: ${doubles[value] / total}`);
});

test('1라운드 오클릭은 순서 오류가 아니라 점등 칸 오클릭으로 분류한다', () => {
  const round: NumberRound = { mode: 'flash', board: [1, 2, 3, 4, 5, 6, 7, 8, 9], target: 2, skip: null, double: [] };
  assert.equal(classifyNumberInputError(round, [2], 0, 5), 'number-flash-miss');
  assert.equal(describeNumberError(round, [2], 0, 'number-flash-miss', 5), '불이 들어온 숫자는 2인데 5를 눌렀습니다.');
  assert.equal(describeNumberError(round, [2], 0, 'timeout'), '불이 들어온 숫자는 2였습니다.');
});

test('2라운드 오류 설명은 무엇을 눌러야 했는지 조사까지 맞춰 알려 준다', () => {
  const round: NumberRound = { mode: 'rules', board: [1, 2, 3, 4, 5, 6, 7, 8, 9], target: null, skip: 3, double: [6, 9] };
  const expected = numberExpected(round);
  assert.equal(numberRuleSentence(round), '3은 건너뛰고 6과 9는 두 번 누릅니다.');
  assert.equal(describeNumberError(round, expected, 2, 'number-skip', 3), '3은 건너뛰는 숫자입니다. 4를 누를 차례였습니다.');
  assert.equal(describeNumberError(round, expected, 5, 'number-double-miss', 7), '6은 두 번 눌러야 하는데 한 번만 눌렀습니다.');
  assert.equal(describeNumberError(round, expected, 6, 'number-extra', 6), '6은 두 번이면 끝입니다. 7을 누를 차례였습니다.');
  assert.equal(describeNumberError(round, expected, 0, 'number-order', 8), '1을 누를 차례에 8을 눌렀습니다.');
  assert.equal(describeNumberError(round, expected, 8, 'timeout'), '9를 누를 차례였습니다.');
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((value) => `${value}${numberParticle(value, '은', '는')}`), ['1은', '2는', '3은', '4는', '5는', '6은', '7은', '8은', '9는']);
});

test('라운드별 시간은 맞힌 문항만으로 따로 계산한다', () => {
  const flash = Array.from({ length: 6 }, () => ({ mode: 'flash' as const, success: true, rtMs: 600, presses: 1 }));
  const rules = Array.from({ length: 6 }, (_, index) => index < 3
    ? { mode: 'rules' as const, success: false, rtMs: 300, presses: 10 }
    : { mode: 'rules' as const, success: true, rtMs: 7000, presses: 10 });
  assert.deepEqual(summarizeNumberRounds([...flash, ...rules]), {
    flash: { total: 6, correct: 6, medianMs: 600, stability: 100, perPressMs: 600 },
    rules: { total: 6, correct: 3, medianMs: 7000, stability: 100, perPressMs: 700 },
  });
  assert.deepEqual(summarizeNumberRounds([]).rules, { total: 0, correct: 0, medianMs: null, stability: null, perPressMs: null });
});
