export const NBACK_GLYPH_COUNT = 15;
export const NBACK_GLYPHS_PER_GROUP = 3;
export const NBACK_GROUP_COUNT = NBACK_GLYPH_COUNT / NBACK_GLYPHS_PER_GROUP;
// 기업별 현행 총 문항 수는 공개되지 않았다. 아래 값은 공개 레거시 가이드의 약 3분 흐름을 참고한 독립 훈련용 고정값이다.
export const NBACK_SIMULATION_N2_PROBLEM_COUNT = 23;
export const NBACK_SIMULATION_N23_PROBLEM_COUNT = 24;

export type NBackTask = 'n2' | 'n23';
export type NBackSessionMode = NBackTask | 'real';
export type NBackDecision = 'second' | 'third' | 'neither';
export type NBackClassification = NBackDecision | 'ambiguous' | null;

export type NBackTrial = {
  id: string;
  variant: number;
  group: number;
  round: 1 | 2;
  task: NBackTask;
  position: number;
  scoredIndex: number | null;
  warmup: boolean;
  matchesSecond: boolean;
  matchesThird: boolean;
  answer: NBackDecision | null;
};

export type NBackSessionOptions = {
  mode: NBackSessionMode;
  group: number;
  round2Group?: number;
  seed: number;
  problemCount?: number;
};

export type NBackTrialOutcome =
  | 'warmup'
  | 'hit'
  | 'correct-rejection'
  | 'miss'
  | 'false-alarm'
  | 'wrong-lag'
  | 'omission';

export type NBackTrialScore = {
  scored: boolean;
  correct: boolean;
  outcome: NBackTrialOutcome;
  responseTimeMs: number | null;
};

type RandomSource = () => number;

// 앞 문항에 늦게 누른 키가 새 도형의 답으로 들어가지 않게 하는 구간. 사람이 새 도형을 보고 누르기에는 너무 짧은 시간이라
// 응답 제한시간과 반응시간 기준점은 그대로 둔다. 공식 값이 아니라 이 앱의 훈련값이다.
export const NBACK_LATE_PRESS_GUARD_MS = 150;

const N2_WARMUP_COUNT = 2;
const N23_WARMUP_COUNT = 3;

export function selectNBackGroup(seed: number, preferredGroup: number | null) {
  if (preferredGroup !== null) {
    if (!Number.isInteger(preferredGroup) || preferredGroup < 0 || preferredGroup >= NBACK_GROUP_COUNT) {
      throw new RangeError(`preferredGroup은 0~${NBACK_GROUP_COUNT - 1}의 정수 또는 null이어야 합니다.`);
    }
    return preferredGroup;
  }
  return (seed >>> 0) % NBACK_GROUP_COUNT;
}

function createRandom(seed: number): RandomSource {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function selectNBackRoundGroups(seed: number, preferredGroup: number | null, independentlyByRound: boolean) {
  if (preferredGroup !== null || !independentlyByRound) {
    const group = selectNBackGroup(seed, preferredGroup);
    return [group, group] as const;
  }
  const random = createRandom(seed);
  return [
    Math.floor(random() * NBACK_GROUP_COUNT),
    Math.floor(random() * NBACK_GROUP_COUNT),
  ] as const;
}

function shuffled<T>(items: readonly T[], random: RandomSource) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function balancedPlan(answers: readonly NBackDecision[], length: number, random: RandomSource) {
  const fullCycles = Math.floor(length / answers.length);
  const remainder = length % answers.length;
  const plan = answers.flatMap((answer) => Array.from({ length: fullCycles }, () => answer));
  plan.push(...shuffled(answers, random).slice(0, remainder));
  return shuffled(plan, random);
}

function pick<T>(items: readonly T[], random: RandomSource) {
  return items[Math.floor(random() * items.length)];
}

function glyphCandidates(group: number) {
  const first = group * NBACK_GLYPHS_PER_GROUP;
  return [first, first + 1, first + 2];
}

function assertOptions({ mode, group, round2Group, problemCount }: NBackSessionOptions) {
  if (!Number.isInteger(group) || group < 0 || group >= NBACK_GROUP_COUNT) {
    throw new RangeError(`group은 0~${NBACK_GROUP_COUNT - 1}의 정수여야 합니다.`);
  }
  if (round2Group !== undefined && (!Number.isInteger(round2Group) || round2Group < 0 || round2Group >= NBACK_GROUP_COUNT)) {
    throw new RangeError(`round2Group은 0~${NBACK_GROUP_COUNT - 1}의 정수여야 합니다.`);
  }
  if (mode !== 'real' && (!Number.isInteger(problemCount) || (problemCount ?? 0) < 1)) {
    throw new RangeError('연습 모드의 problemCount는 1 이상의 정수여야 합니다.');
  }
}

export function inspectNBackMatch(sequence: readonly number[], index: number) {
  return {
    matchesSecond: index >= 2 && sequence[index] === sequence[index - 2],
    matchesThird: index >= 3 && sequence[index] === sequence[index - 3],
  };
}

export function classifyNBackDecision(sequence: readonly number[], index: number, task: NBackTask): NBackClassification {
  const warmupCount = task === 'n2' ? N2_WARMUP_COUNT : N23_WARMUP_COUNT;
  if (index < warmupCount) return null;

  const { matchesSecond, matchesThird } = inspectNBackMatch(sequence, index);
  if (task === 'n2') return matchesSecond ? 'second' : 'neither';
  if (matchesSecond && matchesThird) return 'ambiguous';
  if (matchesSecond) return 'second';
  if (matchesThird) return 'third';
  return 'neither';
}

function buildN2Sequence(group: number, problemCount: number, random: RandomSource) {
  const glyphs = glyphCandidates(group);
  const sequence = shuffled(glyphs, random).slice(0, N2_WARMUP_COUNT);
  const plan = balancedPlan(['second', 'neither'], problemCount, random);

  for (const answer of plan) {
    const index = sequence.length;
    if (answer === 'second') sequence.push(sequence[index - 2]);
    else sequence.push(pick(glyphs.filter((glyph) => glyph !== sequence[index - 2]), random));
  }
  return sequence;
}

// 최근 세 칸(3번째 전, 2번째 전, 바로 전)의 같고 다름만 남긴 상태. 도형 자체는 결과에 영향을 주지 않는다.
function n23MemoryPattern(third: number, second: number, previous: number) {
  if (third === second) return second === previous ? 0 : 1;
  if (second === previous) return 2;
  return third === previous ? 3 : 4;
}
const N23_MEMORY_PATTERN_COUNT = 5;
const N23_LURE_RETRY_LIMIT = 60;

/**
 * 남은 정답 수를 정확히 채우며 끝까지 갈 수 있는 순서의 수를 센다.
 * 이 값으로 가중해 뽑으면 조건을 만족하는 모든 순서가 같은 확률로 나온다.
 * 이전 방식(도형을 고르게 뽑고 남은 개수만 맞추기)은 '둘 다 다름'이 앞쪽에서 소진돼
 * 문항 위치만 보고도 55%를 맞힐 수 있었다.
 */
function createN23PathCounter(glyphs: readonly number[], totals: Record<NBackDecision, number>) {
  const thirdSize = totals.third + 1;
  const neitherSize = totals.neither + 1;
  const memo = new Float64Array(N23_MEMORY_PATTERN_COUNT * (totals.second + 1) * thirdSize * neitherSize).fill(-1);

  return function count(third: number, second: number, previous: number, secondLeft: number, thirdLeft: number, neitherLeft: number): number {
    if (secondLeft + thirdLeft + neitherLeft === 0) return 1;
    const key = ((n23MemoryPattern(third, second, previous) * (totals.second + 1) + secondLeft) * thirdSize + thirdLeft) * neitherSize + neitherLeft;
    if (memo[key] >= 0) return memo[key];
    let total = 0;
    for (const glyph of glyphs) {
      if (glyph === second) {
        // 2번째 전과 3번째 전이 둘 다 같으면 정답이 둘이라 내지 않는다.
        if (glyph !== third && secondLeft > 0) total += count(second, previous, glyph, secondLeft - 1, thirdLeft, neitherLeft);
      } else if (glyph === third) {
        if (thirdLeft > 0) total += count(second, previous, glyph, secondLeft, thirdLeft - 1, neitherLeft);
      } else if (neitherLeft > 0) total += count(second, previous, glyph, secondLeft, thirdLeft, neitherLeft - 1);
    }
    memo[key] = total;
    return total;
  };
}

function pickWeighted<T>(items: readonly T[], weights: readonly number[], random: RandomSource) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let cursor = random() * total;
  let fallback = -1;
  for (let index = 0; index < items.length; index += 1) {
    if (weights[index] <= 0) continue;
    fallback = index;
    cursor -= weights[index];
    if (cursor < 0) return items[index];
  }
  if (fallback < 0) throw new Error('2·3-back 시퀀스를 안전하게 생성하지 못했습니다.');
  return items[fallback];
}

function buildN23Sequence(group: number, problemCount: number, random: RandomSource) {
  const glyphs = glyphCandidates(group);
  const totals: Record<NBackDecision, number> = { second: 0, third: 0, neither: 0 };
  for (const answer of balancedPlan(['second', 'third', 'neither'], problemCount, random)) totals[answer] += 1;
  const countPaths = createN23PathCounter(glyphs, totals);

  // 기억 준비 도형도 같은 기준으로 뽑아야 첫 채점 문항부터 정답이 치우치지 않는다.
  // 세 도형이 모두 같으면 화면이 멈춘 것처럼 보이므로 그 경우만 뺀다.
  const warmups = glyphs.flatMap((first) => glyphs.flatMap((second) => glyphs.map((third) => [first, second, third] as const)))
    .filter(([first, second, third]) => !(first === second && second === third));
  const warmupWeights = warmups.map(([first, second, third]) => countPaths(first, second, third, totals.second, totals.third, totals.neither));

  function drawSequence() {
    const remaining = { ...totals };
    const sequence: number[] = [...pickWeighted(warmups, warmupWeights, random)];
    let previousRepeatLures = 0;
    for (let scored = 0; scored < problemCount; scored += 1) {
      const [third, second, previous] = sequence.slice(-N23_WARMUP_COUNT);
      const candidates = glyphs.map((glyph) => {
        const decision = classifyNBackDecision([third, second, previous, glyph], N23_WARMUP_COUNT, 'n23');
        if (!decision || decision === 'ambiguous' || remaining[decision] === 0) return { glyph, decision: null, weight: 0 };
        const left = { ...remaining, [decision]: remaining[decision] - 1 };
        return { glyph, decision, weight: countPaths(second, previous, glyph, left.second, left.third, left.neither) };
      });
      const next = pickWeighted(candidates, candidates.map(({ weight }) => weight), random);
      if (next.decision) remaining[next.decision] -= 1;
      if (next.decision === 'neither' && next.glyph === previous) previousRepeatLures += 1;
      sequence.push(next.glyph);
    }
    return { sequence, previousRepeatLures };
  }

  // 바로 전 도형과 같지만 정답은 '둘 다 다름'인 유인 문항이 최소한은 들어가게 한다(24문항이면 2개).
  const minimumLures = Math.floor(totals.neither / 4);
  let drawn = drawSequence();
  for (let retry = 0; drawn.previousRepeatLures < minimumLures && retry < N23_LURE_RETRY_LIMIT; retry += 1) drawn = drawSequence();
  return drawn.sequence;
}

function buildRound(task: NBackTask, group: number, problemCount: number, round: 1 | 2, random: RandomSource) {
  const warmupCount = task === 'n2' ? N2_WARMUP_COUNT : N23_WARMUP_COUNT;
  const sequence = task === 'n2'
    ? buildN2Sequence(group, problemCount, random)
    : buildN23Sequence(group, problemCount, random);

  return sequence.map((variant, position): NBackTrial => {
    const { matchesSecond, matchesThird } = inspectNBackMatch(sequence, position);
    const answer = classifyNBackDecision(sequence, position, task);
    if (answer === 'ambiguous') throw new Error(`정답이 중복된 N-back 문항입니다: round=${round}, position=${position}`);
    return {
      id: `nback-${round}-${position}`,
      variant,
      group,
      round,
      task,
      position,
      scoredIndex: position < warmupCount ? null : position - warmupCount,
      warmup: position < warmupCount,
      matchesSecond,
      matchesThird,
      answer,
    };
  });
}

export function buildNBackSession(options: NBackSessionOptions) {
  assertOptions(options);
  const random = createRandom(options.seed);
  if (options.mode === 'real') {
    return [
      ...buildRound('n2', options.group, NBACK_SIMULATION_N2_PROBLEM_COUNT, 1, random),
      ...buildRound('n23', options.round2Group ?? options.group, NBACK_SIMULATION_N23_PROBLEM_COUNT, 2, random),
    ];
  }
  return buildRound(options.mode, options.group, options.problemCount!, options.mode === 'n2' ? 1 : 2, random);
}

export function scoreNBackResponse(trial: NBackTrial, response: NBackDecision | null, responseTimeMs: number | null): NBackTrialScore {
  if (trial.warmup || trial.answer === null) {
    return { scored: false, correct: false, outcome: 'warmup', responseTimeMs: null };
  }
  if (response === null) {
    return { scored: true, correct: false, outcome: 'omission', responseTimeMs: null };
  }
  const normalizedTime = responseTimeMs === null ? null : Math.max(0, Math.round(responseTimeMs));
  if (response === trial.answer) {
    return {
      scored: true,
      correct: true,
      outcome: trial.answer === 'neither' ? 'correct-rejection' : 'hit',
      responseTimeMs: normalizedTime,
    };
  }
  if (trial.answer === 'neither') {
    return { scored: true, correct: false, outcome: 'false-alarm', responseTimeMs: normalizedTime };
  }
  if (response === 'neither') {
    return { scored: true, correct: false, outcome: 'miss', responseTimeMs: normalizedTime };
  }
  return { scored: true, correct: false, outcome: 'wrong-lag', responseTimeMs: normalizedTime };
}

export function validateNBackSession(trials: readonly NBackTrial[]) {
  const errors: string[] = [];
  const rounds = new Map<number, NBackTrial[]>();
  for (const trial of trials) {
    const roundTrials = rounds.get(trial.round) ?? [];
    roundTrials.push(trial);
    rounds.set(trial.round, roundTrials);
  }

  for (const [round, roundTrials] of rounds) {
    const ordered = [...roundTrials].sort((left, right) => left.position - right.position);
    const sequence = ordered.map((trial) => trial.variant);
    const group = ordered[0]?.group;
    for (const trial of ordered) {
      if (trial.group !== group || Math.floor(trial.variant / NBACK_GLYPHS_PER_GROUP) !== group) {
        errors.push(`round ${round}: 선택한 3개 도형 묶음 밖의 자극이 섞였습니다.`);
      }
      const expected = classifyNBackDecision(sequence, trial.position, trial.task);
      if (expected === 'ambiguous') errors.push(`round ${round}, position ${trial.position}: 2-back·3-back 정답이 중복됩니다.`);
      else if (expected !== trial.answer) errors.push(`round ${round}, position ${trial.position}: 정답 데이터가 시퀀스와 다릅니다.`);
    }
  }
  return errors;
}
