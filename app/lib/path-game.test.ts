import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allPathPuzzles,
  buildPathPuzzles,
  createPathSessionScore,
  describePathMisses,
  finalizePathTrialScore,
  nextFenceValue,
  pathBaseId,
  pathDifficultyRank,
  pathMinimumClicks,
  pathPuzzleMeta,
  pathRelation,
  pathRouteResults,
  simulatePath,
  transformPathPuzzle,
  validatePathPuzzle,
  type Fence,
  type PathFocus,
  type PathPuzzle,
} from './path-game.ts';

test('16개 원본을 회전·반사한 128개 경로판의 기준 해답이 모두 유효하다', () => {
  const puzzles = allPathPuzzles();
  assert.equal(puzzles.length, 128);
  for (const puzzle of puzzles) assert.deepEqual(validatePathPuzzle(puzzle), [], puzzle.id);
});

test('같은 시드는 같은 경로판 순서를 만들고 16개 원판보다 다양한 판을 제공한다', () => {
  const first = buildPathPuzzles(24, 20260829);
  assert.deepEqual(first, buildPathPuzzles(24, 20260829));
  assert.notDeepEqual(first, buildPathPuzzles(24, 20260830));
  assert.ok(new Set(first.map((puzzle) => puzzle.id)).size > 16);
});

test('잘못된 문항 수와 변형 번호를 거부한다', () => {
  assert.throws(() => buildPathPuzzles(0, 1), RangeError);
  assert.throws(() => transformPathPuzzle(allPathPuzzles()[0], 8), RangeError);
});

test('T와 B 비교, 교차·평행 조합, 평행 우선 유형이 모두 출제된다', () => {
  const metas = allPathPuzzles().map(pathPuzzleMeta);
  for (const interaction of ['base', 'shared', 'detour'] as const) {
    for (const composition of ['crossing-only', 'parallel-only', 'mixed'] as const) {
      assert.ok(metas.some((meta) => meta.interaction === interaction && meta.composition === composition), `${interaction}/${composition}`);
    }
  }
  assert.ok(metas.some((meta) => meta.orderHint === 'parallel-first'));
});

test('비공식 개인 공략의 12개 대표 조합을 독자 문항으로 모두 포함한다', () => {
  const originals = allPathPuzzles().filter((puzzle) => puzzle.id.endsWith('-v0'));
  const signature = (puzzle: PathPuzzle) => {
    const meta = pathPuzzleMeta(puzzle);
    return `${meta.interaction}:C${meta.crossingCount}P${meta.parallelCount}:T${puzzle.target}:${meta.orderHint}`;
  };
  const actual = new Set(originals.map(signature));
  const expected = [
    'base:C3P0:T3:free',
    'base:C0P2:T4:free',
    'shared:C2P1:T2:free',
    'base:C1P2:T5:free',
    'base:C2P1:T4:free',
    'shared:C2P1:T3:free',
    'shared:C0P3:T5:free',
    'shared:C1P2:T3:free',
    'detour:C2P0:T3:free',
    'detour:C0P2:T5:free',
    'detour:C1P1:T5:parallel-first',
    'detour:C1P1:T4:parallel-first',
  ];
  for (const item of expected) assert.ok(actual.has(item), item);
});

test('연습 집중 유형은 선택한 조건의 문항만 반환한다', () => {
  const checks: Array<[PathFocus, (puzzle: PathPuzzle) => boolean]> = [
    ['base', (puzzle) => pathPuzzleMeta(puzzle).interaction === 'base'],
    ['shared', (puzzle) => pathPuzzleMeta(puzzle).interaction === 'shared'],
    ['detour', (puzzle) => pathPuzzleMeta(puzzle).interaction === 'detour'],
    ['crossing-only', (puzzle) => pathPuzzleMeta(puzzle).composition === 'crossing-only'],
    ['parallel-only', (puzzle) => pathPuzzleMeta(puzzle).composition === 'parallel-only'],
    ['mixed-pairs', (puzzle) => pathPuzzleMeta(puzzle).composition === 'mixed'],
    ['parallel-first', (puzzle) => pathPuzzleMeta(puzzle).orderHint === 'parallel-first'],
  ];
  for (const [focus, predicate] of checks) assert.ok(buildPathPuzzles(16, 8, focus).every(predicate), focus);
});

test('세션 안에서는 차량 수와 상호작용 난이도가 뒤로 갈수록 낮아지지 않는다', () => {
  const focuses: PathFocus[] = ['all', 'base', 'shared', 'detour', 'crossing-only', 'parallel-only', 'mixed-pairs', 'parallel-first'];
  for (let seed = 1; seed <= 50; seed += 1) {
    for (const focus of focuses) {
      const ranks = buildPathPuzzles(24, seed, focus).map(pathDifficultyRank);
      assert.ok(ranks.every((rank, index) => index === 0 || ranks[index - 1] <= rank), `${focus}/seed ${seed}`);
    }
  }
});

test('울타리는 방향을 직접 선택하며 같은 방향을 다시 고르면 제거된다', () => {
  assert.equal(nextFenceValue(undefined, 'slash'), 'slash');
  assert.equal(nextFenceValue('slash', 'slash'), undefined);
  assert.equal(nextFenceValue('slash', 'backslash'), 'backslash');
  assert.equal(nextFenceValue('backslash', 'slash'), 'slash');
});

function routesMatch(puzzle: PathPuzzle, fences: Record<string, Fence>) {
  return puzzle.vehicles.every((vehicle) => {
    const exit = simulatePath(vehicle.start, fences);
    return exit?.side === vehicle.goal.side && exit.index === vehicle.goal.index;
  });
}

function hasSolutionWithExactly(puzzle: PathPuzzle, count: number) {
  const fences: Record<string, Fence> = {};
  let found = false;
  function search(fromCell: number, remaining: number) {
    if (found) return;
    if (remaining === 0) {
      found = routesMatch(puzzle, fences);
      return;
    }
    for (let cell = fromCell; cell <= 25 - remaining; cell += 1) {
      const key = `${Math.floor(cell / 5)}-${cell % 5}`;
      fences[key] = 'slash';
      search(cell + 1, remaining - 1);
      if (found) return;
      fences[key] = 'backslash';
      search(cell + 1, remaining - 1);
      if (found) return;
      delete fences[key];
    }
  }
  search(0, count);
  return found;
}

test('16개 원본의 목표 울타리 수보다 적은 해답은 존재하지 않는다', { timeout: 30_000 }, () => {
  const originals = allPathPuzzles().filter((puzzle) => puzzle.id.endsWith('-v0'));
  assert.equal(originals.length, 16);
  for (const puzzle of originals) {
    for (let count = 0; count < puzzle.target; count += 1) {
      assert.equal(hasSolutionWithExactly(puzzle, count), false, `${puzzle.id}: ${count}개 울타리 해답이 발견됨`);
    }
  }
});

test('경로를 연결하지 못한 실패 제출은 연결 시간과 완료 수에 섞이지 않는다', () => {
  const score = finalizePathTrialScore(createPathSessionScore(), {
    success: false,
    hadError: false,
    functionalReached: false,
    functionalRtMs: null,
    responseTimeMs: 8_200,
    clicks: 4,
  });
  assert.deepEqual(score.rts, []);
  assert.equal(score.functionalCompleted, 0);
  assert.equal(score.errors, 1);
});

test('경로 연결 뒤 울타리 수를 고치지 못하고 시간초과해도 최초 연결 기록은 보존한다', () => {
  const score = finalizePathTrialScore(createPathSessionScore(), {
    success: false,
    hadError: true,
    functionalReached: true,
    functionalRtMs: 4_100,
    responseTimeMs: 30_000,
    clicks: 7,
  });
  assert.deepEqual(score.rts, [4_100]);
  assert.equal(score.functionalCompleted, 1);
  assert.equal(score.correct, 0);
  assert.equal(score.correctedAfterRetry, 0);
});

test('오답 제출 뒤 완전 해결하면 첫 제출 점수와 수정 완료를 분리한다', () => {
  const score = finalizePathTrialScore(createPathSessionScore(), {
    success: true,
    hadError: true,
    functionalReached: true,
    functionalRtMs: 5_200,
    responseTimeMs: 7_800,
    clicks: 9,
  });
  assert.deepEqual(score.rts, [5_200]);
  assert.equal(score.correct, 0);
  assert.equal(score.errors, 1);
  assert.equal(score.functionalCompleted, 1);
  assert.equal(score.correctedAfterRetry, 1);
});

// 최소 해답을 전부 찾는다. 5×5 정수 격자로 빠르게 돌리고, 찾은 해답은 실제 simulatePath로 다시 확인한다.
function allMinimumSolutions(vehicleList: PathPuzzle['vehicles'], count: number) {
  const grid = new Uint8Array(25);
  const sides = { top: 0, bottom: 10, left: 20, right: 30 } as const;
  const starts = vehicleList.map(({ start }) => start.side === 'top' ? [0, start.index, 1, 0] : start.side === 'bottom' ? [4, start.index, -1, 0] : start.side === 'left' ? [start.index, 0, 0, 1] : [start.index, 4, 0, -1]);
  const goals = vehicleList.map(({ goal }) => sides[goal.side] + goal.index);
  const solutions: Array<{ fences: Record<string, Fence>; cells: number[][] }> = [];
  const trace = (vehicle: number) => {
    let [row, col, dr, dc] = starts[vehicle];
    const turns: number[] = [];
    for (let step = 0; step < 80; step += 1) {
      const fence = grid[row * 5 + col];
      if (fence) { turns.push(row * 5 + col); [dr, dc] = fence === 1 ? [-dc, -dr] : [dc, dr]; }
      row += dr; col += dc;
      if (row < 0) return { exit: sides.top + col, turns };
      if (row > 4) return { exit: sides.bottom + col, turns };
      if (col < 0) return { exit: sides.left + row, turns };
      if (col > 4) return { exit: sides.right + row, turns };
    }
    return { exit: -1, turns };
  };
  const place = (from: number, left: number) => {
    if (!left) {
      const cells: number[][] = [];
      for (let vehicle = 0; vehicle < starts.length; vehicle += 1) {
        const route = trace(vehicle);
        if (route.exit !== goals[vehicle]) return;
        cells.push(route.turns);
      }
      const fences = Object.fromEntries([...grid].flatMap((fence, cell) => fence ? [[`${Math.floor(cell / 5)}-${cell % 5}`, fence === 1 ? 'slash' as const : 'backslash' as const]] : []));
      solutions.push({ fences, cells });
      return;
    }
    for (let cell = from; cell <= 25 - left; cell += 1) {
      for (const fence of [1, 2]) { grid[cell] = fence; place(cell + 1, left - 1); }
      grid[cell] = 0;
    }
  };
  place(0, count);
  return solutions;
}

test('교차쌍을 1개로 잇는 자리는 한 칸, 평행쌍을 2개로 잇는 방법은 5가지다', () => {
  const markers = (['top', 'bottom', 'left', 'right'] as const).flatMap((side) => [0, 1, 2, 3, 4].map((index) => ({ side, index })));
  const base = allPathPuzzles()[0].vehicles[0];
  const counts = { crossing: new Set<number>(), parallel: new Set<number>() };
  for (const start of markers) for (const goal of markers) {
    if (start === goal) continue;
    const relation = pathRelation(start, goal);
    if (relation === 'straight') continue;
    counts[relation].add(allMinimumSolutions([{ ...base, start, goal }], relation === 'crossing' ? 1 : 2).length);
  }
  assert.deepEqual([...counts.crossing], [1]);
  assert.deepEqual([...counts.parallel], [5]);
});

test('공략의 배치 순서가 모든 원본 판의 최소 해답과 맞는다 (T≤B 교차 먼저, T>B 평행 먼저)', { timeout: 30_000 }, () => {
  // 회전·반사판은 원본과 해답이 일대일로 대응하므로 원본 16판이면 128판을 모두 확인한 것과 같다.
  for (const puzzle of allPathPuzzles().filter((item) => item.id.endsWith('-v0'))) {
    const meta = pathPuzzleMeta(puzzle);
    const relations = puzzle.vehicles.map((vehicle) => pathRelation(vehicle.start, vehicle.goal));
    const solutions = allMinimumSolutions(puzzle.vehicles, puzzle.target);
    assert.ok(solutions.length > 0, puzzle.id);
    for (const { fences } of solutions) assert.ok(routesMatch(puzzle, fences), puzzle.id);
    const direct = (relation: 'crossing' | 'parallel', turns: number) => solutions.filter(({ cells }) => relations.every((item, index) => item !== relation || cells[index].length === turns)).length;
    if (meta.interaction !== 'detour') {
      // 교차쌍 하나하나는 정해진 한 칸에 놓고도 최소로 풀린다.
      relations.forEach((relation, index) => { if (relation === 'crossing') assert.ok(solutions.some(({ cells }) => cells[index].length === 1), `${puzzle.id}: ${puzzle.vehicles[index].id}`); });
      // 모두 한꺼번에 그 칸에 놓을 수 없는 판은 하나뿐이고, 그때도 교차쌍 하나만 돌리면 된다. 공략에 이 예외를 함께 적었다.
      if (meta.crossingCount) assert.equal(direct('crossing', 1) > 0, puzzle.id !== 'base-mixed-c2p1-v0', puzzle.id);
      if (puzzle.id === 'base-mixed-c2p1-v0') for (const { cells } of solutions) assert.equal(relations.filter((relation, index) => relation === 'crossing' && cells[index].length > 1).length, 1);
    }
    else if (meta.composition === 'mixed') {
      assert.ok(direct('parallel', 2) > direct('crossing', 1), `${puzzle.id}: 평행을 기본형으로 두는 해답이 더 많아야 함`);
      assert.equal(puzzle.orderHint, 'parallel-first', puzzle.id);
    }
  }
});

test('서로 다른 원본을 먼저 내고 3문항만 뽑아도 기본·공유·우회가 모두 들어간다', () => {
  const focusBases: Array<[PathFocus, number]> = [['all', 16], ['base', 4], ['shared', 7], ['detour', 5], ['crossing-only', 3], ['parallel-only', 5], ['mixed-pairs', 8], ['parallel-first', 3]];
  for (let seed = 1; seed <= 100; seed += 1) {
    for (const [focus, bases] of focusBases) {
      for (const quantity of [3, 4, 12]) {
        const puzzles = buildPathPuzzles(quantity, seed * 7919, focus);
        // 예전에는 실전형 4문항의 30%, 교차쌍 집중 3문항의 75%에서 같은 원본이 돌아간 채 다시 나왔다.
        assert.equal(new Set(puzzles.map(pathBaseId)).size, Math.min(quantity, bases), `${focus}/${quantity}/seed ${seed}`);
        assert.equal(new Set(puzzles.map((puzzle) => puzzle.id)).size, quantity, `${focus}/${quantity}/seed ${seed}`);
        if (focus === 'all') assert.equal(new Set(puzzles.map((puzzle) => pathPuzzleMeta(puzzle).interaction)).size, 3, `${quantity}/seed ${seed}`);
      }
    }
  }
});

test('모든 원본이 실전형 4문항에 고르게 나온다', () => {
  const counts = new Map<string, number>();
  for (let seed = 1; seed <= 1600; seed += 1) for (const puzzle of buildPathPuzzles(4, seed * 104729)) counts.set(pathBaseId(puzzle), (counts.get(pathBaseId(puzzle)) ?? 0) + 1);
  assert.equal(counts.size, 16);
  // 유형마다 한 판씩 넣으므로 원본 수가 적은 유형이 조금 더 자주 나온다. 고르게 나오면 평균 400회.
  for (const [baseId, count] of counts) assert.ok(count > 200 && count < 680, `${baseId}: ${count}`);
});

test('경로가 틀리면 어느 차량이 어디로 갔고 목표가 어디인지 글로 알려 준다', () => {
  const puzzle = allPathPuzzles().find((item) => item.id === 'shared-crossing-2-v0')!;
  const empty = pathRouteResults(puzzle, {});
  assert.deepEqual(empty.map((route) => route.arrived), [false, false]);
  assert.equal(describePathMisses(empty), 'A 차량은 오른쪽 3번으로 나갔습니다(목표 위쪽 5번). B 차량은 위쪽 5번으로 나갔습니다(목표 오른쪽 3번).');
  const other = allPathPuzzles().find((item) => item.id === 'base-crossing-3-v0')!;
  assert.match(describePathMisses(pathRouteResults(other, { '2-0': 'slash' })), /^B 차량은 .*맞은 차량: A$/);
  assert.ok(pathRouteResults(puzzle, puzzle.correct).every((route) => route.arrived));
});

test('더 누른 횟수는 입력 방식에 맞는 최소 클릭을 뺀 값이고, 못 푼 문제는 세지 않는다', () => {
  const fences: Record<string, Fence> = { '0-0': 'slash', '1-1': 'backslash' };
  assert.equal(pathMinimumClicks(fences), 2);
  assert.equal(pathMinimumClicks(fences, new Set(['0-0', '1-1'])), 3);
  const trial = { success: true, hadError: false, functionalReached: true, functionalRtMs: 1_000, responseTimeMs: 1_000, clicks: 5, extraClicks: 3 };
  const solved = finalizePathTrialScore(createPathSessionScore(), trial);
  assert.equal(solved.extraClicks, 3);
  assert.equal(finalizePathTrialScore(solved, { ...trial, success: false }).extraClicks, 3);
});

test('배치는 맞았지만 확인을 안 누른 문제는 연결 완료에 넣지 않고 따로 센다', () => {
  const score = finalizePathTrialScore(createPathSessionScore(), { success: false, hadError: false, functionalReached: false, functionalRtMs: null, responseTimeMs: 60_000, clicks: 5, connectedUnsubmitted: true });
  assert.equal(score.functionalCompleted, 0);
  assert.equal(score.connectedUnsubmitted, 1);
  assert.deepEqual(score.rts, []);
});
