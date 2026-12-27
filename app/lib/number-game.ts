export type NumberFocus = 'full' | 'flash' | 'rules';
export type NumberRound =
  | { mode: 'flash'; board: number[]; target: number; skip: null; double: [] }
  | { mode: 'rules'; board: number[]; target: null; skip: number; double: number[] };

export type NumberRoundPosition = {
  round: 1 | 2;
  index: number;
  total: number;
  startsRound: boolean;
  endsRound: boolean;
};

// 문항마다 시드를 조금씩 바꾸면 첫 난수가 거의 같아 특정 칸이 고정된다.
// 세션당 난수 흐름 하나를 이어 써서 모든 섞기가 서로 독립이 되게 한다.
function createRandom(seed: number) {
  let state = seed >>> 0;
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

const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export function numberExpected(round: NumberRound) {
  return round.mode === 'flash' ? [round.target] : Array.from({ length: 9 }, (_, index) => index + 1).flatMap((value) => value === round.skip ? [] : round.double.includes(value) ? [value, value] : [value]);
}

export type NumberInputError = 'number-flash-miss' | 'number-skip' | 'number-double-miss' | 'number-extra' | 'number-order';

export function classifyNumberInputError(round: NumberRound, expected: readonly number[], position: number, value: number): NumberInputError {
  if (round.mode === 'flash') return 'number-flash-miss';
  if (value === round.skip) return 'number-skip';
  if (position > 0 && expected[position] === expected[position - 1]) return 'number-double-miss';
  const repeatedCompletedDouble = position > 1
    && value === expected[position - 1]
    && expected[position - 1] === expected[position - 2]
    && expected[position] !== value;
  return repeatedCompletedDouble ? 'number-extra' : 'number-order';
}

/** 숫자를 읽었을 때의 받침에 맞춰 조사를 고른다. 일·삼·육·칠·팔은 받침이 있다. */
export function numberParticle(value: number, withFinal: string, withoutFinal: string) {
  return [1, 3, 6, 7, 8].includes(value) ? withFinal : withoutFinal;
}

export function numberRuleSentence(round: Extract<NumberRound, { mode: 'rules' }>) {
  const [first, second] = round.double;
  return `${round.skip}${numberParticle(round.skip, '은', '는')} 건너뛰고 ${first}${numberParticle(first, '과', '와')} ${second}${numberParticle(second, '은', '는')} 두 번 누릅니다.`;
}

export function describeNumberError(round: NumberRound, expected: readonly number[], position: number, errorCode: NumberInputError | 'timeout', value?: number) {
  const next = expected[Math.min(position, expected.length - 1)];
  const nextTurn = `${next}${numberParticle(next, '을', '를')} 누를 차례였습니다.`;
  if (errorCode === 'timeout') return round.mode === 'flash'
    ? `불이 들어온 숫자는 ${next}${numberParticle(next, '이었', '였')}습니다.`
    : nextTurn;
  const pressed = value === undefined ? '다른 숫자를' : `${value}${numberParticle(value, '을', '를')}`;
  if (errorCode === 'number-flash-miss') return `불이 들어온 숫자는 ${next}인데 ${pressed} 눌렀습니다.`;
  if (errorCode === 'number-skip' && round.mode === 'rules') return `${round.skip}${numberParticle(round.skip, '은', '는')} 건너뛰는 숫자입니다. ${nextTurn}`;
  if (errorCode === 'number-double-miss') return `${next}${numberParticle(next, '은', '는')} 두 번 눌러야 하는데 한 번만 눌렀습니다.`;
  if (errorCode === 'number-extra' && value !== undefined) return `${value}${numberParticle(value, '은', '는')} 두 번이면 끝입니다. ${nextTurn}`;
  return `${next}${numberParticle(next, '을', '를')} 누를 차례에 ${pressed} 눌렀습니다.`;
}

export type NumberTimingAttempt = { mode: NumberRound['mode']; success: boolean; rtMs: number; presses: number };

/** 라운드마다 해야 할 일이 달라 시간을 따로 잰다. 끝까지 맞힌 문항의 시간만 쓴다. */
export function summarizeNumberRounds(attempts: readonly NumberTimingAttempt[]) {
  const summarize = (mode: NumberRound['mode']) => {
    const played = attempts.filter((attempt) => attempt.mode === mode);
    const solved = played.filter((attempt) => attempt.success);
    const times = solved.map((attempt) => attempt.rtMs).sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    const mean = times.reduce((sum, time) => sum + time, 0) / Math.max(times.length, 1);
    const deviation = Math.sqrt(times.reduce((sum, time) => sum + (time - mean) ** 2, 0) / Math.max(times.length, 1));
    const presses = solved.reduce((sum, attempt) => sum + attempt.presses, 0);
    return {
      total: played.length,
      correct: solved.length,
      medianMs: times.length ? Math.round(times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2) : null,
      stability: times.length >= 2 && mean > 0 ? Math.max(0, Math.round(100 - Math.min(100, (deviation / mean) * 100))) : null,
      perPressMs: presses ? Math.round(solved.reduce((sum, attempt) => sum + attempt.rtMs, 0) / presses) : null,
    };
  };
  return { flash: summarize('flash'), rules: summarize('rules') };
}

export function numberRoundPosition(rounds: readonly NumberRound[], attemptIndex: number): NumberRoundPosition {
  const current = rounds[attemptIndex];
  if (!current) throw new RangeError('숫자 누르기 문제 위치가 전체 문제 수를 벗어났습니다.');
  const indices = rounds.flatMap((round, index) => round.mode === current.mode ? [index] : []);
  const indexInRound = indices.indexOf(attemptIndex);
  return {
    round: current.mode === 'flash' ? 1 : 2,
    index: indexInRound + 1,
    total: indices.length,
    startsRound: indexInRound === 0,
    endsRound: indexInRound === indices.length - 1,
  };
}

export function buildNumberRounds(quantity: number, seed: number, focus: NumberFocus = 'full'): NumberRound[] {
  const minimum = focus === 'full' ? 2 : 1;
  if (!Number.isInteger(quantity) || quantity < minimum) throw new RangeError(`숫자 누르기 문항 수는 ${minimum} 이상의 정수여야 합니다.`);
  const flashCount = focus === 'flash' ? quantity : focus === 'rules' ? 0 : Math.max(1, Math.floor(quantity / 2));
  const random = createRandom(seed);
  const flashTargets = Array.from({ length: Math.ceil(flashCount / 9) }, () => shuffled(NUMBERS, random)).flat().slice(0, flashCount);
  return Array.from({ length: quantity }, (_, index): NumberRound => {
    const board = shuffled(NUMBERS, random);
    if (index < flashCount) return { mode: 'flash', board, target: flashTargets[index], skip: null, double: [] };
    // 9를 건너뛰는 문항은 8까지만 누르면 끝나 참는 연습이 되지 않는다. 그래서 1~8에서만 고른다.
    const skip = 1 + Math.floor(random() * 8);
    const double = shuffled(NUMBERS.filter((value) => value !== skip), random).slice(0, 2).sort((a, b) => a - b);
    return { mode: 'rules', board, target: null, skip, double };
  });
}
