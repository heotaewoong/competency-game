export type CountSideStyle = {
  word: string;
  // 이 쪽 단어들의 평균 글자 크기(px)와 단어가 퍼지는 넓이 비율(0~1).
  fontSize: number;
  spread: number;
};
export type CountTrial = {
  left: number;
  right: number;
  difficulty: number;
  leftStyle: CountSideStyle;
  rightStyle: CountSideStyle;
  // 적은 쪽 글자가 더 큰 문항인지, 적은 쪽이 더 빽빽한 문항인지.
  sizeMisleads: boolean;
  densityMisleads: boolean;
  layoutSeed: number;
};
export type CountToken = { x: number; y: number; fontSize: number; fontWeight: number };
export type CountFocus = 'progressive' | 'foundation' | 'precision';

// 2023 공개 레거시 규칙의 의미 방해자극을 재현하되 실제 문항은
// 복제하지 않은 독자 제작 상반 의미 단어쌍이다.
export const COUNT_WORD_PAIRS = [
  ['성공', '실패'],
  ['안전', '위험'],
  ['칭찬', '비난'],
  ['기쁨', '슬픔'],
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
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

type CountCondition = { largerOnLeft: boolean; positiveIsLarger: boolean; sizeMisleads: boolean; densityMisleads: boolean };

// 서로 정반대인 조건을 짝으로 이어 붙여, 문항 수가 몇 개든 조건마다 반반(최대 1문항 차이)이 되게 한다.
// 남는 한 문항의 방향은 세션마다 달라진다.
function buildConditionPlan(quantity: number, random: () => number): CountCondition[] {
  const mask = Math.floor(random() * 16);
  const pairs = shuffled([0, 1, 2, 3, 4, 5, 6, 7], random).flatMap((code) => [code, 15 - code]);
  const plan = Array.from({ length: quantity }, (_, index) => {
    const code = pairs[index % pairs.length] ^ mask;
    return { largerOnLeft: (code & 1) > 0, positiveIsLarger: (code & 2) > 0, sizeMisleads: (code & 4) > 0, densityMisleads: (code & 8) > 0 };
  });
  return shuffled(plan, random);
}

const COUNT_BASE_FONT_PX = 15.5;

export function buildCountTrials(quantity: number, seed: number, focus: CountFocus = 'progressive'): CountTrial[] {
  if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError('개수 비교 문항 수는 1 이상의 정수여야 합니다.');
  const random = createRandom(seed);
  const conditions = buildConditionPlan(quantity, random);
  // 네 단어쌍을 섞어 돌려 써서 한 세션에 모두 나오게 한다.
  const wordPairs: Array<(typeof COUNT_WORD_PAIRS)[number]> = [];
  while (wordPairs.length < quantity) wordPairs.push(...shuffled(COUNT_WORD_PAIRS, random));
  return Array.from({ length: quantity }, (_, index) => {
    const sessionProgress = quantity === 1 ? 0 : index / (quantity - 1);
    const progress = focus === 'foundation' ? sessionProgress * 0.35 : focus === 'precision' ? 0.65 + sessionProgress * 0.35 : sessionProgress;
    const lower = 10 + Math.round(progress * 10) + Math.floor(random() * 3);
    const gap = Math.max(2, 7 - Math.round(progress * 5));
    const higher = lower + gap;
    const { largerOnLeft, positiveIsLarger, sizeMisleads, densityMisleads } = conditions[index];
    const countRatio = higher / lower;

    // 큰 글자와 작은 글자의 비를 개수 비보다 크게 잡아야, 적은 쪽 글자가 클 때
    // 글자가 차지한 넓이와 글자 길이의 합까지 적은 쪽이 더 많아진다.
    const fontRatio = countRatio * (1.04 + random() * 0.1);
    const bigFont = COUNT_BASE_FONT_PX * Math.sqrt(fontRatio);
    const smallFont = COUNT_BASE_FONT_PX / Math.sqrt(fontRatio);

    // 빽빽함이 속이는 문항은 적은 쪽을 좁게 모으고, 아니면 많은 쪽을 조금 좁게 모은다.
    // 그러면 퍼진 넓이도 절반은 맞고 절반은 틀린 단서가 된다.
    const squeeze = 0.72 + random() * 0.1;
    const higherStyle = { fontSize: sizeMisleads ? smallFont : bigFont, spread: densityMisleads ? 1 : squeeze };
    const lowerStyle = { fontSize: sizeMisleads ? bigFont : smallFont, spread: densityMisleads ? squeeze / countRatio : 1 };
    const [positive, negative] = wordPairs[index];
    const higherWord = positiveIsLarger ? positive : negative;
    const lowerWord = positiveIsLarger ? negative : positive;
    const higherSide = { ...higherStyle, word: higherWord };
    const lowerSide = { ...lowerStyle, word: lowerWord };
    return {
      left: largerOnLeft ? higher : lower,
      right: largerOnLeft ? lower : higher,
      difficulty: Math.round(progress * 100),
      leftStyle: largerOnLeft ? higherSide : lowerSide,
      rightStyle: largerOnLeft ? lowerSide : higherSide,
      sizeMisleads,
      densityMisleads,
      layoutSeed: Math.floor(random() * 0x7fffffff) + 1,
    };
  });
}

// 두 글자 단어가 차지하는 칸. 가로는 글자 두 개, 세로는 줄 높이 정도다.
export const COUNT_WORD_WIDTH_EM = 2;
export const COUNT_WORD_HEIGHT_EM = 1.2;
const FONT_STEPS = [-0.1, -0.05, 0, 0.05, 0.1];
const MIN_LAYOUT_SCALE = 0.7;

function chooseGrid(count: number, width: number, height: number) {
  let best = { columns: 1, rows: count, room: 0 };
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const room = Math.min(width / columns / COUNT_WORD_WIDTH_EM, height / rows / COUNT_WORD_HEIGHT_EM);
    if (room > best.room) best = { columns, rows, room };
  }
  return best;
}

/**
 * 단어판 한 칸의 실제 크기(px)에 맞춰 좌우 단어 자리를 정한다.
 * 단어마다 칸을 하나씩 주고 그 안에서만 흔들어 단어끼리 겹치지 않게 한다.
 * 판이 좁으면 좌우 글자를 같은 비율로 줄이므로 좌우 차이는 그대로다.
 */
export function layoutCountTrial(trial: CountTrial, width: number, height: number): { left: CountToken[]; right: CountToken[] } {
  const random = createRandom(trial.layoutSeed);
  const sides = [
    { count: trial.left, style: trial.leftStyle },
    { count: trial.right, style: trial.rightStyle },
  ].map(({ count, style }) => {
    const side = Math.sqrt(style.spread);
    return { count, style, side, grid: chooseGrid(count, width * side, height * side) };
  });
  const largestStep = 1 + FONT_STEPS[FONT_STEPS.length - 1];
  const scale = Math.max(MIN_LAYOUT_SCALE, Math.min(1, ...sides.map(({ grid, style }) => grid.room / (style.fontSize * largestStep))));
  const [left, right] = sides.map(({ count, style, side, grid }) => {
    const regionWidth = width * side;
    const regionHeight = height * side;
    const originX = random() * (width - regionWidth);
    const originY = random() * (height - regionHeight);
    const cellWidth = regionWidth / grid.columns;
    const cellHeight = regionHeight / grid.rows;
    const cells = shuffled(Array.from({ length: grid.columns * grid.rows }, (_, index) => index), random).slice(0, count);
    return cells.map((cell, index) => {
      const fontSize = style.fontSize * scale * (1 + FONT_STEPS[index % FONT_STEPS.length]);
      const slackX = Math.max(0, cellWidth - fontSize * COUNT_WORD_WIDTH_EM);
      const slackY = Math.max(0, cellHeight - fontSize * COUNT_WORD_HEIGHT_EM);
      const x = originX + (cell % grid.columns + 0.5) * cellWidth + (random() - 0.5) * slackX;
      const y = originY + (Math.floor(cell / grid.columns) + 0.5) * cellHeight + (random() - 0.5) * slackY;
      return { x: (x / width) * 100, y: (y / height) * 100, fontSize, fontWeight: 500 + (index % 3) * 150 };
    });
  });
  return { left, right };
}
