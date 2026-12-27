import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPOINTMENT_FOODS,
  APPOINTMENT_KIND_ORDER,
  APPOINTMENT_LOCATION_LABELS,
  APPOINTMENT_LOCATIONS,
  APPOINTMENT_SIMULATION_QUESTIONS_PER_ROUND,
  APPOINTMENT_SIMULATION_TOTAL_QUESTIONS,
  APPOINTMENT_WEEKDAYS,
  appointmentItemLabel,
  appointmentOutcomeDetail,
  appointmentResultDetail,
  buildAppointmentSimulationTrials,
  buildAppointmentTrials,
  validateAppointmentTrial,
  withTopicParticle,
  type AppointmentOutcome,
} from './appointment-game.ts';
import { strategyGuides } from './strategy-guide.ts';

test('같은 시드는 같은 약속 문항을 만든다', () => {
  assert.deepEqual(buildAppointmentTrials(5, 20260829), buildAppointmentTrials(5, 20260829));
  assert.notDeepEqual(buildAppointmentTrials(5, 20260829), buildAppointmentTrials(5, 20260830));
});

test('유형별 맞춤 연습은 선택한 유형을 공개 순서로 묶어 출제한다', () => {
  const trials = buildAppointmentTrials(5, 17);
  assert.equal(trials.length, 20);
  assert.deepEqual(trials.map((trial) => trial.kind), APPOINTMENT_KIND_ORDER.flatMap((kind) => Array(5).fill(kind)));
  assert.deepEqual(trials.map((trial) => trial.round), [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4]);
});

test('실전형은 공개된 4라운드 × 각 10문항 흐름을 지킨다', () => {
  const trials = buildAppointmentSimulationTrials(17);
  assert.equal(trials.length, APPOINTMENT_SIMULATION_TOTAL_QUESTIONS);
  assert.equal(APPOINTMENT_SIMULATION_QUESTIONS_PER_ROUND, 10);
  assert.deepEqual(trials.map((trial) => trial.kind), APPOINTMENT_KIND_ORDER.flatMap((kind) => Array(10).fill(kind)));
  assert.deepEqual(trials.map((trial) => trial.questionInRound), APPOINTMENT_KIND_ORDER.flatMap(() => Array.from({ length: 10 }, (_, index) => index + 1)));
  assert.ok(trials.every((trial) => validateAppointmentTrial(trial).length === 0));
});

test('연습에서 선택한 라운드만 공식 순서로 출제한다', () => {
  const trials = buildAppointmentTrials(3, 31, ['bus', 'day']);
  assert.deepEqual(trials.map((trial) => trial.kind), ['day', 'day', 'day', 'bus', 'bus', 'bus']);
  assert.deepEqual(trials.map((trial) => trial.questionInRound), [1, 2, 3, 1, 2, 3]);
});

test('후반 문항은 첫 세 라운드에서 사람별 정보가 3개에서 4개로 증가한다', () => {
  for (const kind of ['day', 'location', 'food'] as const) {
    const trials = buildAppointmentTrials(5, 41, [kind]);
    assert.deepEqual(trials.map((trial) => trial.itemsPerPerson), [3, 3, 3, 4, 4]);
  }
});

test('요일은 7개, 위치는 4×4 랜드마크 지도, 메뉴는 24종 자극 풀을 사용한다', () => {
  const trials = buildAppointmentTrials(8, 51);
  assert.equal(trials.find((trial) => trial.kind === 'day')?.choices.length, APPOINTMENT_WEEKDAYS.length);
  assert.equal(trials.find((trial) => trial.kind === 'location')?.choices.length, APPOINTMENT_LOCATIONS.length);
  assert.equal(APPOINTMENT_LOCATION_LABELS.length, APPOINTMENT_LOCATIONS.length);
  assert.equal(APPOINTMENT_FOODS.length, 24);
  assert.ok(trials.filter((trial) => trial.kind === 'food').every((trial) => trial.choices.length === 6));
});

test('실전형 전반 5문항은 3개, 후반 5문항은 앱 운용값으로 4개를 제시한다', () => {
  for (const kind of ['day', 'location', 'food'] as const) {
    const trials = buildAppointmentSimulationTrials(410).filter((trial) => trial.kind === kind);
    assert.deepEqual(trials.map((trial) => trial.itemsPerPerson), [3, 3, 3, 3, 3, 4, 4, 4, 4, 4]);
  }
});

test('버스 선택지는 2023 공개 튜토리얼처럼 5개이며 미탑승 정답은 하나다', () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    for (const trial of buildAppointmentTrials(6, seed, ['bus'])) {
      assert.equal(trial.choices.length, 5);
      assert.equal(trial.choices.filter((choice) => !trial.people.flat().includes(choice)).length, 1);
    }
  }
});

test('모든 시드에서 AND·NOT 정답 불변식을 지킨다', () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    for (const trial of buildAppointmentTrials(6, seed)) assert.deepEqual(validateAppointmentTrial(trial), []);
  }
});

test('버스 라운드는 공개 예시를 반복한 훈련값 2·1·2개를 사용한다', () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    for (const trial of buildAppointmentTrials(6, seed, ['bus'])) {
      assert.deepEqual(trial.people.map((values) => values.length), [2, 1, 2]);
      assert.equal(new Set(trial.people.flat()).size, 5);
    }
  }
});

test('같은 라운드에서 자극 풀을 순환하기 전에는 정답을 반복하지 않는다', () => {
  for (const kind of APPOINTMENT_KIND_ORDER) {
    const answers = buildAppointmentTrials(5, 3305, [kind]).map((trial) => trial.answer);
    assert.equal(new Set(answers).size, answers.length);
  }
});

test('여러 순환을 넘어가도 같은 정답이 연속해 나오지 않는다', () => {
  for (const kind of APPOINTMENT_KIND_ORDER) {
    const trials = buildAppointmentTrials(64, 9017, [kind]);
    const answers = trials.map((trial) => trial.answer);
    const frequencies = [...new Set(answers)].map((answer) => answers.filter((value) => value === answer).length);
    assert.ok(answers.every((answer, index) => index === 0 || answer !== answers[index - 1]));
    assert.ok(Math.max(...frequencies) - Math.min(...frequencies) <= 1);
    assert.ok(trials.every((trial) => validateAppointmentTrial(trial).length === 0));
  }
});

test('연습 최대 8문항에서도 정답 분포가 한쪽으로 쏠리지 않는다', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    for (const kind of APPOINTMENT_KIND_ORDER) {
      const trials = buildAppointmentTrials(8, seed, [kind]);
      const answers = trials.map((trial) => trial.answer);
      const frequencies = [...new Set(answers)].map((answer) => answers.filter((value) => value === answer).length);
      assert.equal(new Set(answers).size, kind === 'day' ? 7 : 8);
      assert.equal(Math.max(...frequencies), kind === 'day' ? 2 : 1);
      assert.ok(answers.every((answer, index) => index === 0 || answer !== answers[index - 1]));
      assert.ok(trials.every((trial) => validateAppointmentTrial(trial).length === 0));
    }
  }
});

test('빈 라운드와 잘못된 문항 수를 거부한다', () => {
  assert.throws(() => buildAppointmentTrials(0, 1), RangeError);
  assert.throws(() => buildAppointmentTrials(2, 1, []), RangeError);
});

const spreadSeeds = (count: number) => Array.from({ length: count }, (_, index) => Math.imul(index + 1, 2654435761) >>> 0);

test('정답 자리는 유형과 제시 개수에 상관없이 보기 전체에 고르게 퍼진다', () => {
  const counts = new Map<string, number[]>();
  for (const seed of spreadSeeds(1500)) {
    for (const trial of buildAppointmentSimulationTrials(seed)) {
      const key = `${trial.kind}-${trial.itemsPerPerson ?? 'bus'}`;
      const slots = counts.get(key) ?? Array<number>(trial.choices.length).fill(0);
      slots[trial.choices.indexOf(trial.answer)] += 1;
      counts.set(key, slots);
    }
  }
  assert.deepEqual([...counts.keys()].sort(), ['bus-bus', 'day-3', 'day-4', 'food-3', 'food-4', 'location-3', 'location-4']);
  for (const [key, slots] of counts) {
    const total = slots.reduce((sum, value) => sum + value, 0);
    for (const [slot, value] of slots.entries()) {
      const ratio = (value / total) * slots.length;
      assert.ok(ratio > 0.8 && ratio < 1.2, `${key} ${slot + 1}번 자리 비율 ${(value / total).toFixed(3)}`);
    }
  }
});

test('짧은 연습과 연속한 시드에서도 메뉴 정답 자리가 쏠리지 않는다', () => {
  for (const questions of [1, 3, 8]) {
    const slots = Array<number>(6).fill(0);
    for (let seed = 1; seed <= 6000 / questions; seed += 1) {
      for (const trial of buildAppointmentTrials(questions, seed, ['food'])) slots[trial.choices.indexOf(trial.answer)] += 1;
    }
    const total = slots.reduce((sum, value) => sum + value, 0);
    assert.ok(slots.every((value) => value / total > 0.12 && value / total < 0.21), `${questions}문항: ${slots.join(',')}`);
  }
});

test('메뉴 오답은 본 메뉴로 먼저 채우고, 본 메뉴가 모자랄 때만 안 나온 메뉴를 쓴다', () => {
  let trials = 0;
  let seenDecoys = 0;
  for (const seed of spreadSeeds(400)) {
    for (const trial of buildAppointmentTrials(10, seed, ['food'])) {
      const seen = new Set(trial.people.flat());
      const decoys = trial.choices.filter((value) => value !== trial.answer);
      const seenCount = decoys.filter((value) => seen.has(value)).length;
      const seenTwice = [...seen].filter((value) => value !== trial.answer && trial.people.filter((items) => items.includes(value)).length === 2);
      assert.equal(new Set(trial.choices).size, 6);
      assert.equal(seenCount, Math.min(5, seen.size - 1));
      assert.equal(seenTwice.filter((value) => decoys.includes(value)).length, Math.min(5, seenTwice.length));
      trials += 1;
      seenDecoys += seenCount;
    }
  }
  assert.ok(seenDecoys / trials > 4.5);
});

test('4개씩 보여 주는 후반 문항은 첫 두 사람만으로 답이 정해지지 않고, 전반도 대부분 그렇다', () => {
  for (const kind of ['day', 'location', 'food'] as const) {
    let early = 0;
    let earlyDecided = 0;
    for (const seed of spreadSeeds(400)) {
      for (const trial of buildAppointmentTrials(10, seed, [kind])) {
        const left = trial.people[0].filter((value) => trial.people[1].includes(value)).length;
        if (trial.itemsPerPerson === 4) assert.ok(left >= 2);
        else { early += 1; earlyDecided += left === 1 ? 1 : 0; }
      }
    }
    assert.ok(earlyDecided / early < 0.35, `${kind}: ${earlyDecided / early}`);
  }
});

test('위치는 화면에 없는 코드가 아니라 칸 이름과 행·열로 읽는다', () => {
  assert.equal(appointmentItemLabel('location', 'D3'), '약국 (4행 3열)');
  assert.equal(appointmentItemLabel('location', 'A1'), '공원 (1행 1열)');
  for (const value of APPOINTMENT_LOCATIONS) assert.doesNotMatch(appointmentItemLabel('location', value), /[A-D][1-4]/);
  assert.equal(appointmentItemLabel('day', '월'), '월요일');
  assert.equal(appointmentItemLabel('bus', '12'), '12번');
  assert.equal(appointmentItemLabel('food', '회'), '회');
});

test('해설의 은/는은 앞말 받침에 맞춘다', () => {
  assert.equal(withTopicParticle('월요일'), '월요일은');
  assert.equal(withTopicParticle('약국 (4행 3열)'), '약국 (4행 3열)은');
  assert.equal(withTopicParticle('피자'), '피자는');
  assert.equal(withTopicParticle('김밥'), '김밥은');
});

test('유형별 정답 수와 시간 초과를 남기고, 필드가 없는 예전 기록은 그대로 받는다', () => {
  const make = (kind: AppointmentOutcome['kind'], result: AppointmentOutcome['result'], count: number): AppointmentOutcome[] => Array.from({ length: count }, () => ({ kind, result }));
  const detail = appointmentOutcomeDetail([...make('day', 'correct', 10), ...make('location', 'wrong', 9), ...make('location', 'timeout', 1), ...make('bus', 'correct', 10)]);
  assert.deepEqual(detail, { appointmentTimeouts: 1, appointmentDayScore: '10 / 10', appointmentLocationScore: '0 / 10', appointmentBusScore: '10 / 10' });
  const summary = appointmentResultDetail(detail);
  assert.deepEqual(summary?.rows, [['요일 정답', '10 / 10'], ['위치 정답', '0 / 10'], ['버스 정답', '10 / 10'], ['시간 초과', 1]]);
  assert.match(summary!.note, /가장 많이 놓친 유형은 위치입니다/);
  assert.doesNotMatch(summary!.note, /시간 초과입니다/);

  const allTimedOut = appointmentResultDetail(appointmentOutcomeDetail(APPOINTMENT_KIND_ORDER.flatMap((kind) => make(kind, 'timeout', 10))));
  assert.match(allTimedOut!.note, /틀린 40문항 중 40문항은 시간 초과입니다/);
  assert.doesNotMatch(allTimedOut!.note, /가장 많이 놓친/);
  assert.equal(appointmentResultDetail(appointmentOutcomeDetail(make('day', 'correct', 3)))?.note, '틀린 문항이 없습니다.');

  assert.equal(appointmentResultDetail(undefined), null);
  assert.equal(appointmentResultDetail({ completedRounds: 4, appointmentRounds: '1→2→3→4' }), null);
  assert.equal(appointmentResultDetail({ appointmentDayScore: '손상된 값', appointmentTimeouts: 3 }), null);
});

test('공략의 버스 예시는 게임처럼 2·1·2개이고 번호가 겹치지 않으며 답이 하나다', () => {
  const example = strategyGuides.find((guide) => guide.gameId === 'appointment')!.example;
  const [, shown, options] = /버스: (.+?) → 보기 ([\d, ]+) 중/.exec(example.situation)!;
  const people = shown.split(' / ').map((items) => items.split('·'));
  const seen = people.flat();
  assert.deepEqual(people.map((items) => items.length), [2, 1, 2]);
  assert.equal(new Set(seen).size, 5);
  const unseen = options.split(', ').filter((value) => !seen.includes(value));
  assert.equal(options.split(', ').length, 5);
  assert.equal(unseen.length, 1);
  assert.ok(example.answer.includes(`버스 정답: ${unseen[0]}번`));
});
