export type PotionOutcome = 'blue' | 'red';
export type PotionTrial = { combo: number[]; recipe: number; outcome: PotionOutcome };
export type PotionComboSize = 1 | 2 | 3;
export type PotionEvidenceHistory = Record<string, { red: number; blue: number }>;
export type PotionPrediction = PotionOutcome | null;

export const POTION_INGREDIENTS = [
  { id: 'sprig', code: 'A', label: '재료 A' },
  { id: 'clover', code: 'B', label: '재료 B' },
  { id: 'twin-leaf', code: 'C', label: '재료 C' },
  { id: 'herb', code: 'D', label: '재료 D' },
] as const;

export const POTION_RECIPE_COMBOS: ReadonlyArray<ReadonlyArray<number>> = [
  [0], [1], [2], [3],
  [0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3],
  [0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3],
];

const recipeProbabilities = [.78, .31, .69, .42, .74, .36, .63, .28, .71, .44, .66, .34, .76, .39] as const;

function createRandom(seed: number) {
  let state = seed >>> 0 || 1;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

// 결과 색 전용 난수. 출제 순서와 다른 흐름으로 이어 뽑아 앞뒤 시행이 서로 독립이 되게 한다.
function createOutcomeRandom(seed: number) {
  let state = (seed ^ 0x5bd1e995) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

/**
 * Keeps the same balanced probability profile while assigning it to different
 * recipes for every seeded session. A repeat learner therefore has to infer
 * the current session from observations instead of memorising A/B/C/D answers.
 */
export function buildPotionProbabilityMap(seed: number) {
  return shuffled(recipeProbabilities, createRandom((seed ^ 0x9e3779b9) >>> 0));
}

export type PotionPerformanceSummary = {
  evidenceAccuracy: number | null;
  evidenceErrors: number;
  outcomeAccuracy: number;
  outcomeMisses: number;
};

export function summarizePotionPerformance(input: {
  evidenceAligned: number;
  evidenceTotal: number;
  outcomeHits: number;
  trialCount: number;
}): PotionPerformanceSummary {
  const evidenceTotal = Math.max(0, Math.round(input.evidenceTotal));
  const evidenceAligned = Math.min(evidenceTotal, Math.max(0, Math.round(input.evidenceAligned)));
  const trialCount = Math.max(0, Math.round(input.trialCount));
  const outcomeHits = Math.min(trialCount, Math.max(0, Math.round(input.outcomeHits)));
  return {
    evidenceAccuracy: evidenceTotal ? Math.round((evidenceAligned / evidenceTotal) * 100) : null,
    evidenceErrors: evidenceTotal - evidenceAligned,
    outcomeAccuracy: trialCount ? Math.round((outcomeHits / trialCount) * 100) : 0,
    outcomeMisses: trialCount - outcomeHits,
  };
}

/** 관찰이 1번뿐이거나 두 색이 한 번 차이면 우세색이 있어도 약한 근거로 본다. */
export type PotionEvidenceStrength = 'none' | 'weak' | 'strong';

export function potionEvidenceStrength(observed: { red: number; blue: number }): PotionEvidenceStrength {
  const difference = Math.abs(observed.blue - observed.red);
  return difference === 0 ? 'none' : difference === 1 ? 'weak' : 'strong';
}

export function evaluatePotionEvidenceDecision(
  observed: { red: number; blue: number },
  prediction: PotionPrediction,
  outcome: PotionOutcome,
) {
  const preferred: PotionOutcome | null = observed.blue === observed.red ? null : observed.blue > observed.red ? 'blue' : 'red';
  const aligned = prediction !== null && preferred !== null ? prediction === preferred : null;
  return {
    preferred,
    strength: potionEvidenceStrength(observed),
    aligned,
    opportunity: preferred !== null,
    evidenceTimeout: preferred !== null && prediction === null,
    stochasticMiss: aligned === true && prediction !== outcome,
  };
}

const potionColorName = (outcome: PotionOutcome) => outcome === 'blue' ? '파랑' : '빨강';

export function describePotionDecision(observed: { red: number; blue: number }, prediction: PotionPrediction, outcome: PotionOutcome) {
  const { preferred, strength, aligned } = evaluatePotionEvidenceDecision(observed, prediction, outcome);
  if (prediction === null) return '응답 제한시간이 끝났지만 실제 제조색을 공개하고 다음 판단의 관찰값으로 기록했습니다.';
  if (preferred === null) return `선택 당시 파랑 ${observed.blue}회 · 빨강 ${observed.red}회로 우세색을 정할 근거가 없었습니다. 이번 결과는 다음 판단의 근거가 됩니다.`;
  const color = potionColorName(preferred);
  const weakReason = observed.blue + observed.red === 1
    ? `그때까지 이 조합은 ${color} 한 번 본 게 전부라 근거가 약했습니다.`
    : `그때까지 ${color}이 한 번 더 많았을 뿐이라 근거가 약했습니다.`;
  if (!aligned) return strength === 'weak'
    ? `${weakReason} 반대색을 골랐어도 큰 실수로 보지는 마세요.`
    : `선택 당시 누적 우세색은 ${color}이었지만 반대색을 선택했습니다.`;
  const weakPrefix = strength === 'weak' ? `${weakReason} ` : '';
  return prediction === outcome
    ? `${weakPrefix}누적 우세색과 실제 결과가 모두 ${color}이었습니다.`
    : `${weakPrefix}누적 근거에는 맞는 선택이었지만 이번 실제 결과는 반대였습니다. 판단 오류가 아닌 확률적 미적중입니다.`;
}

/** 이 설정에서 조합 하나가 몇 번 나오는지. 4번이 안 되면 직전 결과와 누적 결과를 구분하기 어렵다. */
export function potionRecipeExposure(quantity: number, comboSizes: readonly PotionComboSize[]) {
  const recipes = POTION_RECIPE_COMBOS.filter((combo) => comboSizes.includes(combo.length as PotionComboSize)).length;
  const perRecipe = recipes ? Math.floor(quantity / recipes) : 0;
  return { recipes, perRecipe, tooFew: perRecipe < 4 };
}

export type PotionDecisionRecord = { strength: PotionEvidenceStrength; aligned: boolean };

/** 메인 점수는 그대로 두고, 결과 화면에서 풀어 볼 세부 값만 더한다. */
export function summarizePotionDecisions(decisions: readonly PotionDecisionRecord[], evidenceTimeouts: number) {
  const scored = decisions.flatMap((item, index) => item.strength === 'none' ? [] : [{ ...item, firstHalf: index < decisions.length / 2 }]);
  const rate = (items: readonly { aligned: boolean }[]) => items.length ? `${Math.round((items.filter((item) => item.aligned).length / items.length) * 100)}%` : '—';
  const strong = scored.filter((item) => item.strength === 'strong');
  return {
    evidenceOpposed: Math.max(0, scored.filter((item) => !item.aligned).length - evidenceTimeouts),
    strongEvidenceTrials: strong.length,
    strongEvidenceRate: rate(strong),
    firstHalfEvidenceRate: rate(scored.filter((item) => item.firstHalf)),
    secondHalfEvidenceRate: rate(scored.filter((item) => !item.firstHalf)),
  };
}

export function potionCoach(input: { evidenceTrials: number; evidenceRate: number; timeouts: number; evidenceOpposed: number; weakOpposed: number; totalTrials?: number }): { title: string; copy: string } | null {
  const { evidenceTrials, evidenceRate, timeouts, evidenceOpposed, weakOpposed, totalTrials } = input;
  if (totalTrials && timeouts >= totalTrials) return {
    title: '시간 안에 고른 문제가 없었어요. 연습 모드에서 제한시간을 늘려 규칙부터 익혀 보세요.',
    copy: '재료 조합만 먼저 확인하고, 떠오르는 누적 우세색을 바로 고르세요. 처음 보는 조합은 아무 색이나 골라도 괜찮습니다.',
  };
  if (timeouts > evidenceOpposed) return {
    title: evidenceTrials > 0 && evidenceRate >= 85 ? '고른 문제는 근거대로 잘 판단했어요. 놓친 문제만 줄이면 됩니다.' : '시간 안에 고르지 못한 문제가 있었어요.',
    copy: '재료 조합만 먼저 확인하고, 떠오르는 누적 우세색을 바로 고르세요. 처음 보는 조합은 아무 색이나 골라도 괜찮습니다.',
  };
  if (evidenceOpposed > 0 && weakOpposed === evidenceOpposed) return {
    title: '근거가 약할 때만 반대로 골랐어요.',
    copy: '한 번 차이로는 어느 색이 우세한지 알기 어렵습니다. 같은 조합을 더 본 뒤 두 번 이상 차이 나는 색을 따라가세요.',
  };
  if (evidenceTrials > 0 && evidenceRate >= 85) return {
    title: '실제 색과 별개로, 누적 근거에 맞춰 안정적으로 판단했습니다.',
    copy: '확률 때문에 빗나간 결과는 신경 쓰지 말고, 지금처럼 같은 조합의 누적 우세색을 따라가세요.',
  };
  return null;
}

/** Adds an outcome only after the caller has actually disclosed its colour. */
export function recordVisiblePotionOutcome(
  history: PotionEvidenceHistory,
  recipeKey: string,
  outcome: PotionOutcome,
  outcomeWasVisible: boolean,
): PotionEvidenceHistory {
  if (!outcomeWasVisible) return history;
  const observed = history[recipeKey] ?? { red: 0, blue: 0 };
  return {
    ...history,
    [recipeKey]: { ...observed, [outcome]: observed[outcome] + 1 },
  };
}

export function buildPotionTrials(quantity: number, seed: number, comboSizes: readonly PotionComboSize[] = [1, 2, 3]): PotionTrial[] {
  if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError('마법약 시행 수는 1 이상의 정수여야 합니다.');
  const normalizedSizes = [...new Set(comboSizes)].filter((size): size is PotionComboSize => size === 1 || size === 2 || size === 3);
  if (!normalizedSizes.length) throw new RangeError('마법약 재료 수는 1·2·3개 중 하나 이상이어야 합니다.');
  const recipePool = Array.from({ length: POTION_RECIPE_COMBOS.length }, (_, index) => index).filter((recipe) => normalizedSizes.includes(POTION_RECIPE_COMBOS[recipe].length as PotionComboSize));
  const random = createRandom(seed);
  const outcomeRandom = createOutcomeRandom(seed);
  const probabilityMap = buildPotionProbabilityMap(seed);
  const trials: PotionTrial[] = [];
  while (trials.length < quantity) {
    const recipes = shuffled(recipePool, random);
    for (const recipe of recipes) {
      trials.push({ combo: [...POTION_RECIPE_COMBOS[recipe]], recipe, outcome: outcomeRandom() < probabilityMap[recipe] ? 'blue' : 'red' });
      if (trials.length === quantity) break;
    }
  }
  return trials;
}
