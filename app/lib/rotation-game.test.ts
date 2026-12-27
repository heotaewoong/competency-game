import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ROTATION_LETTERS,
  ROTATION_PHASE_END_MIN_EXPOSURE_MS,
  ROTATION_TRANSFORM_IDS,
  buildRotationPuzzles,
  canonicalRotationLetters,
  canonicalRotationTransformIds,
  classifyRotationError,
  matrixForRotationSequence,
  rotationMatrixDescription,
  rotationSequenceFrames,
  rotationShapeMatches,
  rotationTransformDefinition,
  rotationTransformDefinitions,
  rotationTransformGroups,
  rotationTransformStates,
  sameRotationMatrix,
  shortestRotationCorrection,
  shortestRotationSolution,
  shouldScoreRotationPhaseEnd,
} from './rotation-game.ts';

test('회전·반전 변환군은 16개 상태로 정규화된다', () => {
  assert.equal(rotationTransformStates.length, 16);
});

test('실전형 구간 종료는 충분히 노출된 미응답 문제만 점수에 포함한다', () => {
  assert.equal(shouldScoreRotationPhaseEnd(ROTATION_PHASE_END_MIN_EXPOSURE_MS - 1), false);
  assert.equal(shouldScoreRotationPhaseEnd(ROTATION_PHASE_END_MIN_EXPOSURE_MS), true);
  assert.equal(shouldScoreRotationPhaseEnd(179_000), true);
  assert.equal(shouldScoreRotationPhaseEnd(Number.NaN), false);
});

test('저장된 알파벳·변환 선택은 공식 순서로 중복과 잘못된 값을 제거한다', () => {
  assert.deepEqual(canonicalRotationLetters(['R', 'F', 'F', 'X', null]), ['F', 'R']);
  const transform = ROTATION_TRANSFORM_IDS[2];
  assert.deepEqual(canonicalRotationTransformIds(['bad', transform, transform]), [transform]);
});

test('모든 회전 상태는 스크린리더용 한국어 설명을 제공한다', () => {
  assert.equal(rotationMatrixDescription([1, 0, 0, 1]), '회전과 반전이 없는 정방향');
  for (const definition of rotationTransformDefinitions) {
    assert.equal(rotationMatrixDescription(definition.matrix), definition.label, definition.id);
  }
});

test('항등을 뺀 15개 목표 상태를 8개 훈련군으로 중복 없이 분류한다', () => {
  assert.equal(ROTATION_TRANSFORM_IDS.length, 15);
  assert.equal(new Set(ROTATION_TRANSFORM_IDS).size, 15);
  assert.equal(rotationTransformGroups.length, 8);
  assert.equal(new Set(rotationTransformDefinitions.map((definition) => definition.groupId)).size, 8);
  assert.equal(new Set(rotationTransformDefinitions.map((definition) => definition.matrix.join(','))).size, 15);
  assert.deepEqual(
    Object.fromEntries(rotationTransformGroups.map((group) => [group.id, rotationTransformDefinitions.filter((definition) => definition.groupId === group.id).length])),
    { 'turn-45': 2, 'turn-90': 2, 'turn-135': 2, 'turn-180': 1, 'mirror-lr': 1, 'mirror-ud': 1, 'mirror-oblique': 4, 'mirror-diagonal': 2 },
  );
});

test('15개 유형의 공식은 목표 행렬과 일치하고 실제 최소 3클릭 이내다', () => {
  for (const definition of rotationTransformDefinitions) {
    assert.equal(sameRotationMatrix(matrixForRotationSequence(definition.sequence), definition.matrix), true, definition.id);
    assert.ok(definition.sequence.length >= 1 && definition.sequence.length <= 3, definition.id);
    assert.equal(rotationTransformStates.some((state) => sameRotationMatrix(state.matrix, definition.matrix)), true, definition.id);
  }
});

test('P형·b형으로 중복되던 샌드위치 공식은 두 대각선 상태로만 정규화된다', () => {
  assert.equal(
    sameRotationMatrix(matrixForRotationSequence(['left', 'flip-x', 'right']), matrixForRotationSequence(['left', 'left', 'flip-x'])),
    true,
  );
  assert.equal(
    sameRotationMatrix(matrixForRotationSequence(['left', 'flip-y', 'right']), matrixForRotationSequence(['left', 'left', 'flip-y'])),
    true,
  );
  assert.equal(
    sameRotationMatrix(matrixForRotationSequence(['left', 'flip-x', 'right']), matrixForRotationSequence(['left', 'flip-y', 'right'])),
    false,
  );
  assert.equal(sameRotationMatrix(rotationTransformDefinition('mirror-diagonal-up').matrix, [0, -1, -1, 0]), true);
  assert.equal(sameRotationMatrix(rotationTransformDefinition('mirror-diagonal-down').matrix, [0, 1, 1, 0]), true);
});

test('수학 좌표 y=x·y=-x 축대칭은 좌45° 샌드위치 공식과 정확히 일치한다', () => {
  const yEqualsX = matrixForRotationSequence(['left', 'flip-x', 'right']);
  const yEqualsNegativeX = matrixForRotationSequence(['left', 'flip-y', 'right']);

  // CSS 행렬은 화면의 아래쪽이 +y이므로 ↗축 y=x가 [0,-1,-1,0]으로 렌더링된다.
  assert.equal(sameRotationMatrix(yEqualsX, [0, -1, -1, 0]), true);
  assert.equal(sameRotationMatrix(yEqualsX, rotationTransformDefinition('mirror-diagonal-up').matrix), true);
  assert.equal(rotationTransformDefinition('mirror-diagonal-up').alternateFormula, 'L45 → LR → R45');

  assert.equal(sameRotationMatrix(yEqualsNegativeX, [0, 1, 1, 0]), true);
  assert.equal(sameRotationMatrix(yEqualsNegativeX, rotationTransformDefinition('mirror-diagonal-down').matrix), true);
  assert.equal(rotationTransformDefinition('mirror-diagonal-down').alternateFormula, 'L45 → UD → R45');
});

test('같은 방향 45° 세 번은 해당 방향 135° 목표와 일치한다', () => {
  assert.equal(sameRotationMatrix(matrixForRotationSequence(['left', 'left', 'left']), rotationTransformDefinition('turn-left-135').matrix), true);
  assert.equal(sameRotationMatrix(matrixForRotationSequence(['right', 'right', 'right']), rotationTransformDefinition('turn-right-135').matrix), true);
});

test('생성한 모든 문제에는 1~3단계의 실제 최소 해답이 있다', () => {
  for (const mode of ['letters', 'tiles', 'mixed'] as const) {
    const puzzles = buildRotationPuzzles(30, 20260828, mode, ROTATION_LETTERS);
    assert.equal(puzzles.length, 30);
    for (const puzzle of puzzles) {
      assert.ok(puzzle.optimal.length >= 1 && puzzle.optimal.length <= 3);
      if (puzzle.kind === 'tiles') assert.equal(puzzle.pattern?.length, 16);
      assert.equal(rotationShapeMatches(puzzle, puzzle.optimal), true);
      assert.equal(shortestRotationSolution(puzzle, puzzle.target).length, puzzle.optimal.length);
      assert.deepEqual(puzzle.optimal, rotationTransformDefinition(puzzle.transformId).sequence);
    }
  }
});

test('알파벳 선택과 혼합 출제 규칙을 유지한다', () => {
  const selected = buildRotationPuzzles(18, 77, 'letters', ['Q']);
  assert.ok(selected.every((puzzle) => puzzle.kind === 'letter' && puzzle.letter === 'Q'));

  const mixed = buildRotationPuzzles(10, 88, 'mixed', ROTATION_LETTERS);
  assert.deepEqual(mixed.map((puzzle) => puzzle.kind), ['letter', 'tiles', 'letter', 'tiles', 'letter', 'tiles', 'letter', 'tiles', 'letter', 'tiles']);
});

test('선택한 변환만 출제하고 첫 순환에서 선택 유형을 한 번씩 모두 다룬다', () => {
  const selected = ['turn-left-45', 'turn-180', 'mirror-diagonal-up'] as const;
  const puzzles = buildRotationPuzzles(selected.length * 2, 20260830, 'letters', ROTATION_LETTERS, selected);
  assert.ok(puzzles.every((puzzle) => selected.includes(puzzle.transformId as typeof selected[number])));
  assert.deepEqual(new Set(puzzles.slice(0, selected.length).map((puzzle) => puzzle.transformId)), new Set(selected));
  assert.deepEqual(new Set(puzzles.slice(selected.length).map((puzzle) => puzzle.transformId)), new Set(selected));
});

test('혼합 모드는 선택한 모든 변환을 알파벳과 격자 양쪽에서 한 번씩 출제한다', () => {
  const selected = ['mirror-lr', 'mirror-ud', 'mirror-diagonal-up', 'turn-right-135'] as const;
  const puzzles = buildRotationPuzzles(selected.length * 2, 20260830, 'mixed', ROTATION_LETTERS, selected);
  assert.deepEqual(puzzles.map((puzzle) => puzzle.kind), ['letter', 'tiles', 'letter', 'tiles', 'letter', 'tiles', 'letter', 'tiles']);
  for (const transformId of selected) {
    const matching = puzzles.filter((puzzle) => puzzle.transformId === transformId);
    assert.deepEqual(new Set(matching.map((puzzle) => puzzle.kind)), new Set(['letter', 'tiles']), transformId);
  }
});

test('빈 변환 선택은 안전하게 전체 15유형으로 복구한다', () => {
  const puzzles = buildRotationPuzzles(15, 11, 'letters', ['R'], []);
  assert.equal(new Set(puzzles.map((puzzle) => puzzle.transformId)).size, 15);
});

test('알파벳과 격자 도형 모두 전체 15개 변환을 빠짐없이 출제한다', () => {
  for (const mode of ['letters', 'tiles'] as const) {
    const puzzles = buildRotationPuzzles(15, 315, mode);
    assert.equal(new Set(puzzles.map((puzzle) => puzzle.transformId)).size, 15, mode);
    assert.ok(puzzles.every((puzzle) => puzzle.kind === (mode === 'letters' ? 'letter' : 'tiles')));
  }
});

test('최종 모양이 같으면 최소 해답보다 긴 순서도 모양 일치로 판정한다', () => {
  const puzzle = buildRotationPuzzles(1, 13, 'letters', ['R'])[0];
  const longer = [...puzzle.optimal, 'left', 'right'] as const;
  assert.equal(rotationShapeMatches(puzzle, longer), true);
  assert.ok(longer.length > puzzle.optimal.length);
});

test('서로 취소되는 좌·우 회전은 항등 변환이다', () => {
  assert.equal(sameRotationMatrix(matrixForRotationSequence(['left', 'right']), [1, 0, 0, 1]), true);
});

test('과정 미리보기 프레임은 시작 상태와 각 조작의 누적 상태를 순서대로 담는다', () => {
  const sequence = ['right', 'flip-x', 'left'] as const;
  const frames = rotationSequenceFrames(sequence);

  assert.equal(frames.length, sequence.length + 1);
  assert.equal(sameRotationMatrix(frames[0], [1, 0, 0, 1]), true);
  sequence.forEach((_, index) => {
    assert.equal(sameRotationMatrix(frames[index + 1], matrixForRotationSequence(sequence.slice(0, index + 1))), true);
  });
});

test('빈 입력과 취소 조작의 과정 프레임이 항등 상태를 보존한다', () => {
  assert.deepEqual(rotationSequenceFrames([]), [[1, 0, 0, 1]]);
  for (const sequence of [
    ['left', 'right'],
    ['flip-x', 'flip-x'],
    ['flip-y', 'flip-y'],
  ] as const) {
    const frames = rotationSequenceFrames(sequence);
    assert.equal(sameRotationMatrix(frames.at(-1)!, [1, 0, 0, 1]), true);
  }
});

test('현재 상태에서 목표까지의 최소 보정 경로를 계산한다', () => {
  const puzzle = buildRotationPuzzles(1, 413, 'letters', ['R'])[0];
  const partial = puzzle.optimal.slice(0, Math.max(0, puzzle.optimal.length - 1));
  const correction = shortestRotationCorrection(puzzle, matrixForRotationSequence(partial), puzzle.target);
  assert.equal(rotationShapeMatches(puzzle, [...partial, ...correction]), true);
  assert.ok(correction.length <= puzzle.optimal.length);
});

test('이미 목표와 같은 대체 풀이에는 보정 조작이 필요 없다', () => {
  const puzzle = buildRotationPuzzles(1, 92, 'tiles')[0];
  const alternative = [...puzzle.optimal, 'left', 'right'] as const;
  const correction = shortestRotationCorrection(puzzle, matrixForRotationSequence(alternative), puzzle.target);
  assert.deepEqual(correction, []);
});

test('혼합 연습은 알파벳과 격자의 변환 순서가 따로이고 앞 문제의 답을 되풀이하지 않는다', () => {
  // 예전에는 짝수 번째 문제의 답이 바로 앞 문제와 100% 같았고, 10문제에 변환이 5개뿐이었다.
  for (let seed = 1; seed <= 80; seed += 1) {
    const ten = buildRotationPuzzles(10, seed * 7919, 'mixed');
    assert.equal(new Set(ten.map((puzzle) => puzzle.transformId)).size, 10, `seed ${seed}`);
    const thirty = buildRotationPuzzles(30, seed * 7919, 'mixed');
    thirty.forEach((puzzle, index) => { if (index) assert.notEqual(puzzle.transformId, thirty[index - 1].transformId, `seed ${seed}/${index}`); });
    for (const kind of ['letter', 'tiles']) assert.equal(new Set(thirty.filter((puzzle) => puzzle.kind === kind).map((puzzle) => puzzle.transformId)).size, 15, `seed ${seed}/${kind}`);
  }
});

test('변환과 격자 도형이 특정 시드 나머지에 묶이지 않고 고르게 나온다', () => {
  const orders = new Set<string>();
  const first = new Map<string, number>();
  const tiles = new Map<string, number>();
  for (let seed = 1; seed <= 1200; seed += 1) {
    const puzzles = buildRotationPuzzles(6, seed * 104729, 'tiles');
    orders.add(puzzles.map((puzzle) => puzzle.baseId).join(''));
    first.set(puzzles[0].transformId, (first.get(puzzles[0].transformId) ?? 0) + 1);
    for (const puzzle of puzzles) tiles.set(puzzle.baseId, (tiles.get(puzzle.baseId) ?? 0) + 1);
  }
  // 예전에는 격자 순서가 시드와 상관없이 8가지뿐이었다.
  assert.ok(orders.size > 1000, `격자 순서 ${orders.size}가지`);
  assert.equal(first.size, 15);
  for (const [id, count] of first) assert.ok(count > 40 && count < 130, `${id}: ${count}`);
  assert.equal(tiles.size, 8);
  for (const [id, count] of tiles) assert.ok(count > 700 && count < 1120, `${id}: ${count}`);
});

test('알파벳을 2개나 4개만 골라도 나오는 순서가 정해져 있지 않다', () => {
  for (const letters of [['F', 'R'], ['F', 'G', 'J', 'R']]) {
    const orders = new Set(Array.from({ length: 200 }, (_, seed) => buildRotationPuzzles(10, seed * 7919 + 1, 'letters', letters).map((puzzle) => puzzle.letter).join('')));
    assert.ok(orders.size > 100, `${letters.join('')}: ${orders.size}가지 순서`);
  }
});

test('실전형은 15개 변환을 다 쓰면 순서를 다시 섞는다', () => {
  let repeated = 0;
  for (let seed = 1; seed <= 12; seed += 1) {
    const ids = buildRotationPuzzles(120, seed * 7919, 'letters').map((puzzle) => puzzle.transformId);
    ids.forEach((id, index) => { if (index) assert.notEqual(id, ids[index - 1]); });
    for (let cycle = 0; cycle < 8; cycle += 1) assert.equal(new Set(ids.slice(cycle * 15, cycle * 15 + 15)).size, 15);
    if (ids.slice(0, 15).join() === ids.slice(15, 30).join()) repeated += 1;
  }
  assert.equal(repeated, 0);
});

test('오답 원인은 거울상 여부로 먼저 나누고, 거울상이 맞으면 반전 실수라고 하지 않는다', () => {
  const base = { kind: 'letter', letter: 'R' } as const;
  const target = (id: Parameters<typeof rotationTransformDefinition>[0]) => ({ ...base, target: rotationTransformDefinition(id).matrix });
  // 오른쪽 90°를 왼쪽으로 두 번: 보정 경로는 좌우+상하 반전이지만 실수는 회전 방향이다.
  assert.equal(classifyRotationError(target('turn-right-90'), ['left', 'left']), 'rotation-angle');
  assert.equal(classifyRotationError(target('mirror-lr'), ['flip-y']), 'rotation-angle');
  assert.equal(classifyRotationError(target('mirror-oblique-left-lr'), ['left']), 'rotation-reflection');
  assert.equal(classifyRotationError(target('turn-right-90'), ['flip-x']), 'rotation-mixed');
  assert.equal(classifyRotationError(target('mirror-oblique-left-ud'), ['flip-y', 'left']), 'rotation-order');

  const determinant = ([a, b, c, d]: readonly number[]) => a * d - b * c;
  for (const goal of rotationTransformDefinitions) {
    for (const state of rotationTransformStates) {
      if (sameRotationMatrix(state.matrix, goal.matrix)) continue;
      const code = classifyRotationError({ ...base, target: goal.matrix }, state.sequence);
      if (code === 'rotation-order') {
        assert.equal(sameRotationMatrix(matrixForRotationSequence([...state.sequence].reverse()), goal.matrix), true);
        continue;
      }
      const sameHand = determinant(state.matrix) * determinant(goal.matrix) > 0;
      assert.equal(code === 'rotation-angle', sameHand, `${state.sequence.join('>')} / ${goal.id}`);
    }
  }
});

test('구간이 끝날 때 풀던 문제는 앞서 제출한 문제가 있으면 오답으로 세지 않는다', () => {
  assert.equal(shouldScoreRotationPhaseEnd(8_000, 20), false);
  assert.equal(shouldScoreRotationPhaseEnd(179_000, 1), false);
  // 구간을 통째로 비운 경우에는 정확도가 부풀지 않도록 그대로 오답이다.
  assert.equal(shouldScoreRotationPhaseEnd(179_000, 0), true);
});
