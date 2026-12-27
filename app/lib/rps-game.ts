export type RpsChoice = 'scissors' | 'rock' | 'paper';
export type RpsPerspective = 'player' | 'opponent';
export type RpsFocus = 'full' | 'player' | 'opponent' | 'mixed';
export type RpsPhase = '내 패 찾기' | '상대 패 찾기' | '관점 혼합';

export type RpsTrial = {
  shown: RpsChoice;
  unknown: RpsPerspective;
  answer: RpsChoice;
  phase: RpsPhase;
};

const choices: readonly RpsChoice[] = ['scissors', 'rock', 'paper'];
const losesTo: Record<RpsChoice, RpsChoice> = { scissors: 'rock', rock: 'paper', paper: 'scissors' };
const beats: Record<RpsChoice, RpsChoice> = { scissors: 'paper', rock: 'scissors', paper: 'rock' };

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

// 같은 조건이 이만큼까지는 이어질 수 있다. 더 짧게 막으면 다음 문제가 읽힌다.
export const RPS_MAX_HAND_RUN = 3;
export const RPS_MAX_PERSPECTIVE_RUN = 4;

function longestRun<T>(items: readonly T[]) {
  let longest = 0;
  let run = 0;
  items.forEach((item, index) => {
    run = index > 0 && item === items[index - 1] ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  return longest;
}

// 라운드 전체의 개수만 맞추고 통째로 섞는다. 두세 개씩 끊어 섞으면
// 묶음의 마지막 문제가 앞 문제로 정해지기 때문이다.
function balancedSequence<T>(items: readonly T[], length: number, random: () => number, maxRun: number) {
  // 나누어떨어지지 않을 때 하나 더 나오는 항목도 매번 새로 정한다.
  const order = shuffled(items, random);
  const pool = Array.from({ length }, (_, index) => order[index % order.length]);
  let result = shuffled(pool, random);
  for (let attempt = 0; attempt < 200 && longestRun(result) > maxRun; attempt += 1) result = shuffled(pool, random);
  return longestRun(result) > maxRun ? pool : result;
}

export function buildRpsTrials(quantity: number, seed: number, focus: RpsFocus = 'full'): RpsTrial[] {
  const minimum = focus === 'full' ? 3 : 1;
  if (!Number.isInteger(quantity) || quantity < minimum) throw new RangeError(`가위바위보 문항 수는 ${minimum} 이상의 정수여야 합니다.`);
  const random = createRandom(seed);
  const focusedPhase = focus === 'player' ? 0 : focus === 'opponent' ? 1 : focus === 'mixed' ? 2 : null;
  const phaseIndexes = Array.from({ length: quantity }, (_, index) => focusedPhase ?? Math.min(2, Math.floor((index * 3) / quantity)));
  const shownByPhase = [0, 1, 2].map((phase) => balancedSequence(choices, phaseIndexes.filter((value) => value === phase).length, random, RPS_MAX_HAND_RUN));
  const mixedCount = phaseIndexes.filter((value) => value === 2).length;
  const mixedPerspectives = balancedSequence<RpsPerspective>(['player', 'opponent'], mixedCount, random, RPS_MAX_PERSPECTIVE_RUN);
  const phaseOffsets = [0, 0, 0];
  let mixedOffset = 0;

  return phaseIndexes.map((phaseIndex) => {
    const shown = shownByPhase[phaseIndex][phaseOffsets[phaseIndex]++];
    const unknown: RpsPerspective = phaseIndex === 0 ? 'player' : phaseIndex === 1 ? 'opponent' : mixedPerspectives[mixedOffset++];
    return {
      shown,
      unknown,
      answer: unknown === 'player' ? losesTo[shown] : beats[shown],
      phase: phaseIndex === 0 ? '내 패 찾기' : phaseIndex === 1 ? '상대 패 찾기' : '관점 혼합',
    };
  });
}

export type RpsOutcome = { correct: boolean; rtMs: number | null };

// 라운드마다 난이도가 달라서 합친 숫자만으로는 어디서 느려지는지 알 수 없다.
export function summarizeRpsRounds(trials: readonly RpsTrial[], outcomes: readonly RpsOutcome[]): Record<string, number> {
  const detail: Record<string, number> = {};
  (['내 패 찾기', '상대 패 찾기', '관점 혼합'] as const).forEach((phase, phaseIndex) => {
    const round = outcomes.filter((_, index) => trials[index]?.phase === phase);
    if (round.length === 0) return;
    detail[`rpsRound${phaseIndex + 1}Accuracy`] = Math.round((round.filter((outcome) => outcome.correct).length / round.length) * 100);
    const times = round.flatMap((outcome) => outcome.rtMs === null ? [] : [outcome.rtMs]).sort((left, right) => left - right);
    const middle = Math.floor(times.length / 2);
    if (times.length > 0) detail[`rpsRound${phaseIndex + 1}MedianRt`] = Math.round(times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2);
  });
  return detail;
}
