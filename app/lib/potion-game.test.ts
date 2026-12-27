import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPotionProbabilityMap, buildPotionTrials, describePotionDecision, evaluatePotionEvidenceDecision, POTION_INGREDIENTS, POTION_RECIPE_COMBOS, potionCoach, potionEvidenceStrength, potionRecipeExposure, recordVisiblePotionOutcome, summarizePotionDecisions, summarizePotionPerformance } from './potion-game.ts';

test('같은 시드는 같은 마법약 시행을 만든다', () => {
  assert.deepEqual(buildPotionTrials(42, 33), buildPotionTrials(42, 33));
});

test('확률 프로필은 유지하되 세션 시드마다 레시피 배치를 바꾼다', () => {
  const first = buildPotionProbabilityMap(33);
  const same = buildPotionProbabilityMap(33);
  const different = buildPotionProbabilityMap(34);
  assert.deepEqual(first, same);
  assert.notDeepEqual(first, different);
  assert.deepEqual(first.toSorted((a, b) => a - b), different.toSorted((a, b) => a - b));
});

test('주 점수는 실제 색 운이 아니라 누적 근거 정렬을 요약한다', () => {
  assert.deepEqual(summarizePotionPerformance({ evidenceAligned: 8, evidenceTotal: 10, outcomeHits: 4, trialCount: 10 }), {
    evidenceAccuracy: 80,
    evidenceErrors: 2,
    outcomeAccuracy: 40,
    outcomeMisses: 6,
  });
  assert.deepEqual(summarizePotionPerformance({ evidenceAligned: 0, evidenceTotal: 0, outcomeHits: 0, trialCount: 0 }), {
    evidenceAccuracy: null,
    evidenceErrors: 0,
    outcomeAccuracy: 0,
    outcomeMisses: 0,
  });
});

test('사용자에게 공개하지 않은 시간 초과 결과는 이후 근거 이력에 넣지 않는다', () => {
  const history = { '0-1': { red: 1, blue: 2 } };
  const hidden = recordVisiblePotionOutcome(history, '0-1', 'red', false);
  assert.strictEqual(hidden, history);
  assert.deepEqual(hidden, { '0-1': { red: 1, blue: 2 } });

  const visible = recordVisiblePotionOutcome(history, '0-1', 'red', true);
  assert.notStrictEqual(visible, history);
  assert.deepEqual(visible, { '0-1': { red: 2, blue: 2 } });
  assert.deepEqual(history, { '0-1': { red: 1, blue: 2 } });
});

test('독립 훈련에서 공개한 시간 초과 실제색은 다음 동일 레시피의 누적 근거가 된다', () => {
  const firstTimeout = recordVisiblePotionOutcome({}, '0-1', 'red', true);
  assert.deepEqual(firstTimeout, { '0-1': { red: 1, blue: 0 } });

  const nextDecision = evaluatePotionEvidenceDecision(firstTimeout['0-1'], 'red', 'blue');
  assert.equal(nextDecision.preferred, 'red');
  assert.equal(nextDecision.opportunity, true);
  assert.equal(nextDecision.aligned, true);

  const secondTimeout = recordVisiblePotionOutcome(firstTimeout, '0-1', 'blue', true);
  assert.deepEqual(secondTimeout, { '0-1': { red: 1, blue: 1 } });
  assert.deepEqual(firstTimeout, { '0-1': { red: 1, blue: 0 } });
});

test('누적 근거가 있는 시간 초과는 근거 판단 분모에 남고 정렬 성공으로 계산되지 않는다', () => {
  const decision = evaluatePotionEvidenceDecision({ blue: 3, red: 1 }, null, 'blue');
  assert.equal(decision.preferred, 'blue');
  assert.equal(decision.opportunity, true);
  assert.equal(decision.aligned, null);
  assert.equal(decision.evidenceTimeout, true);
  assert.equal(decision.stochasticMiss, false);
});

test('관찰 동률의 시간 초과는 아직 근거 판단 기회로 과대 계산하지 않는다', () => {
  const decision = evaluatePotionEvidenceDecision({ blue: 1, red: 1 }, null, 'red');
  assert.equal(decision.preferred, null);
  assert.equal(decision.opportunity, false);
  assert.equal(decision.evidenceTimeout, false);
});

test('14개 레시피 블록마다 각 레시피를 정확히 한 번 출제한다', () => {
  const trials = buildPotionTrials(42, 71);
  for (let offset = 0; offset < trials.length; offset += 14) {
    const recipes = trials.slice(offset, offset + 14).map((trial) => trial.recipe).toSorted((a, b) => a - b);
    assert.deepEqual(recipes, Array.from({ length: POTION_RECIPE_COMBOS.length }, (_, index) => index));
  }
});

test('레시피 번호와 재료 조합이 항상 일치한다', () => {
  for (const trial of buildPotionTrials(84, 2026)) assert.deepEqual(trial.combo, POTION_RECIPE_COMBOS[trial.recipe]);
});

test('4개 재료로 중복 없는 14개 조합을 구성한다', () => {
  assert.equal(POTION_INGREDIENTS.length, 4);
  assert.equal(POTION_RECIPE_COMBOS.length, 14);
  assert.equal(new Set(POTION_RECIPE_COMBOS.map((combo) => combo.join('-'))).size, 14);
  assert.deepEqual(
    POTION_RECIPE_COMBOS.reduce((counts, combo) => {
      counts[combo.length] = (counts[combo.length] ?? 0) + 1;
      return counts;
    }, {} as Record<number, number>),
    { 1: 4, 2: 6, 3: 4 },
  );
  assert.deepEqual(
    [...new Set(POTION_RECIPE_COMBOS.flat())].toSorted((a, b) => a - b),
    POTION_INGREDIENTS.map((_, index) => index),
  );
});

test('고정 세션에는 파란약과 빨간약 결과가 모두 포함된다', () => {
  const outcomes = new Set(buildPotionTrials(42, 2026).map((trial) => trial.outcome));
  assert.deepEqual([...outcomes].toSorted(), ['blue', 'red']);
});

test('잘못된 시행 수를 거부한다', () => {
  assert.throws(() => buildPotionTrials(0, 1), RangeError);
  assert.throws(() => buildPotionTrials(1.5, 1), RangeError);
  assert.throws(() => buildPotionTrials(10, 1, []), RangeError);
});

test('연습에서는 원하는 재료 수 조합만 집중 출제한다', () => {
  for (const size of [1, 2, 3] as const) {
    const trials = buildPotionTrials(24, 81, [size]);
    assert.ok(trials.every((trial) => trial.combo.length === size));
    assert.equal(new Set(trials.map((trial) => trial.recipe)).size, POTION_RECIPE_COMBOS.filter((combo) => combo.length === size).length);
  }
});

test('작은 레시피 풀도 블록마다 독립적인 셔플 흐름을 사용한다', () => {
  let repeatedAdjacentBlocks = 0;
  let adjacentPairs = 0;
  for (let seed = 1; seed <= 500; seed += 1) {
    const recipes = buildPotionTrials(28, seed, [1]).map((trial) => trial.recipe);
    const blocks = Array.from({ length: 7 }, (_, index) => recipes.slice(index * 4, index * 4 + 4).join(','));
    for (let index = 1; index < blocks.length; index += 1) {
      adjacentPairs += 1;
      if (blocks[index] === blocks[index - 1]) repeatedAdjacentBlocks += 1;
    }
  }
  assert.ok(repeatedAdjacentBlocks / adjacentPairs < 0.08);
});

// 실제 앱의 시드(현재 시각과 난수를 섞은 32비트 값)처럼 넓게 퍼진 고정 시드를 쓴다.
const sessionSeeds = Array.from({ length: 4000 }, (_, index) => Math.imul(index + 1, 2654435761) >>> 0);

test('앞뒤 시행의 약 색은 서로 독립이라 직전 색의 반대만 눌러도 이득이 없다', () => {
  // 수정 전에는 100회 실전형에서 직전 색의 반대가 64% 맞고, 13칸 전 색은 77% 되풀이됐다.
  let oppositeHits = 0;
  let pairs = 0;
  const lagCovariance = new Map<number, number>();
  let variance = 0;
  let count = 0;
  for (const seed of sessionSeeds) {
    const trials = buildPotionTrials(100, seed);
    const probabilities = buildPotionProbabilityMap(seed);
    const residuals = trials.map((trial) => (trial.outcome === 'blue' ? 1 : 0) - probabilities[trial.recipe]);
    residuals.forEach((residual, index) => {
      variance += residual ** 2;
      count += 1;
      if (index > 0) { pairs += 1; if (trials[index].outcome !== trials[index - 1].outcome) oppositeHits += 1; }
      for (let lag = 1; lag <= 14; lag += 1) if (index >= lag) lagCovariance.set(lag, (lagCovariance.get(lag) ?? 0) + residual * residuals[index - lag] * (100 / (100 - lag)));
    });
  }
  // 조합 순서가 겹치지 않아 이웃 색이 다를 기대값은 50%보다 아주 조금 높다.
  assert.ok(Math.abs(oppositeHits / pairs - .5) < .015, `반대색 비율 ${oppositeHits / pairs}`);
  for (const [lag, covariance] of lagCovariance) {
    const correlation = (covariance / count) / (variance / count);
    assert.ok(Math.abs(correlation) < .015, `${lag}칸 상관 ${correlation}`);
  }
});

test('약 색의 실제 비율은 조합마다 배정된 확률을 따른다', () => {
  const totals = new Map<number, { blue: number; seen: number }>();
  for (const seed of sessionSeeds) {
    const probabilities = buildPotionProbabilityMap(seed);
    for (const trial of buildPotionTrials(84, seed)) {
      const total = totals.get(probabilities[trial.recipe]) ?? { blue: 0, seen: 0 };
      total.seen += 1;
      if (trial.outcome === 'blue') total.blue += 1;
      totals.set(probabilities[trial.recipe], total);
    }
  }
  assert.equal(totals.size, POTION_RECIPE_COMBOS.length);
  for (const [probability, total] of totals) assert.ok(Math.abs(total.blue / total.seen - probability) < .02, `${probability} → ${total.blue / total.seen}`);
});

test('관찰이 한 번뿐이거나 한 번 차이면 약한 근거로 구분한다', () => {
  assert.equal(potionEvidenceStrength({ blue: 0, red: 0 }), 'none');
  assert.equal(potionEvidenceStrength({ blue: 1, red: 0 }), 'weak');
  assert.equal(potionEvidenceStrength({ blue: 2, red: 3 }), 'weak');
  assert.equal(potionEvidenceStrength({ blue: 2, red: 0 }), 'strong');
  const single = describePotionDecision({ blue: 1, red: 0 }, 'red', 'red');
  assert.match(single, /파랑 한 번 본 게 전부라 근거가 약했습니다/);
  assert.doesNotMatch(single, /누적 우세색은/);
  assert.match(describePotionDecision({ blue: 1, red: 2 }, 'blue', 'red'), /빨강이 한 번 더 많았을 뿐/);
  assert.match(describePotionDecision({ blue: 3, red: 1 }, 'red', 'red'), /누적 우세색은 파랑이었지만 반대색/);
  assert.match(describePotionDecision({ blue: 3, red: 1 }, 'blue', 'red'), /확률적 미적중/);
  // 약한 근거도 메인 점수의 판정 기준은 그대로다.
  assert.equal(evaluatePotionEvidenceDecision({ blue: 1, red: 0 }, 'red', 'red').aligned, false);
});

test('조합마다 4번보다 적게 나오는 설정을 가려낸다', () => {
  assert.deepEqual(potionRecipeExposure(42, [1, 2, 3]), { recipes: 14, perRecipe: 3, tooFew: true });
  assert.deepEqual(potionRecipeExposure(84, [1, 2, 3]), { recipes: 14, perRecipe: 6, tooFew: false });
  assert.deepEqual(potionRecipeExposure(42, [1]), { recipes: 4, perRecipe: 10, tooFew: false });
});

test('기본 84회에서는 직전 결과만 따라가면 근거 정렬률이 100%에 못 미친다', () => {
  const lastFollowerRate = (quantity: number) => {
    let aligned = 0;
    let total = 0;
    for (const seed of sessionSeeds.slice(0, 400)) {
      const history: Record<number, { blue: number; red: number; last: 'blue' | 'red' }> = {};
      for (const trial of buildPotionTrials(quantity, seed)) {
        const seen = history[trial.recipe];
        if (seen) {
          const decision = evaluatePotionEvidenceDecision(seen, seen.last, trial.outcome);
          if (decision.opportunity) { total += 1; if (decision.aligned) aligned += 1; }
        }
        const base = seen ?? { blue: 0, red: 0, last: trial.outcome };
        history[trial.recipe] = { ...base, [trial.outcome]: base[trial.outcome] + 1, last: trial.outcome };
      }
    }
    return aligned / total;
  };
  assert.equal(lastFollowerRate(42), 1);
  assert.ok(lastFollowerRate(84) < .92);
});

test('세부 요약은 반대 선택과 무응답을 나누고 전후반을 따로 계산한다', () => {
  const summary = summarizePotionDecisions([
    { strength: 'none', aligned: false }, { strength: 'weak', aligned: true }, { strength: 'weak', aligned: false },
    { strength: 'strong', aligned: true }, { strength: 'strong', aligned: true }, { strength: 'strong', aligned: false },
  ], 1);
  assert.deepEqual(summary, { evidenceOpposed: 1, strongEvidenceTrials: 3, strongEvidenceRate: '67%', firstHalfEvidenceRate: '50%', secondHalfEvidenceRate: '67%' });
  assert.equal(summarizePotionDecisions([], 0).strongEvidenceRate, '—');
});

test('코칭은 무응답과 약한 근거의 반대 선택을 직전 결과 편향으로 단정하지 않는다', () => {
  assert.match(potionCoach({ evidenceTrials: 60, evidenceRate: 100, timeouts: 1, evidenceOpposed: 0, weakOpposed: 0 })!.title, /놓친 문제만/);
  assert.match(potionCoach({ evidenceTrials: 61, evidenceRate: 0, timeouts: 84, evidenceOpposed: 0, weakOpposed: 0, totalTrials: 84 })!.title, /고른 문제가 없었어요/);
  assert.match(potionCoach({ evidenceTrials: 61, evidenceRate: 10, timeouts: 80, evidenceOpposed: 1, weakOpposed: 0, totalTrials: 84 })!.title, /고르지 못한 문제가 있었어요/);
  assert.match(potionCoach({ evidenceTrials: 10, evidenceRate: 70, timeouts: 0, evidenceOpposed: 3, weakOpposed: 3 })!.title, /약할 때만/);
  assert.match(potionCoach({ evidenceTrials: 64, evidenceRate: 90, timeouts: 0, evidenceOpposed: 6, weakOpposed: 2 })!.title, /안정적으로/);
  assert.equal(potionCoach({ evidenceTrials: 64, evidenceRate: 60, timeouts: 0, evidenceOpposed: 25, weakOpposed: 5 }), null);
});
