import { expect, test, type Locator, type Page } from '@playwright/test';

// 화면 검토에서 나온 "안 보이는 화면" 문제의 회귀 검사. 실제 브라우저 배치로만 확인할 수 있는 것만 둔다.
const games = [
  { id: 'rotation', title: '도형 회전하기', difficulty: '중', landmark: '.rotation-comparison' },
  { id: 'rps', title: '가위바위보', difficulty: '하', landmark: '.rps-board' },
  { id: 'appointment', title: '약속 정하기', difficulty: '상', landmark: '.appointment-shell' },
  { id: 'path', title: '길 만들기', difficulty: '상', landmark: '.path-shell' },
  { id: 'potion', title: '마법약 만들기', difficulty: '중', landmark: '.potion-layout' },
  { id: 'nback', title: '도형 순서 기억하기', difficulty: '상', landmark: '.nback-stage' },
  { id: 'number', title: '숫자 누르기', difficulty: '하', landmark: '.number-board-pro' },
  { id: 'count', title: '개수 비교하기', difficulty: '하', landmark: '.count-stage-shell' },
  { id: 'mouse', title: '고양이 술래잡기', difficulty: '중', landmark: '.mouse-board-pro' },
] as const;
type GameId = typeof games[number]['id'];

async function seed(page: Page, accessibility = { contrast: 'standard', textScale: 'standard', motion: 'reduce' }) {
  await page.addInitScript((profile) => {
    localStorage.setItem('nineflow-accessibility-v1', JSON.stringify(profile));
    localStorage.setItem('nineflow-practice-config-v1', JSON.stringify({
      rotation: { quantity: 2, paceMs: 90_000 }, rps: { quantity: 9, paceMs: 8_000 }, path: { quantity: 3, paceMs: 120_000 },
      potion: { quantity: 28, paceMs: 12_000 }, number: { quantity: 5, paceMs: 60_000 }, mouse: { quantity: 3, paceMs: 3_000 },
    }));
    localStorage.setItem('nineflow-rotation-preferences-v1', JSON.stringify({
      contentMode: 'letters', selectedLetters: ['F'], selectedTransforms: ['turn-left-45'], showPreview: false,
    }));
  }, accessibility);
}

async function openIntro(page: Page, id: GameId) {
  const game = games.find((item) => item.id === id)!;
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`${game.title}, 난이도 ${game.difficulty}, 설정 열기`) }).click();
  const stage = page.locator(`section[data-game="${id}"]`);
  await expect(stage.locator('.stage-intro')).toBeVisible();
  return stage;
}

async function startPractice(page: Page, id: GameId) {
  const stage = await openIntro(page, id);
  await stage.getByRole('button', { name: /^설명·연습 시작/ }).click();
  const workspace = stage.locator(`.game-workspace.game-${id}`);
  await expect(workspace.locator(games.find((item) => item.id === id)!.landmark)).toBeVisible({ timeout: 10_000 });
  return workspace;
}

/** 요소 전체가 스크롤 본문의 보이는 영역 안에 있는지 한 번에 잰다. */
const insideBody = (target: Locator) => target.evaluate((element) => {
  const body = element.closest('.workspace-body')!.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  return { above: Math.round(body.top - box.top), below: Math.round(box.bottom - body.bottom), left: Math.round(body.left - box.left), right: Math.round(box.right - body.right), width: Math.round(box.width) };
});

for (const viewport of [{ width: 1366, height: 768 }, { width: 1366, height: 650 }, { width: 1440, height: 900 }, { width: 768, height: 1024 }, { width: 500, height: 800 }, { width: 390, height: 844 }, { width: 360, height: 640 }]) {
  test(`고양이 술래잡기 ${viewport.width}×${viewport.height}: 6×6 판이 스크롤 없이 전부 보인다`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seed(page);
    const workspace = await startPractice(page, 'mouse');
    const board = await insideBody(workspace.locator('.mouse-board-pro'));
    for (const side of ['above', 'below', 'left', 'right'] as const) expect(board[side], side).toBeLessThanOrEqual(1);
    expect(board.width).toBeGreaterThanOrEqual(220);
  });
}

for (const viewport of [{ width: 1366, height: 768 }, { width: 640, height: 900 }, { width: 500, height: 800 }, { width: 844, height: 390 }]) {
  test(`${viewport.width}×${viewport.height}: 9개 게임 머리글 버튼 글자가 한 줄이고 머리글이 높아지지 않는다`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await seed(page);
    for (const game of games) {
      const workspace = await startPractice(page, game.id);
      const buttons = await workspace.locator('.workspace-actions > button').evaluateAll((items) => items.map((item) => {
        const range = document.createRange();
        range.selectNodeContents(item);
        const lines = new Set([...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0).map((rect) => Math.round(rect.top))).size;
        const box = item.getBoundingClientRect();
        return { label: item.getAttribute('aria-label'), lines, width: box.width, height: box.height, overflow: item.scrollWidth - item.clientWidth };
      }));
      expect(buttons).toHaveLength(3);
      for (const button of buttons) {
        expect(button.lines, `${game.title} ${button.label}`).toBeLessThanOrEqual(1);
        expect(button.height, `${game.title} ${button.label}`).toBeLessThanOrEqual(48);
        expect(button.width, `${game.title} ${button.label}`).toBeGreaterThanOrEqual(43);
        expect(button.overflow, `${game.title} ${button.label}`).toBeLessThanOrEqual(1);
      }
      expect((await workspace.locator('.workspace-head').boundingBox())!.height, game.title).toBeLessThanOrEqual(112);
    }
  });
}

test('1366×768 시간 제한 없는 고양이 연습: 판과 다음 단계 버튼이 함께 보인다', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await seed(page);
  await page.addInitScript(() => localStorage.setItem('nineflow-practice-pacing-v1', JSON.stringify({ mouse: true })));
  const workspace = await startPractice(page, 'mouse');
  await expect(workspace.locator('.guided-pacing-note')).toBeVisible();
  const board = await insideBody(workspace.locator('.mouse-board-pro'));
  for (const side of ['above', 'below', 'left', 'right'] as const) expect(board[side], side).toBeLessThanOrEqual(1);
  expect(board.width).toBeGreaterThanOrEqual(420);
  await expect(workspace.locator('.accessible-next-action')).toBeInViewport({ ratio: 1 });
  expect((await insideBody(workspace.locator('.accessible-next-action'))).below).toBeLessThanOrEqual(1);
});

for (const viewport of [{ width: 1366, height: 768 }, { width: 1366, height: 650 }, { width: 500, height: 700 }, { width: 390, height: 844 }]) {
  test(`약속 정하기 위치 ${viewport.width}×${viewport.height}: 외울 때와 고를 때 지도 넷째 줄과 버튼이 다 보인다`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seed(page);
    await page.addInitScript(() => {
      localStorage.setItem('nineflow-practice-pacing-v1', JSON.stringify({ appointment: true }));
      localStorage.setItem('nineflow-appointment-preferences-v1', JSON.stringify({ selectedRounds: ['location'] }));
    });
    const workspace = await startPractice(page, 'appointment');
    await workspace.getByRole('button', { name: '이 라운드 시작' }).click();
    const next = workspace.locator('.appointment-stimulus .single-action');
    const fits = async (target: Locator, label: string) => {
      const box = await insideBody(target);
      for (const side of ['above', 'below', 'left', 'right'] as const) expect(box[side], `${label} ${side}`).toBeLessThanOrEqual(1);
    };
    await fits(workspace.locator('.location-memory'), '외우기 지도');
    await fits(next, '다음 친구 버튼');
    for (let person = 0; person < 3; person += 1) {
      await expect(next).toHaveAttribute('aria-disabled', 'false');
      await next.click();
    }
    const grid = workspace.locator('.location-choice-grid');
    await expect(grid.locator('button')).toHaveCount(16);
    await fits(grid, '고르기 지도');
    for (const cell of await grid.locator('button').evaluateAll((items) => items.map((item) => { const box = item.getBoundingClientRect(); return { width: box.width, height: box.height }; }))) {
      expect(cell.width).toBeGreaterThanOrEqual(44);
      expect(Math.abs(cell.width - cell.height)).toBeLessThanOrEqual(1);
    }
  });
}

for (const viewport of [{ width: 500, height: 700 }, { width: 500, height: 800 }, { width: 390, height: 844 }, { width: 360, height: 640 }, { width: 1366, height: 650 }]) {
  test(`도형 회전하기 ${viewport.width}×${viewport.height}: 제출하면 결과와 다음 문제 버튼이 바로 보인다`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seed(page);
    const workspace = await startPractice(page, 'rotation');
    await workspace.getByRole('button', { name: '1번 왼쪽 45° 회전' }).click();
    await workspace.getByRole('button', { name: /답안 제출/ }).click();
    const next = workspace.getByRole('button', { name: /다음 문제/ });
    await expect(next).toBeFocused();
    await expect(next).toBeInViewport({ ratio: 1 });
    await expect(workspace.locator('.rotation-review > header')).toBeInViewport({ ratio: 1 });
    if (viewport.height >= 700) {
      // 결과 상자가 시작·목표 그림을 덮으면 무엇이 틀렸는지 비교할 수 없다.
      const covered = await workspace.evaluate((element) => {
        const shapes = [...element.querySelectorAll('.rotation-comparison .rotation-shape-wrap')].map((item) => item.getBoundingClientRect());
        return Math.max(...shapes.map((box) => box.bottom)) - element.querySelector('.rotation-review')!.getBoundingClientRect().top;
      });
      expect(covered).toBeLessThanOrEqual(1);
    }
    await next.click();
    await expect(workspace.locator('.rotation-review')).toHaveCount(0);
  });
}

for (const viewport of [{ width: 500, height: 850 }, { width: 390, height: 844 }, { width: 360, height: 640 }]) {
  test(`길 만들기 ${viewport.width}×${viewport.height}: 시작 위치에서 목표 울타리 수가 가려지지 않는다`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seed(page);
    const workspace = await startPractice(page, 'path');
    const note = workspace.locator('.time-note');
    await expect(note).toHaveText(/^목표 울타리 \d+개$/);
    await expect(note).toBeInViewport({ ratio: 1 });
    expect(await note.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
    if (viewport.height >= 740) {
      const board = await insideBody(workspace.locator('.path-shell'));
      expect(board.below).toBeLessThanOrEqual(1);
      expect((await insideBody(workspace.locator('.path-control-panel'))).above).toBeLessThanOrEqual(1);
    }
    await expect(workspace.locator('.workspace-foot')).toContainText('없음 → / → \\ 순서');
    await expect(workspace.locator('.workspace-foot')).not.toContainText('\\\\');
    await expect(workspace.locator('.path-type-chip')).not.toContainText(/[TB] \d/);
  });
}

test('500px에서 가위바위보 관계 안내와 준비 점검 이름표가 제대로 보인다', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 800 });
  await seed(page);
  const stage = await openIntro(page, 'rps');
  expect(await stage.locator('.stage-tool-ready').evaluate((element) => getComputedStyle(element, '::before').content)).toMatch(/none|normal/);
  await stage.getByRole('button', { name: /^설명·연습 시작/ }).click();
  await expect(stage.locator('.rps-board').getByText('내가 이기는 관계', { exact: true })).toBeInViewport({ ratio: 1, timeout: 10_000 });
});

test('500px에서 마법약 결과 후보의 병과 이름이 카드 가운데에 모인다', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 850 });
  await seed(page);
  const workspace = await startPractice(page, 'potion');
  for (const card of await workspace.locator('.potion-result-preview article').all()) {
    const offset = await card.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const flask = element.firstElementChild!.getBoundingClientRect();
      const label = element.querySelector('b')!.getBoundingClientRect();
      return Math.abs((Math.min(flask.left, label.left) + Math.max(flask.right, label.right)) / 2 - (box.left + box.right) / 2);
    });
    expect(offset).toBeLessThanOrEqual(3);
  }
});

/** 보이는 글자의 크기와, 단색 배경 위 글자의 대비를 잰다. */
const measureText = (root: Locator) => root.evaluate((element) => {
  const parse = (value: string) => { const [r, g, b, a = 1] = value.match(/[\d.]+/g)!.map(Number); return [r, g, b, a]; };
  const over = (top: number[], bottom: number[]) => [0, 1, 2].map((index) => top[index] * top[3] + bottom[index] * (1 - top[3])).concat(1);
  const luminance = (color: number[]) => { const [r, g, b] = color.map((channel) => channel / 255).map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  return [...element.querySelectorAll<HTMLElement>('*')].filter((node) => node.offsetParent && !node.closest('[aria-hidden="true"], svg') && [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent?.trim())).map((node) => {
    const style = getComputedStyle(node);
    let opacity = 1;
    const layers: number[][] = [];
    let flat = true;
    for (let parent: HTMLElement | null = node; parent; parent = parent.parentElement) {
      const css = getComputedStyle(parent);
      opacity *= Number(css.opacity);
      if (css.backgroundImage !== 'none') { flat = false; break; }
      const layer = parse(css.backgroundColor);
      if (layer[3]) layers.push(layer);
      if (layer[3] === 1) break;
    }
    const background = layers.reverse().reduce((below, layer) => over(layer, below), [255, 255, 255, 1]);
    const color = parse(style.color);
    const text = over([color[0], color[1], color[2], color[3] * opacity], background);
    const [light, dark] = [luminance(text), luminance(background)].sort((left, right) => right - left);
    return { text: node.textContent!.trim().slice(0, 24), className: node.className, size: Number.parseFloat(style.fontSize), contrast: flat ? (light + 0.05) / (dark + 0.05) : null };
  });
});

for (const contrast of ['standard', 'high'] as const) {
  test(`${contrast} 명암에서 9개 게임의 시작 버튼 글자는 모두 4.5:1 이상이다`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await seed(page, { contrast, textScale: 'standard', motion: 'reduce' });
    for (const game of games) {
      const stage = await openIntro(page, game.id);
      const texts = await measureText(stage.locator('.intro-start-options'));
      expect(texts).toHaveLength(4);
      for (const item of texts) expect(item.contrast, `${game.title} ${item.text}`).toBeGreaterThanOrEqual(4.5);
    }
  });
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`큰 글자는 ${viewport.width}px 화면의 9개 게임 어느 글자도 기본보다 줄이지 않는다`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(viewport);
    await seed(page);
    const compare = async (root: Locator, label: string) => {
      const sizes = await root.evaluate((element) => {
        const nodes = [...element.querySelectorAll<HTMLElement>('*')].filter((node) => node.offsetParent && [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent?.trim()));
        const read = () => nodes.map((node) => Number.parseFloat(getComputedStyle(node).fontSize));
        const html = document.documentElement;
        html.dataset.textScale = 'standard';
        const standard = read();
        html.dataset.textScale = 'large';
        const large = read();
        html.dataset.textScale = 'standard';
        return nodes.map((node, index) => ({ name: `${node.tagName}.${node.className} ${node.textContent!.trim().slice(0, 16)}`, standard: standard[index], large: large[index] }));
      });
      expect(sizes.length).toBeGreaterThan(0);
      expect(sizes.filter((item) => item.large < item.standard - 0.05), label).toEqual([]);
    };
    for (const game of games) {
      const stage = await openIntro(page, game.id);
      await compare(stage, `${game.title} 설정`);
      await stage.getByRole('button', { name: /^설명·연습 시작/ }).click();
      await expect(stage.locator(game.landmark)).toBeVisible({ timeout: 10_000 });
      await compare(stage, `${game.title} 문제`);
    }
  });
}

test('검색과 공유 정보는 역량검사 게임 연습임을 알리고 공식 서비스가 아님을 밝힌다', async ({ page, request }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/역량검사 게임 연습/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /공식 서비스나 실제 검사가 아닙니다/);
  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBe(true);
  expect(await robots.text()).toContain('/sitemap.xml');
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  expect((await sitemap.text()).match(/<loc>/g)).toHaveLength(1);
});
