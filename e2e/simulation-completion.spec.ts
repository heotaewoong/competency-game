import { expect, test, type Locator, type Page } from '@playwright/test';

type SimulationGame = {
  id: 'rps' | 'rotation' | 'path' | 'nback' | 'number' | 'count' | 'mouse';
  title: string;
  difficulty: '하' | '중' | '상';
};

const games = {
  rps: { id: 'rps', title: '가위바위보', difficulty: '하' },
  rotation: { id: 'rotation', title: '도형 회전하기', difficulty: '중' },
  path: { id: 'path', title: '길 만들기', difficulty: '상' },
  nback: { id: 'nback', title: '도형 순서 기억하기', difficulty: '상' },
  number: { id: 'number', title: '숫자 누르기', difficulty: '하' },
  count: { id: 'count', title: '개수 비교하기', difficulty: '하' },
  mouse: { id: 'mouse', title: '고양이 술래잡기', difficulty: '중' },
} as const satisfies Record<string, SimulationGame>;

type StartedSimulation = {
  workspace: Locator;
  pageErrors: string[];
  clockStart?: { wall: number; performance: number };
};

async function startSimulation(page: Page, game: SimulationGame, clockDay: number): Promise<StartedSimulation> {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    // 난수만 고정하고 정답은 실제 도형 이력으로 판단한다.
    Math.random = () => 0;
  });
  const clockOrigin = Date.UTC(2035, 0, clockDay);
  if (game.id === 'nback') await page.clock.install({ time: clockOrigin });
  await page.goto('/');
  await page.getByRole('button', {
    name: new RegExp(`${game.title}, 난이도 ${game.difficulty}, 설정 열기`),
  }).click();

  const stage = page.locator(`section[data-game="${game.id}"]`);
  await expect(stage).toBeVisible();

  // 번들은 자연스럽게 로드하고 세션 직전에 정지한다. N-back의 정확 경계는
  // 탐색 전 설치하고, 다른 완주는 기존 설치 순서를 유지한다.
  if (game.id !== 'nback') await page.clock.install({ time: clockOrigin });
  await page.clock.pauseAt(clockOrigin + 60_000);
  const clockStart = game.id === 'count' || game.id === 'nback'
    ? await page.evaluate(() => ({ wall: Date.now(), performance: performance.now() }))
    : undefined;
  await stage.getByRole('button', { name: /^실전형 연습 시작/ }).click();

  // N-back은 자체 라운드 카운트다운이 곧바로 시작되고, 나머지 게임은
  // 공통 준비 카운트다운을 먼저 거친다.
  if (game.id !== 'nback') {
    const preparation = page.locator('.game-preparation');
    for (const second of ['3', '2', '1']) {
      await expect(preparation.locator('> b')).toHaveText(second);
      // Count의 첫 350ms 준비를 소비하지 않도록 이 게임만 정확히 정렬한다.
      await page.clock.runFor(game.id === 'count' ? 1_000 : 1_050);
    }
  }

  const workspace = page.locator(`.game-workspace.game-${game.id}`);
  await expect(workspace).toBeVisible();
  await expect(workspace.locator('.mode-chip')).toHaveText('실전형 연습');
  return { workspace, pageErrors, clockStart };
}

async function runPastDeadline(page: Page, deadline: Locator, expectedDuration: number) {
  await expect(deadline).toHaveAttribute('data-deadline-active', 'true');
  const duration = Number(await deadline.getAttribute('aria-valuemax'));
  const remaining = Number(await deadline.getAttribute('aria-valuenow'));
  expect(duration).toBe(expectedDuration);
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThanOrEqual(duration);
  // 이미 흐른 시간은 다시 더하지 않는다. 제한을 막 넘긴 100ms까지만 진행해
  // timeout 처리와 다음 단계 예약을 모두 관찰할 수 있게 한다.
  await page.clock.runFor(remaining + 100);
}

async function expectSimulationResult(
  page: Page,
  game: SimulationGame,
  errorLabel: string,
  errors: number,
  pageErrors: string[],
) {
  const result = page.locator('.stage-result');
  await expect(result).toBeVisible();
  await expect(page.getByRole('heading', { name: `${game.title} 결과` })).toBeVisible();
  await expect(result.locator('> p')).toContainText('실전형 연습 완료');
  await expect(result.locator('.result-metrics article').filter({ hasText: errorLabel }).locator('b')).toHaveText(String(errors));
  expect(pageErrors).toEqual([]);
}

async function expectAllButtonsDisabled(buttons: Locator) {
  await expect.poll(() => buttons.evaluateAll((items) => items.every((item) => (item as HTMLButtonElement).disabled))).toBe(true);
}

test('가위바위보 실전형은 각 라운드의 실제 정답을 잠그고 30문항 채점까지 유지한다', async ({ page }) => {
  test.setTimeout(180_000);
  const game = games.rps;
  const { workspace, pageErrors } = await startSimulation(page, game, 1);

  for (let index = 0; index < 30; index += 1) {
    const phase = Math.floor(index / 10) + 1;
    const phasePosition = (index % 10) + 1;
    await expect(workspace.locator('.workspace-progress > span')).toContainText(`${phasePosition} / 10`);
    await expect(workspace.locator('.round-label span')).toHaveText(`라운드 ${phase} / 3`);
    await expect(workspace.locator('.rps-board')).toBeVisible();
    const actions = workspace.locator('.rps-actions button');
    await expect(actions).toHaveCount(3);
    const deadline = workspace.locator('.time-strip');
    const shouldAnswerCorrectly = phasePosition === 1;
    if (shouldAnswerCorrectly) {
      const shown = await workspace.locator('.rps-board img').getAttribute('alt');
      expect(shown).toMatch(/^(가위|바위|보)$/);
      const playerIsUnknown = await workspace.locator('.rps-board article').first().locator('.rps-question').count() === 1;
      const winningPlayerChoice: Record<string, string> = { 가위: '바위', 바위: '보', 보: '가위' };
      const losingOpponentChoice: Record<string, string> = { 가위: '보', 바위: '가위', 보: '바위' };
      const answerLabel = (playerIsUnknown ? winningPlayerChoice : losingOpponentChoice)[shown!];
      await actions.filter({ hasText: answerLabel }).click();
      await expectAllButtonsDisabled(actions);
      await expect(deadline).toHaveAttribute('data-deadline-active', 'false');
    } else {
      await runPastDeadline(page, deadline, 4_500);
    }
    if (index === 9 || index === 19) {
      await expect(deadline).toHaveAttribute('data-deadline-active', 'false');
      // 결과 표시 1000ms와 기존 입력 정착 320ms 뒤 전환 화면이 열린다.
      await page.clock.runFor(1400);
      const nextPhase = phase + 1;
      const transition = workspace.locator('.rps-round-transition');
      await expect(transition.locator('> span')).toHaveText(`ROUND ${nextPhase} / 3`);
      await expect(workspace.locator('.rps-board')).toHaveCount(0);
      await expect(workspace.locator('.time-strip')).toHaveCount(0);
      const countdown = transition.locator('.rps-transition-countdown');
      for (const second of ['3', '2', '1']) {
        await expect(countdown.locator('b')).toHaveText(second);
        await expect(countdown).toHaveAttribute('aria-label', `${second}초 뒤 ${nextPhase}라운드 시작`);
        await page.clock.runFor(1_050);
      }
      await expect(transition).toHaveCount(0);
      await expect(workspace.locator('.round-label span')).toHaveText(`라운드 ${nextPhase} / 3`);
      await expect(workspace.locator('.workspace-progress > span')).toContainText('1 / 10');
    } else if (index < 29) {
      await expect(deadline).toHaveAttribute('data-deadline-active', 'false');
      await page.clock.runFor(1400);
      if (shouldAnswerCorrectly) await expect(workspace.locator('.workspace-progress > span')).toContainText('2 / 10');
    } else {
      await page.clock.runFor(1100);
    }
  }

  await expectSimulationResult(page, game, '오류', 27, pageErrors);
  await expect(page.locator('.result-metrics article').filter({ hasText: '정확도' }).locator('b')).toHaveText('10%');
});

test('도형 회전하기 실전형은 알파벳과 격자 도형 두 3분 단계를 완주한다', async ({ page }) => {
  test.setTimeout(120_000);
  const game = games.rotation;
  const { workspace, pageErrors } = await startSimulation(page, game, 2);
  const banner = workspace.locator('.rotation-phase-banner');

  await expect(banner.locator('span')).toHaveText('실전형 단계 1 / 2');
  await expect(banner.locator('b')).toHaveText('알파벳');
  await expect(workspace.locator('.rotation-comparison')).toBeVisible();
  await runPastDeadline(page, workspace.locator('.time-strip'), 180_000);

  await expect(banner.locator('span')).toHaveText('실전형 단계 2 / 2');
  await expect(banner.locator('b')).toHaveText('4×4 격자 도형');
  await runPastDeadline(page, workspace.locator('.time-strip'), 180_000);

  await expectSimulationResult(page, game, '오류', 2, pageErrors);
  await expect(page.locator('.rotation-result-detail').getByText('풀이 수').locator('..').locator('dd')).toHaveText('2');
});

test('길 만들기 실전형은 5×5 네 문제와 문제별 제한시간을 끝까지 유지한다', async ({ page }) => {
  test.setTimeout(120_000);
  const game = games.path;
  const { workspace, pageErrors } = await startSimulation(page, game, 3);

  for (let index = 0; index < 4; index += 1) {
    await expect(workspace.locator('.workspace-progress > span')).toContainText(`${index + 1} / 4`);
    await expect(workspace.locator('.path-shell')).toBeVisible();
    await expect(workspace.locator('.path-grid .path-cell')).toHaveCount(25);
    await runPastDeadline(page, workspace.locator('.time-strip'), 60_000);
    await page.clock.runFor(650);
  }

  await expectSimulationResult(page, game, '최대득점 미달', 4, pageErrors);
  await expect(page.locator('.path-result-detail')).toContainText('경로 연결 완료0 / 4');
});

test('도형 순서 기억하기 실전형은 각 라운드의 실제 정답을 잠그고 47개 문항을 채점한다', async ({ page }) => {
  test.setTimeout(240_000);
  const game = games.nback;
  const consoleErrors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  const { workspace, pageErrors, clockStart } = await startSimulation(page, game, 4);
  expect(clockStart).toBeDefined();
  let elapsedMs = 0;
  const expectClock = async () => {
    expect(await page.evaluate(() => ({ wall: Date.now(), performance: performance.now() }))).toEqual({
      wall: clockStart!.wall + elapsedMs,
      performance: clockStart!.performance + elapsedMs,
    });
  };
  const advanceClock = async (milliseconds: number) => {
    await expectClock();
    await page.clock.runFor(milliseconds);
    elapsedMs += milliseconds;
    await expectClock();
  };
  const readResults = () => page.evaluate(() => {
    const generation = localStorage.getItem('nineflow-practice-results-generation-v1');
    const raw = generation ? localStorage.getItem(`nineflow-practice-results-v4:${generation}`) : null;
    return { generation, results: raw ? (JSON.parse(raw) as { results: Array<{
      id: string; gameId: string; accuracy: number; errors: number;
      detail: { trialCount: number; responseCount: number; correctCount: number };
      review: { summary: { attemptedCount: number; correctCount: number; errorCounts: Record<string, number> } };
    }> }).results : [] };
  });
  const generation = (await readResults()).generation;
  expect(generation).toBeTruthy();
  expect((await readResults()).results).toEqual([]);
  await expectClock();
  const nbackStage = workspace.locator('.nback-stage');

  const runNBackCountdown = async (round: number) => {
    const countdown = nbackStage.locator('.nback-countdown');
    for (const second of ['3', '2', '1']) {
      await expect(countdown.locator('> b')).toHaveText(second);
      await expect(countdown.locator('> span')).toContainText(`ROUND ${round}`);
      await expect(workspace.locator('.answer-signal')).toHaveCount(0);
      await expect(workspace.locator('.workspace-foot > b')).toHaveText('');
      await expect(workspace.locator(':scope > .sr-only[aria-live="polite"]')).not.toContainText('이전 문항');
      await expectClock();
      await advanceClock(1_000);
    }
  };

  await runNBackCountdown(1);
  let glyphHistory: string[] = [];
  for (let index = 0; index < 52; index += 1) {
    const secondRound = index >= 25;
    const round = secondRound ? 2 : 1;
    const position = secondRound ? index - 25 : index;
    const warmupCount = secondRound ? 3 : 2;
    const actionCount = position < warmupCount ? 0 : secondRound ? 3 : 2;
    if (position === 0) glyphHistory = [];
    await expect(nbackStage.locator('.nback-status > div > span')).toContainText(`ROUND ${round}`);
    const actions = nbackStage.locator('.nback-actions button');
    await expect(actions).toHaveCount(actionCount);
    await expect(nbackStage.locator('.nback-stimulus')).toBeVisible();
    const glyph = await nbackStage.locator('.nback-stimulus').getByRole('img').getAttribute('aria-label');
    expect(glyph).toBeTruthy();
    glyphHistory.push(glyph!);
    if (secondRound && position <= warmupCount) {
      await expect(workspace.locator('.answer-signal')).toHaveCount(0);
      await expect(workspace.locator('.workspace-foot > b')).toHaveText('');
      await expect(workspace.locator(':scope > .sr-only[aria-live="polite"]')).not.toContainText('이전 문항');
      await expectClock();
    }
    const shouldAnswerCorrectly = position === warmupCount;
    const progress = workspace.locator('.workspace-progress i');
    const currentProgress = Number(await progress.getAttribute('aria-valuenow'));
    if (shouldAnswerCorrectly) {
      const current = glyphHistory.at(-1);
      const decision = current === glyphHistory.at(-3)
        ? '2번째 전과 같음'
        : secondRound && current === glyphHistory.at(-4)
          ? '3번째 전과 같음'
          : secondRound ? '둘 다 다름' : '2번째 전과 다름';
      const answer = actions.filter({ hasText: decision });
      // 원래는 새 도형 0ms에 답했다. 새 도형 뒤 150ms 안의 입력은 앞 문항에 늦게 누른 것으로 보고 받지 않는다.
      await advanceClock(200);
      await answer.click();
      await expect(answer).toHaveAttribute('aria-pressed', 'true');
      await expectAllButtonsDisabled(actions);
      const signal = workspace.locator('.answer-signal');
      await expect(signal).toBeVisible();
      await expect(signal).toHaveText('정답');
      await expect(signal).toHaveAttribute('aria-label', '응답 결과: 정답');
      await expect(signal).toHaveAttribute('data-feedback-tone', 'success');
      const liveResult = workspace.locator(':scope > .sr-only[aria-live="polite"]');
      await expect(liveResult).toContainText('정답');
      await expect(liveResult).toContainText(`현재 도형 ${glyph}`);
      await expect(liveResult).toContainText('응답 저장됨');
      await expect(liveResult).toContainText('고정 간격이 끝나면 다음 도형으로 이동합니다.');
      await expect(liveResult).not.toContainText('정답은');
      await expect(workspace.locator('.workspace-foot > b')).not.toContainText('정답은');
      await expectClock();
    }
    const deadline = nbackStage.locator('.nback-time');
    await expect(deadline).toHaveAttribute('data-deadline-active', 'true');
    expect(Number(await deadline.getAttribute('aria-valuemax'))).toBe(3_000);
    const remaining = Number(await deadline.getAttribute('aria-valuenow'));
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(3_000);
    if (index === 51) {
      expect(elapsedMs).toBe(159_000);
      await advanceClock(2_999);
      const before = await page.evaluate(() => {
        const stage = document.querySelector('.game-workspace.game-nback');
        const generation = localStorage.getItem('nineflow-practice-results-generation-v1');
        const raw = generation ? localStorage.getItem(`nineflow-practice-results-v4:${generation}`) : null;
        return {
          wall: Date.now(), ticks: performance.now(), generation,
          savedCount: raw ? (JSON.parse(raw) as { results: unknown[] }).results.length : 0,
          progress: stage?.querySelector('.workspace-progress i')?.getAttribute('aria-valuenow'),
          glyph: stage?.querySelector('.nback-stimulus [role="img"]')?.getAttribute('aria-label'),
          enabled: Array.from(stage?.querySelectorAll<HTMLButtonElement>('.nback-actions button') ?? []).filter(button => !button.disabled).length,
          selected: stage?.querySelectorAll('.nback-actions button[aria-pressed="true"]').length,
          signals: Array.from(stage?.querySelectorAll('.answer-signal') ?? []).map(signal => ({
            label: signal.textContent, ariaLabel: signal.getAttribute('aria-label'), tone: signal.getAttribute('data-feedback-tone'),
          })),
          resultCount: document.querySelectorAll('.stage-result').length,
        };
      });
      await test.info().attach('nback-final-before-deadline', { body: JSON.stringify(before), contentType: 'application/json' });
      expect(before).toMatchObject({
        wall: clockStart!.wall + 161_999, ticks: clockStart!.performance + 161_999,
        generation, savedCount: 0, progress: '47', glyph, enabled: 3, selected: 0, resultCount: 0,
        signals: [{ label: '이전 문항: 시간 초과', ariaLabel: '이전 문항 결과: 시간 초과', tone: 'error' }],
      });
      await expectClock();
      // 마지막 채점 전에 현재 세대 v4 쓰기 시도만 관찰하고 원래 호출을 보존한다.
      await page.evaluate(() => {
        const generation = localStorage.getItem('nineflow-practice-results-generation-v1');
        if (!generation) throw new Error('N-back 완료 전 저장 세대가 준비되지 않았습니다.');
        const activeKey = `nineflow-practice-results-v4:${generation}`;
        const observation = { writes: [] as string[], failed: false };
        (window as Window & { nbackCompletionWrites?: typeof observation }).nbackCompletionWrites = observation;
        const originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function setItem(key, value) {
          try {
            if (this === window.localStorage && key === activeKey) observation.writes.push(value);
          } catch {
            observation.failed = true;
          }
          return originalSetItem.call(this, key, value);
        };
      });
      await expectClock();
      await advanceClock(1);
      const after = { ...(await page.evaluate(() => ({ wall: Date.now(), ticks: performance.now(), resultCount: document.querySelectorAll('.stage-result').length }))), ...(await readResults()) };
      await test.info().attach('nback-final-at-deadline', { body: JSON.stringify(after), contentType: 'application/json' });
      console.log('NBACK_FINAL_BOUNDARY', JSON.stringify({ before, after }));
      expect(elapsedMs).toBe(162_000);
      expect(after).toMatchObject({ wall: clockStart!.wall + 162_000, ticks: clockStart!.performance + 162_000, resultCount: 1, generation, results: [] });
      await expectClock();
    } else {
      await advanceClock(shouldAnswerCorrectly ? 2_800 : 3_000);
    }
    if (shouldAnswerCorrectly) await expect(progress).toHaveAttribute('aria-valuenow', String(currentProgress + 1));

    if (index === 24) await runNBackCountdown(2);
  }

  await expectSimulationResult(page, game, '오류', 45, pageErrors);
  await expect(page.locator('.result-metrics article').filter({ hasText: '정확도' }).locator('b')).toHaveText('4%');
  await expect(page.locator('.nback-result-detail')).toContainText('시간 초과45');
  await expect(page.locator('.nback-result-detail')).toContainText('2-back 정확도4%');
  await expect(page.locator('.nback-result-detail')).toContainText('2·3-back 정확도4%');
  await expect(workspace).toHaveCount(0);
  await expectClock();
  await advanceClock(500);
  const stored = await readResults();
  expect(stored.generation).toBe(generation);
  expect(stored.results).toHaveLength(1);
  const saved = stored.results[0];
  expect(saved.id).toBeTruthy();
  expect(saved).toMatchObject({ gameId: 'nback', accuracy: 4, errors: 45, detail: { trialCount: 47, responseCount: 2, correctCount: 2 } });
  expect(saved.review.summary).toMatchObject({ attemptedCount: 47, correctCount: 2, errorCounts: { timeout: 45 } });
  const readWrites = () => page.evaluate(() => (window as Window & {
    nbackCompletionWrites?: { writes: string[]; failed: boolean };
  }).nbackCompletionWrites ?? { writes: [], failed: true });
  const writes = await readWrites();
  expect(writes.failed).toBe(false);
  expect(writes.writes).toHaveLength(1);
  expect((JSON.parse(writes.writes[0]) as { results: Array<{ id: string }> }).results.map(item => item.id)).toEqual([saved.id]);
  await expectClock();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expectClock();
  await advanceClock(1_500);
  await expect(page.locator('.stage-result')).toBeVisible();
  expect((await readResults()).results.map(item => item.id)).toEqual([saved.id]);
  expect(await readWrites()).toEqual(writes);
  console.log('NBACK_FINAL_STORAGE', JSON.stringify({ elapsedMs, generation, id: saved.id, writes: writes.writes.length, summary: saved.review.summary, detail: saved.detail }));
  await expectClock();
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('숫자 누르기 실전형은 1·2라운드 각 6문항과 전환 타이머를 지킨다', async ({ page }) => {
  test.setTimeout(180_000);
  const game = games.number;
  const { workspace, pageErrors } = await startSimulation(page, game, 5);

  for (let index = 0; index < 12; index += 1) {
    const round = index < 6 ? 1 : 2;
    const question = index < 6 ? index + 1 : index - 5;
    const banner = workspace.locator('.number-round-banner');
    await expect(banner.locator('span')).toHaveText(`ROUND ${round} / 2`);
    await expect(banner.locator('em')).toHaveText(`${question} / 6 문제`);
    await expect(workspace.locator('.number-board-pro button')).toHaveCount(9);
    await runPastDeadline(page, workspace.locator('.time-strip'), 20_000);

    if (index === 5) {
      await page.clock.runFor(400);
      const transition = workspace.locator('.number-round-transition');
      await expect(transition.locator('> span')).toHaveText('ROUND 2 / 2');
      await expect(workspace.locator('.time-strip')).toHaveCount(0);
      const countdown = transition.locator('.number-transition-countdown');
      for (const second of ['3', '2', '1']) {
        await expect(countdown.locator('b')).toHaveText(second);
        await page.clock.runFor(1_050);
      }
    } else if (index < 11) {
      await page.clock.runFor(400);
    } else {
      await page.clock.runFor(400);
    }
  }

  await expectSimulationResult(page, game, '오류', 12, pageErrors);
});

test('개수 비교하기 실전형은 준비·1초 제시·3초 응답 46문항을 완주한다', async ({ page }) => {
  // 46개 문항마다 세 UI 단계와 가상 시계 상태를 검증하므로 느린 CI에서도
  // 제품 제한시간보다 테스트 러너 상한이 먼저 끝나지 않게 여유를 둔다.
  test.setTimeout(420_000);
  const game = games.count;
  const consoleErrors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  const { workspace, pageErrors, clockStart } = await startSimulation(page, game, 6);
  expect(clockStart).toBeDefined();
  let elapsedMs = 3_000;
  const expectClock = async () => {
    expect(await page.evaluate(() => ({ wall: Date.now(), performance: performance.now() }))).toEqual({
      wall: clockStart!.wall + elapsedMs,
      performance: clockStart!.performance + elapsedMs,
    });
  };
  const advanceClock = async (milliseconds: number) => {
    await expectClock();
    await page.clock.runFor(milliseconds);
    elapsedMs += milliseconds;
    await expectClock();
  };
  const expectDeadline = async (deadline: Locator, expectedDuration: number) => {
    await expect(deadline).toHaveAttribute('data-deadline-active', 'true');
    const duration = Number(await deadline.getAttribute('aria-valuemax'));
    const remaining = Number(await deadline.getAttribute('aria-valuenow'));
    expect(duration).toBe(expectedDuration);
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(duration);
  };
  const signal = workspace.locator('.answer-signal');
  const liveResult = workspace.locator(':scope > .sr-only[aria-live="polite"]');
  await expectClock();

  for (let index = 0; index < 46; index += 1) {
    await expect(workspace.locator('.workspace-progress > span')).toContainText(`${index + 1} / 46`);
    await expect(workspace.locator('.count-fixation')).toBeVisible();
    await expect(signal).toHaveCount(0);
    await advanceClock(350);

    const stimulus = workspace.locator('.count-wrap.phase-show');
    await expect(stimulus).toBeVisible();
    await expect(workspace.locator('.stage-sequence')).toHaveAttribute('aria-label', /현재 1초 동안/);
    await expectDeadline(stimulus.locator('.time-strip'), 1_000);
    await advanceClock(1_000);

    const answer = workspace.locator('.count-wrap.phase-answer');
    await expect(answer).toBeVisible();
    await expect(answer.locator('.count-board button')).toHaveCount(2);
    await expectDeadline(answer.locator('.time-strip'), 3_000);
    await advanceClock(3_000);
    await expect(signal).toBeVisible();
    await expect(signal).toHaveText('시간 초과');
    await expect(signal).toHaveAttribute('data-feedback-tone', 'error');
    await expect(answer.locator('.time-strip')).toHaveAttribute('data-deadline-active', 'false');
    await expectAllButtonsDisabled(answer.locator('.count-board button'));
    await expect(liveResult).toContainText('시간 초과');
    await expect(liveResult).not.toContainText('정답은');
    await expect(workspace.locator('.workspace-foot > b')).toBeEmpty();
    if (index === 45) {
      await advanceClock(149);
      await expect(workspace.locator('.workspace-progress > span')).toContainText('46 / 46');
      await expect(signal).toHaveText('시간 초과');
      await expectAllButtonsDisabled(answer.locator('.count-board button'));
      await expect(page.locator('.stage-result')).toHaveCount(0);
      // 완료 예약 전에 실제 v4 쓰기 시도만 관찰한다. 원래 저장 호출은 보존한다.
      await page.evaluate(() => {
        const generation = window.localStorage.getItem('nineflow-practice-results-generation-v1');
        if (!generation) throw new Error('Count 완료 전 저장 세대가 준비되지 않았습니다.');
        const activeKey = `nineflow-practice-results-v4:${generation}`;
        const observation = { writes: [] as string[], failed: false };
        (window as Window & { countCompletionWrites?: typeof observation }).countCompletionWrites = observation;
        const originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function setItem(key, value) {
          try {
            if (this === window.localStorage && key === activeKey) observation.writes.push(value);
          } catch {
            observation.failed = true;
          }
          return originalSetItem.call(this, key, value);
        };
      });
      await expectClock();
      await advanceClock(1);
    } else {
      await advanceClock(150);
    }
  }

  await expectSimulationResult(page, game, '오류', 46, pageErrors);
  const timeMetric = page.locator('.stage-result .result-metrics article').filter({ hasText: '중앙 반응' });
  await expect(timeMetric.locator('b')).toHaveText('—');
  await expect(timeMetric).not.toHaveAttribute('aria-describedby');
  await expect(page.locator('#result-time-note')).toHaveCount(0);
  await expect(workspace).toHaveCount(0);
  await expectClock();
  const readResults = () => page.evaluate(() => {
    const generation = localStorage.getItem('nineflow-practice-results-generation-v1');
    const raw = generation ? localStorage.getItem(`nineflow-practice-results-v4:${generation}`) : null;
    return raw ? (JSON.parse(raw) as { results: Array<{
      id: string; gameId: string; errors: number;
      detail: { trialCount: number; responseCount: number };
      review: { summary: { attemptedCount: number; correctCount: number; errorCounts: Record<string, number> } };
    }> }).results : [];
  });
  // 저장의 두 RAF/500ms fallback은 마지막 표시 완료와 별도로 진행한다.
  await advanceClock(500);
  await expect.poll(async () => (await readResults()).length).toBe(1);
  const saved = (await readResults())[0];
  expect(saved.id).toBeTruthy();
  expect(saved.gameId).toBe('count');
  expect(saved.errors).toBe(46);
  expect(saved.detail).toMatchObject({ trialCount: 46, responseCount: 0 });
  expect(saved.review.summary).toMatchObject({ attemptedCount: 46, correctCount: 0, errorCounts: { timeout: 46 } });
  const readWrites = () => page.evaluate(() => (window as Window & {
    countCompletionWrites?: { writes: string[]; failed: boolean };
  }).countCompletionWrites ?? { writes: [], failed: true });
  const writes = await readWrites();
  expect(writes.failed).toBe(false);
  expect(writes.writes).toHaveLength(1);
  expect((JSON.parse(writes.writes[0]) as { results: Array<{ id: string }> }).results.map(item => item.id)).toEqual([saved.id]);
  await expectClock();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expectClock();
  await advanceClock(1_500);
  await expect(page.locator('.stage-result')).toBeVisible();
  expect((await readResults()).map(item => item.id)).toEqual([saved.id]);
  expect(await readWrites()).toEqual(writes);
  await expectClock();
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  await expect(page.locator('.stage-result').getByRole('button', { name: '실전형 설정 확인', exact: true })).toHaveCount(0);
});

test('고양이 술래잡기 실전형은 위치 제시 네 단계와 색상 판단 20라운드를 완주한다', async ({ page }) => {
  test.setTimeout(300_000);
  const game = games.mouse;
  const { workspace, pageErrors } = await startSimulation(page, game, 7);
  const presentationStages = [
    { message: '생쥐 위치를 기억하세요.', duration: 1_000 },
    { message: '빈 격자에서도 위치를 유지하세요.', duration: 450 },
    { message: '고양이 위치를 확인하세요.', duration: 1_200 },
    { message: '빨강과 파랑 고양이 위치를 대조하세요.', duration: 850 },
  ] as const;

  for (let round = 0; round < 20; round += 1) {
    await expect(workspace.locator('.workspace-progress > span')).toContainText(`${round + 1} / 20`);
    for (const expectedStage of presentationStages) {
      const presentation = workspace.locator('.mouse-layout');
      await expect(presentation).toBeVisible();
      const deadline = presentation.locator('.time-strip');
      await expect(deadline).toHaveAttribute('aria-label', `${expectedStage.message} 제시시간`);
      await runPastDeadline(page, deadline, expectedStage.duration);
    }

    const red = workspace.locator('.cat-decision.red');
    await expect(red).toBeVisible();
    await expect(red.locator('.decision-groups button')).toHaveCount(8);
    await runPastDeadline(page, red.locator('.decision-time'), 4_000);
    await page.clock.runFor(350);

    const blue = workspace.locator('.cat-decision.blue');
    await expect(blue).toBeVisible();
    await expect(blue.locator('.decision-groups button')).toHaveCount(8);
    await runPastDeadline(page, blue.locator('.decision-time'), 4_000);
    // 원래 250ms였다. 파랑 정오 신호도 빨강처럼 420ms 보인다.
    await page.clock.runFor(350);
  }

  await expectSimulationResult(page, game, '오류', 40, pageErrors);
  await expect(page.locator('.mouse-result-detail')).toContainText('확신 응답0 / 40');
});
