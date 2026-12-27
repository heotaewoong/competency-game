import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import robots from '../robots.ts';
import sitemap from '../sitemap.ts';
import { SITE_URL } from './site.ts';

const css = readFileSync(new URL('../globals.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
type Rule = { selector: string; body: string; media: string };

function parseRules(source: string, media = ''): Rule[] {
  const rules: Rule[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === ';') { start = index + 1; continue; }
    if (source[index] !== '{') continue;
    const head = source.slice(start, index).trim();
    let depth = 1;
    let end = index + 1;
    while (depth) { if (source[end] === '{') depth += 1; if (source[end] === '}') depth -= 1; end += 1; }
    const body = source.slice(index + 1, end - 1);
    if (/^@(media|container|supports)/.test(head)) rules.push(...parseRules(body, `${media} ${head}`.trim()));
    else if (!head.startsWith('@')) for (const selector of splitList(head)) rules.push({ selector, body, media });
    start = end;
    index = end - 1;
  }
  return rules;
}
function splitList(value: string) {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && !depth) { parts.push(current.trim()); current = ''; } else current += char;
  }
  return [...parts, current.trim()].filter(Boolean).map((part) => part.replace(/\s+/g, ' '));
}
const rules = parseRules(css);
const find = (selector: string, media = '') => rules.filter((rule) => rule.selector === selector && rule.media.includes(media));
const declaration = (body: string, property: string) => body.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`))?.[1].trim();

function rgb(value: string): number[] {
  const hex = value.replace('#', '');
  const full = hex.length === 3 ? [...hex].map((char) => char + char).join('') : hex;
  return [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16));
}
function contrast(first: number[], second: number[]) {
  const luminance = (color: number[]) => {
    const [r, g, b] = color.map((channel) => channel / 255).map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (light + 0.05) / (dark + 0.05);
}

test('큰 글자 규칙은 기본 크기가 이미 큰 버튼과 문단을 줄이지 않는다', () => {
  // 큰 글자 일반 규칙의 결과: 버튼류 14px, 문단·목록류 12.8px. 우선순위는 (0,1,1)이다.
  const generic = rules.filter((rule) => rule.selector.startsWith('html[data-text-scale="large"] :where(') && /:not\(:where\(/.test(rule.selector) && rule.body.includes('font-size'));
  assert.equal(generic.length, 2);
  const normalize = (selector: string) => selector.replace(/\s*>\s*/g, ' ');
  const excluded = new Set(generic.flatMap((rule) => splitList(rule.selector.match(/:not\(:where\((.*)\)\)$/)![1])).map(normalize));
  // 글자 크기 규칙이 태그로 걸리지 않는 span, div, i 전용 클래스
  const otherTags = new Set(['.mini-vehicle', '.mini-person', '.mouse-thumb-arrow', '.rps-question', '.potion-workbench-arrow', '.count-fixation', '.count-hidden', '.result-check', '.readiness-banner-mark']);
  const shrunk: string[] = [];
  for (const { selector, body } of rules) {
    if (/::|data-text-scale/.test(selector)) continue;
    const size = declaration(body, 'font-size') ?? declaration(body, 'font');
    const px = Math.max(0, ...[...(size ?? '').matchAll(/([\d.]+)px/g)].map((match) => Number(match[1])));
    const plain = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '');
    const classes = (plain.match(/\.[\w-]+|\[[^\]]+\]|:[\w-]+/g) ?? []).length;
    const tags = (plain.replace(/\.[\w-]+|\[[^\]]+\]|:[\w-]+/g, '').match(/[a-z][\w]*/g) ?? []).length;
    if (classes > 1 || (classes === 1 && tags > 1)) continue; // 일반 규칙보다 우선순위가 높아 줄지 않는다
    const subject = selector.split(/[\s>+~]+/).at(-1)!;
    const tag = subject.match(/^[a-z][\w]*/)?.[0];
    if (tag && !/^(button|a|label|legend|p|li|dt|dd|small)$/.test(tag)) continue;
    const limit = tag && /^(p|li|dt|dd|small)$/.test(tag) ? 12.8 : 14;
    if (px > limit && !excluded.has(normalize(selector)) && !otherTags.has(selector)) shrunk.push(`${selector} ${px}px`);
  }
  assert.deepEqual(shrunk, [], '제외 목록에 넣거나 span·div 전용 클래스 목록에 적어야 한다');
  // 자체 크기가 없어 본문 16px을 물려받는 버튼도 14px로 줄면 안 된다.
  for (const inherited of ['.single-action', '.primary-submit', '.stage-start', '.result-actions button', '.session-stepper button']) assert.ok(excluded.has(inherited), inherited);
});

test('기본 화면의 작은 글자 토큰은 11px 이상이고 큰 글자에서 더 커진다', () => {
  const standard = Number.parseFloat(find(':root').map((rule) => declaration(rule.body, '--text-min')).filter(Boolean).at(-1)!);
  const large = Number.parseFloat(declaration(find('html[data-text-scale="large"]').at(-1)!.body, '--text-min')!);
  assert.ok(standard >= 11);
  assert.ok(large > standard);
});

test('보조 글자와 배지 색은 실제 배경에서 4.5:1 이상이다', () => {
  const soft = rgb(find(':root').map((rule) => declaration(rule.body, '--text-soft')).filter(Boolean).at(-1)!);
  const high = rgb(declaration(find('html[data-contrast="high"]').at(-1)!.body, '--text-soft')!);
  for (const surface of ['#ffffff', '#f3f5f9', '#edf0f5', '#e2e6ed', '#eff8f5', '#fff8f8']) {
    assert.ok(contrast(soft, rgb(surface)) >= 4.5, `기본 ${surface}`);
    assert.ok(contrast(high, rgb(surface)) >= 7, `고대비 ${surface}`);
  }
  const badge = declaration(find('.edge-marker > span b')[0].body, 'background')!.match(/var\(--marker\) (\d+)%, (#[0-9a-f]{6})/)!;
  for (const marker of ['#f3a52b', '#3977e7', '#e95f69']) {
    const mixed = rgb(marker).map((channel, index) => channel * Number(badge[1]) / 100 + rgb(badge[2])[index] * (1 - Number(badge[1]) / 100));
    assert.ok(contrast([255, 255, 255], mixed) >= 4.5, `길 만들기 배지 ${marker}`);
  }
  assert.ok(contrast([255, 255, 255], rgb(find('.workspace-head p .mode-chip').map((rule) => declaration(rule.body, 'background')).filter(Boolean).at(-1)!)) >= 4.5);
});

test('N-back 시작 버튼은 선택된 쪽만 청록색으로 칠한다', () => {
  assert.equal(declaration(find('.stage-panel[data-game="nback"] .intro-actions .stage-start')[0].body, 'background'), undefined);
  assert.equal(declaration(find('.stage-panel[data-game="nback"] .intro-actions .stage-start.is-selected')[0].body, 'background'), 'var(--nback-accent)');
});

test('고대비에서 버튼 안 작은 글자는 버튼 글자색을 따른다', () => {
  const inherit = rules.find((rule) => rule.selector.startsWith('html[data-contrast="high"] :where(button') && rule.selector.includes(' small'));
  assert.equal(inherit && declaration(inherit.body, 'color'), 'inherit');
});

test('준비 점검의 짧은 이름표는 원래 글자를 숨기는 420px 이하에서만 붙는다', () => {
  const labels = rules.filter((rule) => rule.selector.endsWith('.stage-tool-ready::before'));
  assert.ok(labels.length > 0);
  for (const label of labels) assert.match(label.media, /max-width: 420px/);
});

test('고양이 판 크기는 남은 본문 높이를 넘지 않게 계산한다', () => {
  assert.equal(declaration(find('.game-mouse .workspace-body').find((rule) => !rule.media)!.body, 'container-type'), 'size');
  for (const rule of find('.mouse-board-pro').filter((item) => declaration(item.body, 'width'))) assert.match(declaration(rule.body, 'width')!, /cqh|dvh/, rule.media);
});

test('시간 제한 없는 고양이 연습의 안내문은 판 위 한 줄을 통째로 쓴다', () => {
  // 안내문이 왼쪽 칸에 들어가면 판이 오른쪽으로 밀리고 다음 단계 버튼이 화면 밖으로 나간다.
  assert.equal(declaration(find('.mouse-layout > .guided-pacing-note')[0].body, 'grid-column'), '1 / -1');
  const chrome = Number.parseFloat(declaration(find('.mouse-layout:has(> .guided-pacing-note)')[0].body, '--mouse-chrome')!);
  assert.ok(chrome >= 88 && chrome <= 100, `${chrome}px`); // 단계표 32 + 틈 12 + 안내문 32 + 틈 12
});

test('머리글의 글자 버튼은 글자를 줄여 보여 주는 화면에서만 44px로 고정한다', () => {
  for (const rule of rules.filter((item) => /\.workspace-actions > (button|\.workspace-switch|\.workspace-report)$/.test(item.selector) && declaration(item.body, 'width'))) {
    // 폭 620 이하, 높이 600 이하 규칙은 글자를 "게임", "신고"로 바꾼다.
    for (const query of rule.media.replace('@media', '').split(',')) assert.match(query, /max-width: (?:[1-5]?\d?\d|6[01]\d|620)px|max-height: (?:[1-5]?\d\d|600)px/, `${rule.selector} ${rule.media}`);
  }
  assert.ok(find('.workspace-actions > button').some((rule) => !rule.media && declaration(rule.body, 'white-space') === 'nowrap'));
});

test('도형 회전 결과 상자는 비교 그림을 가리지 않는 높이로 줄인다', () => {
  const pinned = find('.rotation-review', 'max-width: 900px').find((rule) => declaration(rule.body, 'position') === 'sticky')!;
  assert.ok(pinned);
  assert.equal(declaration(find('.rotation-review > header', 'max-width: 900px').at(-1)!.body, 'flex-direction'), 'row');
  assert.equal(declaration(find('.rotation-answer-compare', 'max-width: 900px').at(-1)!.body, 'grid-template-columns'), '1fr 1fr');
});

test('약속 정하기 지도는 창 높이에서 나머지를 뺀 크기이고 칸은 44px 이상이다', () => {
  const map = find('.location-choice-grid', 'min-height: 601px').at(-1)!;
  const width = declaration(map.body, 'width')!;
  assert.match(width, /dvh/);
  const floor = Number(width.match(/max\((\d+)px/)![1]);
  assert.ok((floor - 2 - 14 - 15) / 4 >= 44, `${floor}px`); // 테두리 2, 안쪽 여백 7×2, 틈 5×3
  const chrome = (selector: string, media: string) => Number.parseFloat(find(selector, media).map((rule) => declaration(rule.body, '--map-chrome')).filter(Boolean)[0]!);
  // 외울 때는 다음 친구 버튼까지 보여야 하니 고를 때보다 지도 밖 높이가 60px쯤 크다.
  for (const media of ['@media (min-height: 601px)', 'max-height: 720px', '(max-width: 620px) and (min-height: 601px)']) assert.ok(chrome('.appointment-stimulus', media) - chrome('.appointment-question', media) >= 60, media);
});

test('사이트 정보는 역량검사 게임 연습임을 알리고 공식 서비스가 아님을 밝힌다', () => {
  const layout = readFileSync(new URL('../layout.tsx', import.meta.url), 'utf8');
  assert.match(layout, /siteTitle = '[^']*역량검사 게임 연습/);
  assert.match(layout, /siteDescription = '[^']*공식 서비스나 실제 검사가 아닙니다/);
  assert.match(layout, /canonical: '\/'/);
  assert.equal(SITE_URL, 'https://heobrain-competency-game.vercel.app');
  assert.deepEqual(sitemap().map((entry) => entry.url), [`${SITE_URL}/`]);
  assert.equal(robots().sitemap, `${SITE_URL}/sitemap.xml`);
});
