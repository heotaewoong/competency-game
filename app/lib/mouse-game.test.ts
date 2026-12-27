import assert from 'node:assert/strict';
import test from 'node:test';
import { MOUSE_DECISION_OPTIONS, buildMouseTrials, mouseConfidenceAdvice, summarizeMouseDecisions, validateMouseTrials } from './mouse-game.ts';

test('1~8 응답키는 놓쳤다에서 찾았다 방향으로 대칭적인 확신도를 가진다', () => {
  assert.deepEqual(MOUSE_DECISION_OPTIONS.map(({ key }) => key), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.deepEqual(MOUSE_DECISION_OPTIONS.map(({ caught }) => caught), [false, false, false, false, true, true, true, true]);
  assert.deepEqual(MOUSE_DECISION_OPTIONS.map(({ confidence }) => confidence), [4, 3, 2, 1, 1, 2, 3, 4]);
});

test('같은 시드는 같은 고양이 라운드를 만든다', () => {
  assert.deepEqual(buildMouseTrials(20, 20260829), buildMouseTrials(20, 20260829));
  assert.notDeepEqual(buildMouseTrials(20, 20260829), buildMouseTrials(20, 20260830));
});

test('빨강·파랑 정답 네 조합을 균형 있게 출제한다', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const trials = buildMouseTrials(20, seed);
    const counts = new Map<string, number>();
    for (const trial of trials) {
      const key = `${trial.redCaught}-${trial.blueCaught}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    assert.deepEqual([...counts.values()].sort((a, b) => a - b), [5, 5, 5, 5]);
    assert.deepEqual(validateMouseTrials(trials), []);
  }
});

test('진행할수록 생쥐와 고양이 수가 함께 늘어난다', () => {
  const trials = buildMouseTrials(20, 51);
  assert.equal(trials[0].mice.length, 6);
  assert.equal(trials.at(-1)?.mice.length, 10);
  assert.ok(trials.every((trial, index) => index === 0 || trial.mice.length >= trials[index - 1].mice.length));
  assert.ok(trials.every((trial) => trial.cats.length + 2 === trial.mice.length));
});

test('빨강의 반대가 항상 파랑 정답인 누출 패턴을 제거한다', () => {
  const trials = buildMouseTrials(40, 91);
  assert.ok(trials.some((trial) => trial.redCaught === trial.blueCaught));
  assert.ok(trials.some((trial) => trial.redCaught !== trial.blueCaught));
});

test('잘못된 라운드 수를 거부한다', () => {
  assert.throws(() => buildMouseTrials(0, 1), RangeError);
});

test('연습 부하 설정은 기초 6~7개와 고부하 9~10개로 나눈다', () => {
  const foundation = buildMouseTrials(20, 28, 'foundation');
  const challenge = buildMouseTrials(20, 28, 'challenge');
  assert.ok(foundation.every((trial) => trial.mice.length >= 6 && trial.mice.length <= 7));
  assert.ok(challenge.every((trial) => trial.mice.length >= 9 && trial.mice.length <= 10));
  assert.deepEqual(validateMouseTrials(foundation), []);
  assert.deepEqual(validateMouseTrials(challenge), []);
});

test('빨강·파랑·생쥐 칸은 정해 둔 판이 아니라 36칸 전체에서 고르게 나온다', () => {
  // 이전 생성기는 판이 5개뿐이라 묻는 칸이 9칸, 빨강·파랑 짝이 5가지였다.
  const rounds = 20_000;
  const counts = { red: Array(36).fill(0), blue: Array(36).fill(0), mice: Array(36).fill(0), cats: Array(36).fill(0) };
  const pairs = new Set<string>();
  let miceTotal = 0; let catsTotal = 0; let repeatedPairs = 0;
  for (let seed = 1; seed <= rounds / 20; seed += 1) {
    const trials = buildMouseTrials(20, seed * 7919);
    assert.deepEqual(validateMouseTrials(trials), []);
    const sessionPairs = new Set<string>();
    for (const trial of trials) {
      counts.red[trial.red] += 1; counts.blue[trial.blue] += 1;
      trial.mice.forEach((cell) => { counts.mice[cell] += 1; miceTotal += 1; });
      trial.cats.forEach((cell) => { counts.cats[cell] += 1; catsTotal += 1; });
      const pair = `${trial.red}-${trial.blue}`;
      if (sessionPairs.has(pair)) repeatedPairs += 1;
      sessionPairs.add(pair); pairs.add(pair);
    }
  }
  const uniform = (cells: number[], total: number, label: string) => cells.forEach((count, cell) => {
    const ratio = count / (total / 36);
    assert.ok(ratio > 0.78 && ratio < 1.22, `${label} ${cell}칸 비율 ${ratio}`);
  });
  uniform(counts.red, rounds, '빨강'); uniform(counts.blue, rounds, '파랑');
  uniform(counts.mice, miceTotal, '생쥐'); uniform(counts.cats, catsTotal, '고양이');
  assert.ok(pairs.size > 1_200, `빨강·파랑 짝 ${pairs.size}가지`);
  assert.ok(repeatedPairs / rounds < 0.02, `세션 안 반복 ${repeatedPairs / rounds}`);
});

test('앞 라운드 정답으로 다음 정답 조합을 미리 알 수 없다', () => {
  // 이전에는 네 라운드마다 조합이 한 번씩 나와 네 번째 라운드를 100% 맞힐 수 있었다.
  const byPosition = Array.from({ length: 20 }, () => new Map<string, number>());
  let completeBlocks = 0; let blocks = 0;
  for (let seed = 1; seed <= 2_000; seed += 1) {
    const keys = buildMouseTrials(20, seed * 7919).map((trial) => `${trial.redCaught}-${trial.blueCaught}`);
    keys.forEach((key, index) => byPosition[index].set(key, (byPosition[index].get(key) ?? 0) + 1));
    for (let start = 0; start < 20; start += 4) { blocks += 1; if (new Set(keys.slice(start, start + 4)).size === 4) completeBlocks += 1; }
  }
  assert.ok(completeBlocks / blocks < 0.25, `네 조합이 한 번씩 나온 묶음 ${completeBlocks / blocks}`);
  for (const row of byPosition) for (const count of row.values()) assert.ok(count / 2_000 > 0.19 && count / 2_000 < 0.31);
});

test('짧은 연습도 네 정답 조합의 개수 차이가 최대 1이다', () => {
  for (let quantity = 3; quantity <= 15; quantity += 1) for (let seed = 1; seed <= 50; seed += 1) {
    const counts = new Map([['true-true', 0], ['true-false', 0], ['false-true', 0], ['false-false', 0]]);
    for (const trial of buildMouseTrials(quantity, seed)) { const key = `${trial.redCaught}-${trial.blueCaught}`; counts.set(key, counts.get(key)! + 1); }
    assert.ok(Math.max(...counts.values()) - Math.min(...counts.values()) <= 1);
  }
});

test('위치 목록은 칸 번호 순이라 첫 좌표가 정답 단서가 되지 않는다', () => {
  let firstMouseIsRed = 0; let rounds = 0;
  for (let seed = 1; seed <= 200; seed += 1) for (const trial of buildMouseTrials(20, seed)) {
    assert.deepEqual(trial.mice, [...trial.mice].sort((left, right) => left - right));
    assert.deepEqual(trial.cats, [...trial.cats].sort((left, right) => left - right));
    rounds += 1; if (trial.mice[0] === trial.red) firstMouseIsRed += 1;
  }
  assert.ok(firstMouseIsRed / rounds < 0.12, `${firstMouseIsRed / rounds}`);
  const [trial] = buildMouseTrials(1, 1);
  assert.notDeepEqual(validateMouseTrials([{ ...trial, mice: [...trial.mice].reverse() }]), []);
  assert.notDeepEqual(validateMouseTrials([{ ...trial, cats: [...trial.cats.slice(0, -1), 36] }]), []);
});

test('같은 정확도라도 확신도를 제대로 쓴 경우와 거꾸로 쓴 경우를 구분한다', () => {
  const decision = (correct: boolean, confidence: number, expected = true) => ({ expected, answer: correct ? expected : !expected, confidence });
  const good = summarizeMouseDecisions([decision(true, 4), decision(true, 3, false), decision(false, 1), decision(false, 2, false)]);
  const reversed = summarizeMouseDecisions([decision(true, 1), decision(true, 2, false), decision(false, 4), decision(false, 3, false)]);
  assert.equal(good.averageConfidence, reversed.averageConfidence);
  assert.deepEqual([good.confidenceWhenCorrect, good.confidenceWhenWrong, good.unsureCorrect], ['3.5', '1.5', 0]);
  assert.deepEqual([reversed.confidenceWhenCorrect, reversed.confidenceWhenWrong, reversed.unsureCorrect], ['1.5', '3.5', 1]);
  assert.match(mouseConfidenceAdvice({ ...good, correctCount: 2 })!, /지금처럼/);
  assert.match(mouseConfidenceAdvice({ ...reversed, correctCount: 3 })!, /틀린 판단에 더 높은 확신/);
  assert.match(mouseConfidenceAdvice({ ...summarizeMouseDecisions(Array.from({ length: 4 }, () => decision(true, 1))), correctCount: 4 })!, /불확실/);
});

test('확신도 지표는 시간 초과를 따로 세고 지표가 없는 예전 기록도 받아들인다', () => {
  const detail = summarizeMouseDecisions([
    { expected: true, answer: true, confidence: 4 }, { expected: false, answer: null, confidence: 0 },
    { expected: true, answer: false, confidence: 2 }, { expected: false, answer: false, confidence: 3 },
  ]);
  assert.deepEqual(detail, {
    averageConfidence: '3.0', confidenceResponses: 3, confidenceWhenCorrect: '3.5', confidenceWhenWrong: '2.0', unsureCorrect: 0,
    answeredAccuracy: '67%', timeouts: 1, caughtAccuracy: '50%', missedAccuracy: '50%',
  });
  const none = summarizeMouseDecisions([{ expected: true, answer: null, confidence: 0 }]);
  assert.equal(none.averageConfidence, '—');
  assert.match(mouseConfidenceAdvice(none)!, /비교할 수 없습니다/);
  assert.equal(mouseConfidenceAdvice(undefined), null);
  assert.equal(mouseConfidenceAdvice({ averageConfidence: '2.5', confidenceResponses: 10 }), null);
});
