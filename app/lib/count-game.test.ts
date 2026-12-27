import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COUNT_WORD_HEIGHT_EM, COUNT_WORD_PAIRS, COUNT_WORD_WIDTH_EM,
  buildCountTrials, layoutCountTrial, type CountToken,
} from './count-game.ts';

test('의미 방해자극은 공식 문항을 복제하지 않은 독자 상반어 네 쌍이다', () => {
  assert.deepEqual(COUNT_WORD_PAIRS, [
    ['성공', '실패'],
    ['안전', '위험'],
    ['칭찬', '비난'],
    ['기쁨', '슬픔'],
  ]);
  assert.equal(new Set(COUNT_WORD_PAIRS.flat()).size, COUNT_WORD_PAIRS.length * 2);
});

test('같은 시드는 같은 개수 비교 문항을 만든다', () => {
  assert.deepEqual(buildCountTrials(20, 20260829), buildCountTrials(20, 20260829));
  assert.notDeepEqual(buildCountTrials(20, 20260829), buildCountTrials(20, 20260830));
});

test('뒤로 갈수록 개수는 늘고 차이는 가까워진다', () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const trials = buildCountTrials(20, seed);
    const early = trials.slice(0, 5);
    const late = trials.slice(-5);
    const meanTotal = (items: typeof trials) => items.reduce((sum, trial) => sum + trial.left + trial.right, 0) / items.length;
    const meanGap = (items: typeof trials) => items.reduce((sum, trial) => sum + Math.abs(trial.left - trial.right), 0) / items.length;
    assert.ok(meanTotal(late) > meanTotal(early));
    assert.ok(meanGap(late) < meanGap(early));
    assert.ok(trials.every((trial) => trial.left !== trial.right));
  }
});

test('잘못된 문항 수를 거부한다', () => {
  assert.throws(() => buildCountTrials(0, 1), RangeError);
});

test('기초 집중은 개수 차이가 크고 정밀 집중은 차이가 작다', () => {
  const foundation = buildCountTrials(30, 44, 'foundation');
  const precision = buildCountTrials(30, 44, 'precision');
  const meanGap = (items: typeof foundation) => items.reduce((sum, trial) => sum + Math.abs(trial.left - trial.right), 0) / items.length;
  assert.ok(meanGap(foundation) > meanGap(precision));
  assert.ok(Math.max(...precision.map((trial) => Math.abs(trial.left - trial.right))) <= 4);
});

test('정답 방향은 모든 시드에서 좌우 차이가 최대 1문항이다', () => {
  for (let seed = 1; seed <= 500; seed += 1) {
    for (const quantity of [1, 2, 3, 10, 39, 40]) {
      const trials = buildCountTrials(quantity, seed);
      const left = trials.filter((trial) => trial.left > trial.right).length;
      assert.ok(Math.abs(left - (quantity - left)) <= 1, `seed=${seed}, quantity=${quantity}`);
    }
  }
});

// PC, 세로 휴대폰, 가로 휴대폰에서 단어판 한쪽의 대략적인 크기(px)
const boards = [[440, 420], [150, 270], [390, 120], [264, 140]] as const;
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const extent = (values: readonly number[]) => Math.max(...values) - Math.min(...values);
const spreadArea = (tokens: CountToken[]) => extent(tokens.map((token) => token.x)) * extent(tokens.map((token) => token.y));
const inkArea = (tokens: CountToken[]) => sum(tokens.map((token) => token.fontSize ** 2));
// 개수를 세지 않고 겉모습 하나만 보고 많은 쪽을 고르는 방법들
const looks: Record<string, (tokens: CountToken[]) => number> = {
  평균글자크기: (tokens) => sum(tokens.map((token) => token.fontSize)) / tokens.length,
  가장큰글자: (tokens) => Math.max(...tokens.map((token) => token.fontSize)),
  글자길이합: (tokens) => sum(tokens.map((token) => token.fontSize)),
  글자넓이합: inkArea,
  퍼진넓이: spreadArea,
  빽빽함: (tokens) => tokens.length / spreadArea(tokens),
  채운비율: (tokens) => inkArea(tokens) / spreadArea(tokens),
};

test('글자 크기, 넓이, 빽빽함 중 하나만 봐서는 많은 쪽을 맞히지 못한다', () => {
  // 예전에는 좌우 글자 크기가 같아서 글자 넓이만 비교해도 100%를 맞혔다.
  for (const [quantity, focus] of [[46, 'progressive'], [16, 'foundation'], [16, 'precision']] as const) {
    for (const [width, height] of boards) {
      const hits: Record<string, number> = {};
      let total = 0;
      for (let seed = 1; seed <= 120; seed += 1) {
        for (const trial of buildCountTrials(quantity, seed, focus)) {
          const { left, right } = layoutCountTrial(trial, width, height);
          total += 1;
          for (const [name, look] of Object.entries(looks)) {
            hits[name] = (hits[name] ?? 0) + Number((look(left) > look(right)) === (trial.left > trial.right));
          }
        }
      }
      for (const [name, count] of Object.entries(hits)) {
        const rate = count / total;
        // 늘 틀리는 단서도 뒤집으면 힌트가 되므로 양쪽을 다 막는다.
        assert.ok(rate <= 0.6 && rate >= 0.4, `${focus} ${width}×${height} ${name} ${rate.toFixed(3)}`);
      }
    }
  }
});

test('적은 쪽 글자가 큰 문항은 실제로 눈에 띄게 크고, 세션마다 절반이다', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    for (const quantity of [5, 15, 46]) {
      const trials = buildCountTrials(quantity, seed);
      const misleading = trials.filter((trial) => trial.sizeMisleads);
      assert.ok(Math.abs(misleading.length * 2 - quantity) <= 1);
      assert.ok(Math.abs(trials.filter((trial) => trial.densityMisleads).length * 2 - quantity) <= 1);
      for (const trial of misleading) {
        const [fewer, more] = trial.left < trial.right ? [trial.leftStyle, trial.rightStyle] : [trial.rightStyle, trial.leftStyle];
        assert.ok(fewer.fontSize - more.fontSize > 1.5, `seed=${seed} ${fewer.fontSize} / ${more.fontSize}`);
      }
    }
  }
});

test('긍정 단어는 좌우에 섞여 나오고 정답 쪽과 묶이지 않는다', () => {
  // 예전에는 긍정 단어가 항상 왼쪽이었다.
  const positives = new Set<string>(COUNT_WORD_PAIRS.map(([positive]) => positive));
  let positiveLeft = 0; let total = 0;
  for (let seed = 1; seed <= 300; seed += 1) {
    const trials = buildCountTrials(46, seed);
    let positiveIsAnswer = 0; let leftInSession = 0;
    for (const trial of trials) {
      const leftPositive = positives.has(trial.leftStyle.word);
      assert.notEqual(leftPositive, positives.has(trial.rightStyle.word));
      assert.ok(COUNT_WORD_PAIRS.some((pair) => new Set([...pair, trial.leftStyle.word, trial.rightStyle.word]).size === 2));
      leftInSession += Number(leftPositive);
      positiveIsAnswer += Number(leftPositive === (trial.left > trial.right));
    }
    assert.equal(positiveIsAnswer, 23);
    assert.ok(leftInSession >= 15 && leftInSession <= 31, `seed=${seed}, 왼쪽 긍정 ${leftInSession}`);
    assert.equal(new Set(trials.map((trial) => COUNT_WORD_PAIRS.findIndex((pair) => (pair as readonly string[]).includes(trial.leftStyle.word)))).size, 4);
    positiveLeft += leftInSession; total += trials.length;
  }
  assert.ok(positiveLeft / total > 0.45 && positiveLeft / total < 0.55);
});

test('문항 수가 홀수일 때 남는 한 문항의 정답 방향은 세션마다 다르다', () => {
  // 예전에는 15문항이면 언제나 왼쪽 정답이 8개였다.
  let leftHeavy = 0;
  for (let seed = 1; seed <= 1000; seed += 1) leftHeavy += Number(buildCountTrials(15, seed).filter((trial) => trial.left > trial.right).length === 8);
  assert.ok(leftHeavy > 420 && leftHeavy < 580, `왼쪽이 8개인 세션 ${leftHeavy}/1000`);
});

test('단어 수가 맞고, 단어끼리 겹치거나 판 밖으로 나가지 않는다', () => {
  for (const [width, height] of boards) {
    for (let seed = 1; seed <= 60; seed += 1) {
      for (const trial of buildCountTrials(46, seed)) {
        const layout = layoutCountTrial(trial, width, height);
        assert.equal(layout.left.length, trial.left);
        assert.equal(layout.right.length, trial.right);
        for (const tokens of [layout.left, layout.right]) {
          const boxes = tokens.map((token) => ({
            x: token.x * width / 100, y: token.y * height / 100,
            halfWidth: token.fontSize * COUNT_WORD_WIDTH_EM / 2, halfHeight: token.fontSize * COUNT_WORD_HEIGHT_EM / 2,
          }));
          boxes.forEach((box, index) => {
            assert.ok(box.x - box.halfWidth >= -0.5 && box.x + box.halfWidth <= width + 0.5, '가로 잘림');
            assert.ok(box.y - box.halfHeight >= -0.5 && box.y + box.halfHeight <= height + 0.5, '세로 잘림');
            for (const other of boxes.slice(0, index)) {
              const overlapX = box.halfWidth + other.halfWidth - Math.abs(box.x - other.x);
              const overlapY = box.halfHeight + other.halfHeight - Math.abs(box.y - other.y);
              assert.ok(overlapX <= 0.5 || overlapY <= 0.5, `${width}×${height} seed=${seed} 단어 겹침`);
            }
          });
        }
      }
    }
  }
});
