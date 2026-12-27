export type MouseTrial = {
  mice: number[];
  cats: number[];
  red: number;
  blue: number;
  redCaught: boolean;
  blueCaught: boolean;
};
export type MouseLoad = 'progressive' | 'foundation' | 'challenge';

export const MOUSE_DECISION_OPTIONS = [
  { key: '1', caught: false, confidence: 4, label: '매우 확실' },
  { key: '2', caught: false, confidence: 3, label: '확실' },
  { key: '3', caught: false, confidence: 2, label: '조금 확실' },
  { key: '4', caught: false, confidence: 1, label: '불확실' },
  { key: '5', caught: true, confidence: 1, label: '불확실' },
  { key: '6', caught: true, confidence: 2, label: '조금 확실' },
  { key: '7', caught: true, confidence: 3, label: '확실' },
  { key: '8', caught: true, confidence: 4, label: '매우 확실' },
] as const;

const MOUSE_BOARD_CELL_COUNT = 36;

const outcomes = [
  { redCaught: false, blueCaught: false },
  { redCaught: false, blueCaught: true },
  { redCaught: true, blueCaught: false },
  { redCaught: true, blueCaught: true },
] as const;

function createRandom(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

// 네 조합을 세션 전체에서 고르게 나누되 순서는 통째로 섞는다.
// 네 라운드마다 한 번씩 내면 앞 세 라운드로 네 번째 정답을 미리 알 수 있다.
function balancedOutcomes(length: number, random: () => number) {
  const fullCycles = Math.floor(length / outcomes.length);
  const plan = Array.from({ length: fullCycles }, () => outcomes).flat();
  plan.push(...shuffled(outcomes, random).slice(0, length % outcomes.length));
  return shuffled(plan, random);
}

// 목록을 칸 번호 순으로 돌려준다. 뽑은 순서를 그대로 두면 화면 읽기 안내의 앞쪽 좌표만 듣고 답을 알 수 있다.
const byCell = (left: number, right: number) => left - right;

function buildTrial(redCaught: boolean, blueCaught: boolean, itemCount: number, random: () => number): MouseTrial {
  // 정해 둔 판을 외워서 풀지 못하도록 라운드마다 36칸 전체에서 새로 뽑는다.
  const [red, blue, ...otherCells] = shuffled(Array.from({ length: MOUSE_BOARD_CELL_COUNT }, (_, cell) => cell), random);
  const caughtCells = [...(redCaught ? [red] : []), ...(blueCaught ? [blue] : [])];
  const mice = [...caughtCells, ...shuffled(otherCells, random).slice(0, itemCount - caughtCells.length)].sort(byCell);
  const cats = shuffled(otherCells, random).slice(0, itemCount - 2).sort(byCell);
  return { mice, cats, red, blue, redCaught, blueCaught };
}

export function buildMouseTrials(quantity: number, seed: number, load: MouseLoad = 'progressive'): MouseTrial[] {
  if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError('고양이 라운드 수는 1 이상의 정수여야 합니다.');
  const random = createRandom(seed);
  return balancedOutcomes(quantity, random).map(({ redCaught, blueCaught }, index) => {
    const progress = quantity === 1 ? 0 : index / (quantity - 1);
    const itemCount = load === 'foundation' ? 6 + Math.round(progress) : load === 'challenge' ? 9 + Math.round(progress) : 6 + Math.round(progress * 4);
    return buildTrial(redCaught, blueCaught, itemCount, random);
  });
}

export type MouseDecisionRecord = { expected: boolean; answer: boolean | null; confidence: number };

const averageLabel = (values: readonly number[]) => values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : '—';
const percentLabel = (correct: number, total: number) => total ? `${Math.round((correct / total) * 100)}%` : '—';

/** 결과에 저장하는 확신도 지표. 공식 채점식이 아니라 이 앱의 자체 지표다. */
export function summarizeMouseDecisions(decisions: readonly MouseDecisionRecord[]): Record<string, number | string> {
  const answered = decisions.filter(({ answer }) => answer !== null);
  const correct = answered.filter(({ answer, expected }) => answer === expected);
  const wrong = answered.filter(({ answer, expected }) => answer !== expected);
  const accuracyWhen = (expected: boolean) => {
    const items = decisions.filter((item) => item.expected === expected);
    return percentLabel(items.filter(({ answer }) => answer === expected).length, items.length);
  };
  return {
    averageConfidence: averageLabel(answered.map(({ confidence }) => confidence)),
    confidenceResponses: answered.length,
    confidenceWhenCorrect: averageLabel(correct.map(({ confidence }) => confidence)),
    confidenceWhenWrong: averageLabel(wrong.map(({ confidence }) => confidence)),
    unsureCorrect: correct.filter(({ confidence }) => confidence === 1).length,
    answeredAccuracy: percentLabel(correct.length, answered.length),
    timeouts: decisions.length - answered.length,
    caughtAccuracy: accuracyWhen(true),
    missedAccuracy: accuracyWhen(false),
  };
}

/** 확신도를 어떻게 썼는지 한 문장으로 돌려준다. 새 지표가 없는 예전 기록은 null이다. */
export function mouseConfidenceAdvice(detail: Record<string, number | string> | undefined) {
  if (typeof detail?.unsureCorrect !== 'number' || typeof detail.confidenceResponses !== 'number') return null;
  if (detail.confidenceResponses === 0) return '확신도를 고른 판단이 없어서 비교할 수 없습니다.';
  const correct = Number(detail.confidenceWhenCorrect);
  const wrong = Number(detail.confidenceWhenWrong);
  const correctCount = typeof detail.correctCount === 'number' ? detail.correctCount : 0;
  if (correctCount > 0 && detail.unsureCorrect * 2 >= correctCount) return '맞힌 판단의 절반 이상을 불확실로 표시했습니다. 위치가 또렷했다면 확신도를 더 높여도 됩니다.';
  if (Number.isFinite(correct) && Number.isFinite(wrong)) {
    if (wrong > correct) return '틀린 판단에 더 높은 확신을 줬습니다. 기억이 흐린 칸은 확신도를 낮춰 보세요.';
    if (wrong === correct) return '맞힌 판단과 틀린 판단의 확신도가 같습니다. 또렷한 칸과 흐린 칸을 나눠 표시해 보세요.';
    return '맞힌 판단에 더 높은 확신을 줬습니다. 지금처럼 기억이 또렷한 만큼만 확신하면 됩니다.';
  }
  return null;
}

export function validateMouseTrials(trials: readonly MouseTrial[]) {
  const errors: string[] = [];
  for (const [index, trial] of trials.entries()) {
    if ([trial.red, trial.blue, ...trial.mice, ...trial.cats].some((cell) => !Number.isInteger(cell) || cell < 0 || cell >= MOUSE_BOARD_CELL_COUNT)) errors.push(`${index + 1}번 라운드에 6×6 격자 밖의 칸이 있습니다.`);
    if ([trial.mice, trial.cats].some((cells) => cells.some((cell, position) => position > 0 && cell <= cells[position - 1]))) errors.push(`${index + 1}번 라운드의 위치 목록이 칸 순서가 아니라 정답 단서가 될 수 있습니다.`);
    if (trial.mice.length < 6 || trial.mice.length > 10 || new Set(trial.mice).size !== trial.mice.length) errors.push(`${index + 1}번 라운드의 생쥐 위치 수가 6~10개 고유 칸이 아닙니다.`);
    if (trial.cats.length + 2 !== trial.mice.length || new Set([trial.red, trial.blue, ...trial.cats]).size !== trial.cats.length + 2) errors.push(`${index + 1}번 라운드의 고양이 수 또는 위치가 잘못되었습니다.`);
    if (trial.mice.includes(trial.red) !== trial.redCaught) errors.push(`${index + 1}번 라운드의 빨간 고양이 정답이 위치와 다릅니다.`);
    if (trial.mice.includes(trial.blue) !== trial.blueCaught) errors.push(`${index + 1}번 라운드의 파란 고양이 정답이 위치와 다릅니다.`);
  }
  return errors;
}
