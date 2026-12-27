'use client';

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { FeedbackDialog } from './feedback-dialog';
import { StrategyGuideDialog } from './strategy-guide-dialog';
import { CognitiveGlyph, glyphDefaultMnemonics, glyphShapeNames } from './cognitive-glyph';
import { PotionFlask, PotionIngredientGlyph } from './potion-visuals';
import { CatMarker, MouseMarker } from './mouse-visuals';
import { NBackIntroDiagram, NBackLagRail, NBackSimulationDiagram } from './nback-visuals';
import { RPS_ASSET_PATHS } from '../lib/essential-assets';
import { gameFeedbackSignal, RPS_FEEDBACK_HOLD_MS } from '../lib/game-feedback';
import { RuleCheck } from './rule-check';
import { ReadinessCenter, currentAccessibilityProfile, type SavedReadinessSummary } from './readiness-center';
import { games, getGame, type GameId, type SessionResult } from '../lib/game-data';
import {
  NBACK_LATE_PRESS_GUARD_MS,
  NBACK_GROUP_COUNT,
  NBACK_SIMULATION_N2_PROBLEM_COUNT,
  NBACK_SIMULATION_N23_PROBLEM_COUNT,
  buildNBackSession,
  scoreNBackResponse,
  selectNBackRoundGroups,
  type NBackDecision,
  type NBackTask,
  type NBackTrial,
  type NBackTrialOutcome,
} from '../lib/nback-game';
import {
  IDENTITY_MATRIX,
  ROTATION_LETTERS,
  ROTATION_PHASE_END_MIN_EXPOSURE_MS,
  ROTATION_TRANSFORM_IDS,
  buildRotationPuzzles,
  classifyRotationError,
  canonicalRotationLetters,
  canonicalRotationTransformIds,
  matrixForRotationSequence,
  rotationCssMatrix,
  rotationMatrixDescription,
  rotationOperation,
  rotationOperations,
  rotationSequenceFrames,
  rotationShapeMatches,
  shortestRotationCorrection,
  shouldScoreRotationPhaseEnd,
  rotationTransformDefinition,
  rotationTransformDefinitions,
  rotationTransformGroup,
  rotationTransformGroups,
  type RotationContentMode,
  type RotationMatrix,
  type RotationOpId,
  type RotationPuzzle,
  type RotationTransformGroupId,
  type RotationTransformId,
} from '../lib/rotation-game';
import { rotationGuideExamples, rotationGuideTips, type RotationGuideExample } from '../lib/rotation-guide';
import { normalizeGlyphMnemonic, normalizeGlyphMnemonics } from '../lib/glyph-mnemonics';
import { buildRpsTrials, summarizeRpsRounds, type RpsChoice, type RpsFocus, type RpsOutcome } from '../lib/rps-game';
import { MOUSE_DECISION_OPTIONS, buildMouseTrials, mouseConfidenceAdvice, summarizeMouseDecisions, type MouseDecisionRecord, type MouseLoad } from '../lib/mouse-game';
import { buildCountTrials, layoutCountTrial, type CountFocus, type CountToken } from '../lib/count-game';
import {
  APPOINTMENT_FOODS,
  APPOINTMENT_KIND_ORDER,
  APPOINTMENT_LOCATION_LABELS,
  APPOINTMENT_LOCATIONS,
  APPOINTMENT_ROUNDS,
  APPOINTMENT_SIMULATION_QUESTIONS_PER_ROUND,
  APPOINTMENT_SIMULATION_TOTAL_QUESTIONS,
  APPOINTMENT_WEEKDAYS,
  appointmentItemLabel,
  appointmentOutcomeDetail,
  appointmentResultDetail,
  buildAppointmentSimulationTrials,
  buildAppointmentTrials,
  withTopicParticle,
  type AppointmentKind,
  type AppointmentOutcome,
  type AppointmentTrial,
} from '../lib/appointment-game';
import { buildPathPuzzles, createPathSessionScore, describePathMisses, finalizePathTrialScore, nextFenceValue, pathMinimumClicks, pathPuzzleMeta, pathRouteResults, pathSideLabel as edgeSideLabel, type Fence, type PathFocus, type Side, type Vehicle } from '../lib/path-game';
import { buildPotionTrials, describePotionDecision, evaluatePotionEvidenceDecision, POTION_INGREDIENTS, POTION_RECIPE_COMBOS, potionCoach, potionRecipeExposure, recordVisiblePotionOutcome, summarizePotionDecisions, summarizePotionPerformance, type PotionComboSize, type PotionDecisionRecord } from '../lib/potion-game';
import { buildNumberRounds, classifyNumberInputError, describeNumberError, numberExpected, numberParticle, numberRoundPosition, numberRuleSentence, summarizeNumberRounds, type NumberFocus, type NumberInputError, type NumberTimingAttempt } from '../lib/number-game';
import {
  compactReviewPayload,
  hasReviewData,
  type GenericReviewAttempt,
  type RotationReviewAttempt,
  type RotationReviewAction,
  type RotationReviewEvent,
} from '../lib/review-data';
import { lockDocumentScroll } from '../lib/scroll-lock';
import { readStoredBooleanField, upsertPracticeConfig, upsertStoredObjectField } from '../lib/practice-config-storage';
import { SIMULATION_PRESET_VERSION } from '../lib/result-comparison';
import { resultCoaching, resultConsistency } from '../lib/result-display';
import {
  activeElapsedTime,
  createActiveElapsed,
  createPausableTimer,
  pauseActiveElapsed,
  pausePausableTimer,
  remainingPausableTime,
  resumeActiveElapsed,
  resumePausableTimer,
  type ActiveElapsedState,
  type PausableTimerState,
} from '../lib/pausable-timer';

type RawResult = Omit<SessionResult, 'id' | 'completedAt'>;
type GameProps = { onFinish: (result: RawResult) => void; onClose: () => void };
const ReviewDialog = dynamic(() => import('./review-dialog').then((module) => module.ReviewDialog), { ssr: false });

function shouldIgnoreGameShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return true;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return true;
  // Clicking a choice disables the focused button. Browsers then move focus to body;
  // keep the next timed round keyboard-operable while the game dialog is still active.
  if (target === document.body) return false;
  if (!target.closest('.game-workspace')) return true;
  return Boolean(target.closest('a, input, textarea, select, [contenteditable="true"], [data-game-shortcut-ignore]'));
}

function restoreGameShortcutFocus(target: HTMLElement) {
  window.requestAnimationFrame(() => target.closest<HTMLElement>('.game-workspace')?.focus({ preventScroll: true }));
}

function resetWorkspaceScroll(element: HTMLElement | null) {
  element?.closest<HTMLElement>('.workspace-body')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
}

const officialInfo: Record<GameId, string> = {
  rps: '335', rotation: '336', appointment: '337', path: '338', potion: '339',
  number: '340', nback: '341', mouse: '342', count: '343',
};
// 이 앱이 정한 진행 규칙이라 시작 전에 미리 알려야 하는 내용만 적는다.
const introRuleNotes: Partial<Record<GameId, string>> = {
  potion: '조합별 확률은 이 앱이 정한 값이고, 시작할 때마다 새로 섞입니다. 지난번에 외운 답은 통하지 않습니다.',
  number: '한 번 틀리면 그 문제가 끝나요. 틀린 문제는 0점이고 바로 다음 문제로 넘어갑니다. 이 앱이 정한 규칙이라 실제 검사와 다를 수 있습니다.',
};
const GLYPH_NAME_STORAGE_KEY = 'nineflow-glyph-mnemonics-v1';
const PRACTICE_CONFIG_STORAGE_KEY = 'nineflow-practice-config-v1';
const PRACTICE_PACING_STORAGE_KEY = 'nineflow-practice-pacing-v1';
const GLYPH_VISIBILITY_STORAGE_KEY = 'nineflow-show-glyph-names-v1';
const ROTATION_PREFERENCES_STORAGE_KEY = 'nineflow-rotation-preferences-v1';
const NBACK_PREFERENCES_STORAGE_KEY = 'nineflow-nback-preferences-v1';
const APPOINTMENT_PREFERENCES_STORAGE_KEY = 'nineflow-appointment-preferences-v1';
const FOCUSED_PRACTICE_STORAGE_KEY = 'nineflow-focused-practice-v1';

type PracticeConfig = { quantity: number; paceMs: number };
type SessionMode = 'practice' | 'simulation';
type NBackPreferences = {
  task: NBackTask;
  group: number | null;
  progression: 'fixed' | 'fast';
};
type RotationPreferences = {
  contentMode: RotationContentMode;
  selectedLetters: string[];
  selectedTransforms: RotationTransformId[];
  showPreview: boolean;
};
type AppointmentPreferences = { selectedRounds: AppointmentKind[] };
type PotionPracticePreferences = { comboSize: 'all' | PotionComboSize; showEvidence: boolean };
type FocusedPracticePreferences = {
  rps: RpsFocus;
  path: PathFocus;
  potion: PotionPracticePreferences;
  number: NumberFocus;
  count: CountFocus;
  mouse: MouseLoad;
};
const DEFAULT_ROTATION_PREFERENCES: RotationPreferences = {
  contentMode: 'mixed',
  selectedLetters: [...ROTATION_LETTERS],
  selectedTransforms: [...ROTATION_TRANSFORM_IDS],
  showPreview: false,
};
const ROTATION_CONTENT_OPTIONS: ReadonlyArray<{ id: RotationContentMode; label: string; description: string }> = [
  { id: 'letters', label: '알파벳', description: '선택한 글자만 반복' },
  { id: 'tiles', label: '격자 도형', description: '4×4 패턴 집중' },
  { id: 'mixed', label: '혼합', description: '두 유형 번갈아 출제' },
];
const ROTATION_ONLY_TRANSFORMS = rotationTransformDefinitions.filter((definition) => definition.groupId.startsWith('turn-')).map((definition) => definition.id);
const REFLECTION_ONLY_TRANSFORMS = rotationTransformDefinitions.filter((definition) => definition.groupId.startsWith('mirror-')).map((definition) => definition.id);
const THREE_CLICK_TRANSFORMS = rotationTransformDefinitions.filter((definition) => definition.sequence.length === 3).map((definition) => definition.id);
const DEFAULT_NBACK_PREFERENCES: NBackPreferences = {
  task: 'n2',
  group: null,
  progression: 'fixed',
};
const DEFAULT_APPOINTMENT_PREFERENCES: AppointmentPreferences = { selectedRounds: [...APPOINTMENT_KIND_ORDER] };
let appointmentFoodAtlas: HTMLImageElement | null = null;
let appointmentFoodAtlasLoad: Promise<boolean> | null = null;

function preloadAppointmentFoodAtlas() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (appointmentFoodAtlasLoad) return appointmentFoodAtlasLoad;
  appointmentFoodAtlasLoad = new Promise<boolean>((resolve) => {
    const image = new window.Image();
    appointmentFoodAtlas = image;
    image.decoding = 'async';
    let settled = false;
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      if (!loaded) {
        appointmentFoodAtlas = null;
        appointmentFoodAtlasLoad = null;
        image.removeAttribute('src');
      }
      resolve(loaded);
    };
    const timeout = window.setTimeout(() => finish(false), 10_000);
    image.onload = () => finish(image.naturalWidth > 0);
    image.onerror = () => finish(false);
    image.src = '/assets/appointment/food-sprite-v1.webp';
  });
  return appointmentFoodAtlasLoad;
}

function AppointmentAssetDialog({ status, onRetry, onCancel }: { status: 'loading' | 'error'; onRetry: () => void; onCancel: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);
  return <div className="session-confirm-backdrop" role="presentation"><dialog ref={dialogRef} className="session-confirm appointment-asset-dialog" role="alertdialog" aria-modal="true" aria-labelledby="appointment-asset-title" aria-describedby="appointment-asset-description" onCancel={(event) => { event.preventDefault(); onCancel(); }}>
    <h2 id="appointment-asset-title">{status === 'loading' ? '메뉴 그림을 준비하고 있습니다' : '메뉴 그림을 불러오지 못했습니다'}</h2>
    <p id="appointment-asset-description" role="status">{status === 'loading' ? '그림이 모두 준비된 뒤 연습을 시작합니다. 아직 제한시간과 채점은 시작되지 않았습니다.' : '연결 상태를 확인한 뒤 다시 시도해 주세요. 연습은 시작되지 않았고 기록도 저장되지 않았습니다.'}</p>
    <div><button type="button" onClick={onCancel}>시작 취소</button>{status === 'error' && <button type="button" className="confirm-resume" onClick={onRetry}>다시 불러오기</button>}</div>
  </dialog></div>;
}

const DEFAULT_FOCUSED_PRACTICE: FocusedPracticePreferences = {
  rps: 'full',
  path: 'all',
  potion: { comboSize: 'all', showEvidence: true },
  number: 'full',
  count: 'progressive',
  mouse: 'progressive',
};
const SessionModeContext = createContext({ mode: 'practice' as SessionMode, showGlyphNames: true });
const GamePauseContext = createContext(false);
const GuidedPacingContext = createContext(false);
const StageActionsContext = createContext({ openGameSwitcher: () => {}, openFeedback: () => {} });
const FocusedPracticeContext = createContext<FocusedPracticePreferences>(DEFAULT_FOCUSED_PRACTICE);
type PracticeSpec = {
  quantityLabel: string; quantityMin: number; quantityMax: number; quantityStep: number; quantityDefault: number;
  paceLabel: string; paceMin: number; paceMax: number; paceStep: number; paceDefault: number;
};

const practiceSpecs: Record<GameId, PracticeSpec> = {
  rps: { quantityLabel:'문제 수', quantityMin:9, quantityMax:30, quantityStep:3, quantityDefault:15, paceLabel:'문제 제한', paceMin:2500, paceMax:8000, paceStep:500, paceDefault:4500 },
  rotation: { quantityLabel:'문제 수', quantityMin:1, quantityMax:30, quantityStep:1, quantityDefault:10, paceLabel:'문제 제한', paceMin:15000, paceMax:90000, paceStep:5000, paceDefault:30000 },
  appointment: { quantityLabel:'라운드당 문항', quantityMin:1, quantityMax:8, quantityStep:1, quantityDefault:3, paceLabel:'한 사람 제시', paceMin:1000, paceMax:6000, paceStep:500, paceDefault:3000 },
  path: { quantityLabel:'문제 수', quantityMin:3, quantityMax:12, quantityStep:1, quantityDefault:3, paceLabel:'문제 제한', paceMin:30000, paceMax:120000, paceStep:10000, paceDefault:60000 },
  potion: { quantityLabel:'시행 수', quantityMin:28, quantityMax:84, quantityStep:14, quantityDefault:84, paceLabel:'응답 제한', paceMin:3000, paceMax:12000, paceStep:1000, paceDefault:7000 },
  nback: { quantityLabel:'문제 수', quantityMin:1, quantityMax:100, quantityStep:1, quantityDefault:20, paceLabel:'문제 간격', paceMin:3000, paceMax:6000, paceStep:500, paceDefault:3000 },
  number: { quantityLabel:'문제 수', quantityMin:5, quantityMax:20, quantityStep:5, quantityDefault:10, paceLabel:'문제 제한', paceMin:10000, paceMax:60000, paceStep:5000, paceDefault:20000 },
  count: { quantityLabel:'문제 수', quantityMin:5, quantityMax:50, quantityStep:5, quantityDefault:15, paceLabel:'단어 제시', paceMin:500, paceMax:2500, paceStep:100, paceDefault:1000 },
  mouse: { quantityLabel:'라운드 수', quantityMin:3, quantityMax:15, quantityStep:1, quantityDefault:5, paceLabel:'생쥐 제시', paceMin:700, paceMax:3000, paceStep:100, paceDefault:1000 },
};
// Public material confirms roughly four minutes and 4 × 10 questions, but not
// the exact stimulus/answer split. These trainer-owned limits target that total
// without presenting either value as an official timer.
const APPOINTMENT_SIMULATION_PERSON_MS = 1000;
const APPOINTMENT_SIMULATION_ANSWER_MS = 2700;
// 가장 빠른 제시(1초)를 고르면 응답 제한도 실전형과 같아진다. 1.5초 이상은 기존 연습값을 유지한다.
function appointmentPracticeAnswerMs(paceMs: number) {
  return paceMs <= APPOINTMENT_SIMULATION_PERSON_MS ? APPOINTMENT_SIMULATION_ANSWER_MS : Math.max(5000, paceMs * 2);
}
const PRESENTATION_ADVANCE_LOCK_MS = 320;
const ROUND_INPUT_SETTLE_MS = 320;
const MOUSE_DECISION_TRANSITION_MS = 420;
const PRACTICE_FEEDBACK_DWELL_MS = 1000;
const NUMBER_PRACTICE_ERROR_HOLD_MS = 1800;

function defaultPracticeConfig(gameId: GameId): PracticeConfig {
  const spec = practiceSpecs[gameId];
  return { quantity: spec.quantityDefault, paceMs: spec.paceDefault };
}

// 공개된 라운드 순서와 대략적인 소요 흐름을 재현하기 위한 독립 훈련값이다.
// 실제 문항 수와 채점식은 공개되지 않았으므로 공식값으로 표시하지 않는다.
const simulationConfigs: Record<GameId, PracticeConfig> = {
  rps: { quantity: 30, paceMs: 4500 },
  // Rotation is phase-timed rather than question-timed: two 3-minute phases.
  rotation: { quantity: 2, paceMs: 180000 },
  appointment: { quantity: APPOINTMENT_SIMULATION_TOTAL_QUESTIONS, paceMs: APPOINTMENT_SIMULATION_PERSON_MS },
  path: { quantity: 4, paceMs: 60000 },
  potion: { quantity: 100, paceMs: 3000 },
  nback: { quantity: NBACK_SIMULATION_N2_PROBLEM_COUNT + NBACK_SIMULATION_N23_PROBLEM_COUNT, paceMs: 3000 },
  number: { quantity: 12, paceMs: 20000 },
  count: { quantity: 46, paceMs: 1000 },
  mouse: { quantity: 20, paceMs: 1000 },
};
function simulationConfig(gameId: GameId) {
  return simulationConfigs[gameId];
}

function formatPace(milliseconds: number) {
  return `${Number.isInteger(milliseconds / 1000) ? milliseconds / 1000 : (milliseconds / 1000).toFixed(1)}초`;
}

function DeadlineBar({ duration, label, className = '', active = true, note }: { duration: number; label: string; className?: string; active?: boolean; note?: string }) {
  const isPaused = useContext(GamePauseContext);
  const [remaining, setRemaining] = useState(duration);
  const clockRef = useRef<PausableTimerState>(createPausableTimer(duration));
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    clockRef.current = createPausableTimer(duration);
    // A new deadline intentionally starts at its full duration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRemaining(duration);
  }, [duration]);

  useEffect(() => {
    if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
    const now = performance.now();
    if (!active) {
      clockRef.current = pausePausableTimer(clockRef.current, now);
      setRemaining(clockRef.current.remainingMs);
      return;
    }
    if (isPaused) {
      clockRef.current = pausePausableTimer(clockRef.current, now);
      setRemaining(clockRef.current.remainingMs);
      return;
    }
    clockRef.current = resumePausableTimer(clockRef.current, now);
    const update = () => {
      const next = remainingPausableTime(clockRef.current, performance.now());
      setRemaining(next);
      if (next === 0 && timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
    };
    update();
    timerRef.current = window.setInterval(update, 250);
    return () => { if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; } };
  }, [active, duration, isPaused]);
  const remainingScale = duration > 0 ? Math.max(0, Math.min(1, remaining / duration)) : 0;
  const progressStyle = active
    ? ({ '--duration': `${duration}ms`, '--remaining-scale': remainingScale, animationPlayState: isPaused ? 'paused' : 'running' } as CSSProperties)
    : ({ '--remaining-scale': remainingScale, animation: 'none', transform: `scaleX(${remainingScale})` } as CSSProperties);
  return <div className={`time-strip ${active ? '' : 'is-settling'} ${className}`.trim()} role="progressbar" aria-label={active ? label : `${label} · 응답 완료`} aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.round(remaining)} aria-valuetext={active ? `${(remaining / 1000).toFixed(1)}초 남음` : '응답 완료 · 다음 문제 준비 중'} data-deadline-active={active ? 'true' : 'false'}>{note && <span className="time-note" aria-hidden="true">{note}</span>}<span className="time-track" aria-hidden="true"><i style={progressStyle} /></span><span className="deadline-text" aria-hidden="true">{active ? `${(remaining / 1000).toFixed(1)}초` : '완료'}</span></div>;
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

function newSessionSeed() {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

function newSessionResultId(gameId: GameId) {
  const randomId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${gameId}-${randomId}`;
}

function resultFor(gameId: GameId, correct: number, total: number, rts: number[], errors: number, detail?: Record<string, number | string>, review?: SessionResult['review']): RawResult {
  const mean = rts.length ? rts.reduce((sum, value) => sum + value, 0) / rts.length : 0;
  const variance = rts.length ? rts.reduce((sum, value) => sum + (value - mean) ** 2, 0) / rts.length : 0;
  const stability = rts.length >= 2 && mean ? Math.max(0, Math.round(100 - Math.min(100, (Math.sqrt(variance) / mean) * 100))) : 0;
  return { gameId, accuracy: Math.round((correct / Math.max(total, 1)) * 100), medianRt: median(rts), stability, errors, detail: { ...detail, correctCount: correct, trialCount: total, responseCount: rts.length }, review };
}

function genericReviewAttempt(input: Omit<GenericReviewAttempt, 'kind' | 'id'> & { id?: string }): GenericReviewAttempt {
  return {
    kind: 'generic',
    ...(input.scored === false ? { scored: false as const } : {}),
    id: input.id ?? `attempt-${input.index}`,
    index: input.index,
    status: input.status,
    errorCodes: input.errorCodes,
    title: input.title,
    prompt: input.prompt,
    expected: input.expected,
    selected: input.selected,
    explanation: input.explanation,
    ...(input.rtMs === undefined ? {} : { rtMs: input.rtMs }),
    ...(input.facts ? { facts: input.facts } : {}),
  };
}

// A pause may reach zero before the queued callback runs. On resume, fire that
// callback at 0 ms; track completion separately so it cannot run twice.
type ManagedTimer = { handle: number | null; clock: PausableTimerState; callback: () => void; fired: boolean };

function useManagedTimeout() {
  const isPaused = useContext(GamePauseContext);
  const pausedRef = useRef(isPaused);
  const timers = useRef<Map<number, ManagedTimer>>(new Map());
  const nextId = useRef(1);
  const arm = useCallback((id: number, timer: ManagedTimer) => {
    if (timer.handle !== null || timer.fired) return;
    const now = performance.now();
    timer.clock = resumePausableTimer(timer.clock, now);
    timer.handle = window.setTimeout(() => {
      if (timer.fired) return;
      timer.fired = true;
      timers.current.delete(id);
      timer.handle = null;
      timer.clock = pausePausableTimer(timer.clock, performance.now());
      timer.callback();
    }, timer.clock.remainingMs);
  }, []);

  useEffect(() => { pausedRef.current = isPaused; }, [isPaused]);

  useEffect(() => {
    const now = performance.now();
    timers.current.forEach((timer, id) => {
      if (isPaused) {
        if (timer.handle !== null) window.clearTimeout(timer.handle);
        timer.handle = null;
        timer.clock = pausePausableTimer(timer.clock, now);
      } else arm(id, timer);
    });
  }, [arm, isPaused]);

  useEffect(() => () => {
    timers.current.forEach((timer) => { if (timer.handle !== null) window.clearTimeout(timer.handle); });
    timers.current.clear();
  }, []);
  return useCallback((callback: () => void, delay: number) => {
    const id = nextId.current++;
    const timer: ManagedTimer = { handle: null, clock: createPausableTimer(delay), callback, fired: false };
    timers.current.set(id, timer);
    if (!pausedRef.current) arm(id, timer);
    return () => {
      const current = timers.current.get(id);
      if (current && current.handle !== null) window.clearTimeout(current.handle);
      timers.current.delete(id);
    };
  }, [arm]);
}

function usePausableTimeout(callback: () => void, delay: number, enabled: boolean, resetKey: string | number, pausedOverride?: boolean) {
  const contextPaused = useContext(GamePauseContext);
  const isPaused = pausedOverride ?? contextPaused;
  const callbackRef = useRef(callback);
  const pausedRef = useRef(isPaused);
  const enabledRef = useRef(enabled);
  const firedRef = useRef(false);
  const clockRef = useRef<PausableTimerState>(createPausableTimer(delay));
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    callbackRef.current = callback;
    pausedRef.current = isPaused;
    enabledRef.current = enabled;
  }, [callback, enabled, isPaused]);
  const clear = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);
  const arm = useCallback(() => {
    if (!enabledRef.current || pausedRef.current || timerRef.current !== null || firedRef.current) return;
    clockRef.current = resumePausableTimer(clockRef.current, performance.now());
    timerRef.current = window.setTimeout(() => {
      if (firedRef.current) return;
      firedRef.current = true;
      timerRef.current = null;
      clockRef.current = pausePausableTimer(clockRef.current, performance.now());
      callbackRef.current();
    }, clockRef.current.remainingMs);
  }, []);

  useEffect(() => {
    clear();
    firedRef.current = false;
    clockRef.current = createPausableTimer(delay);
    arm();
    return clear;
  }, [arm, clear, delay, resetKey]);

  useEffect(() => {
    if (!enabled || isPaused) {
      if (timerRef.current !== null) {
        clear();
        clockRef.current = pausePausableTimer(clockRef.current, performance.now());
      }
    } else arm();
  }, [arm, clear, enabled, isPaused]);
}

function useActiveElapsedClock() {
  const isPaused = useContext(GamePauseContext);
  const pausedRef = useRef(false);
  const initializedRef = useRef(false);
  const clockRef = useRef<ActiveElapsedState>({ startedAtMs: 0, pausedAtMs: null, pausedTotalMs: 0 });

  useEffect(() => {
    const now = performance.now();
    pausedRef.current = isPaused;
    if (!initializedRef.current) {
      clockRef.current = createActiveElapsed(now, isPaused);
      initializedRef.current = true;
      return;
    }
    clockRef.current = isPaused ? pauseActiveElapsed(clockRef.current, now) : resumeActiveElapsed(clockRef.current, now);
  }, [isPaused]);

  const restart = useCallback(() => {
    clockRef.current = createActiveElapsed(performance.now(), pausedRef.current);
    initializedRef.current = true;
  }, []);
  const elapsed = useCallback(() => activeElapsedTime(clockRef.current, performance.now()), []);
  return useMemo(() => ({ restart, elapsed }), [elapsed, restart]);
}

function GameSwitcher({ currentGameId, sessionWasStopped, onSelect, onClose }: { currentGameId: GameId; sessionWasStopped: boolean; onSelect: (gameId: GameId) => void; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const switcherRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => closeRef.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(switcherRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []).filter((item) => item.offsetParent !== null);
      if (!items.length) return;
      const first = items[0]; const last = items.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.cancelAnimationFrame(focusFrame); window.removeEventListener('keydown', onKey, true); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);
  return (
    <div className="game-switcher-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={switcherRef} className="game-switcher" role="dialog" aria-modal="true" aria-labelledby="game-switcher-title">
        <header><div><span>GAME LIBRARY</span><h2 id="game-switcher-title">다른 게임 선택</h2><p>{sessionWasStopped ? '현재 세션을 종료했습니다. 선택한 게임의 설정 화면에서 다시 시작합니다.' : '게임을 선택하면 해당 게임의 설정 화면으로 이동합니다.'}</p></div><button ref={closeRef} type="button" aria-label="게임 선택 닫기" onClick={onClose}>×</button></header>
        <div className="game-switcher-grid">{games.map((game) => <button type="button" className={game.id === currentGameId ? 'is-current' : ''} aria-current={game.id === currentGameId ? 'true' : undefined} key={game.id} onClick={() => onSelect(game.id)}><span>{game.no}</span><b>{game.title}</b><small>{game.skill} · 2024 공개자료 {game.difficulty}</small>{game.id === currentGameId && <em>현재 게임</em>}</button>)}</div>
        <footer><button type="button" onClick={onClose}>현재 게임 설정으로 돌아가기</button></footer>
      </section>
    </div>
  );
}

type PendingSessionAction = 'close' | 'switch' | 'feedback';

function SessionActionConfirmation({ action, pauseNote, onCancel, onConfirm }: { action: PendingSessionAction; pauseNote?: string; onCancel: () => void; onConfirm: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const onCancelRef = useRef(onCancel);
  const copy = action === 'close'
    ? { title: '이번 세션을 종료할까요?', body: '종료하면 진행 기록은 저장되지 않습니다. 계속 연습하려면 취소하세요.', confirm: '연습창 닫기' }
    : action === 'switch'
      ? { title: '현재 세션을 종료하고 게임을 바꿀까요?', body: '게임을 바꾸면 진행 기록은 저장되지 않습니다.', confirm: '게임 선택 열기' }
      : { title: '현재 세션을 종료하고 의견을 작성할까요?', body: '의견 화면을 열면 현재 진행 기록은 저장되지 않습니다.', confirm: '의견 작성 열기' };

  useEffect(() => { onCancelRef.current = onCancel; }, [onCancel]);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => cancelRef.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) onCancelRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []).filter((item) => item.offsetParent !== null);
      if (!items.length) return;
      const first = items[0]; const last = items.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.cancelAnimationFrame(focusFrame); window.removeEventListener('keydown', onKey, true); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);

  return (
    <div className="session-confirm-backdrop" role="presentation">
      <section ref={dialogRef} className="session-confirm" role="alertdialog" aria-modal="true" aria-labelledby="session-confirm-title" aria-describedby="session-confirm-description" onKeyDown={(event) => { if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault(); }}>
        <span aria-hidden="true">!</span>
        <h2 id="session-confirm-title">{copy.title}</h2>
        <p id="session-confirm-description">{copy.body}{pauseNote ? ` ${pauseNote}` : ''}</p>
        <div><button ref={cancelRef} type="button" onClick={onCancel}>계속 연습</button><button type="button" className="confirm-danger" onClick={onConfirm}>{copy.confirm}</button></div>
      </section>
    </div>
  );
}

function VisibilityPauseDialog({ count, onResume }: { count: number; onResume: () => void }) {
  const resumeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const focusFrame = window.requestAnimationFrame(() => resumeRef.current?.focus());
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      event.preventDefault();
      resumeRef.current?.focus();
    };
    window.addEventListener('keydown', keepFocus, true);
    return () => { window.cancelAnimationFrame(focusFrame); window.removeEventListener('keydown', keepFocus, true); };
  }, []);
  return (
    <div className="session-confirm-backdrop visibility-pause-backdrop" role="presentation">
      <section className="session-confirm visibility-pause-dialog" role="alertdialog" aria-modal="true" aria-labelledby="visibility-pause-title" aria-describedby="visibility-pause-description" onKeyDown={(event) => { if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault(); }}>
        <span aria-hidden="true">Ⅱ</span>
        <h2 id="visibility-pause-title">연습을 잠시 멈췄습니다</h2>
        <p id="visibility-pause-description">다른 탭에 있던 시간은 제한시간과 반응시간에서 제외했습니다. 화면과 조작 위치를 다시 확인한 뒤 이어가세요.</p>
        <small>이번 세션 탭 이탈 {count}회 · 결과는 참고용으로 저장됩니다</small>
        <div><button ref={resumeRef} type="button" className="confirm-resume" onClick={onResume}>준비됐어요 · 계속하기</button></div>
      </section>
    </div>
  );
}

function progressUnitForGame(gameId: GameId, mode: SessionMode) {
  if (gameId === 'rotation' && mode === 'simulation') return '단계';
  if (gameId === 'appointment') return '문항';
  if (gameId === 'potion') return '시행';
  if (gameId === 'mouse') return '라운드';
  if (gameId === 'nback' || gameId === 'rps' || gameId === 'count') return '문항';
  return '문제';
}

export function GameStage({ gameId, onClose, onSwitch, onSave, onComplete, onReadinessChecked }: { gameId: GameId; onClose: () => void; onSwitch: (gameId: GameId) => void; onSave: (result: SessionResult) => string; onComplete?: () => void; onReadinessChecked?: (summary: SavedReadinessSummary) => void }) {
  const [phase, setPhase] = useState<'intro' | 'play' | 'result'>('intro');
  const [result, setResult] = useState<SessionResult | null>(null);
  const [run, setRun] = useState(0);
  const [prepCountdown, setPrepCountdown] = useState<number | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherEndedSession, setSwitcherEndedSession] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [strategyGuideOpen, setStrategyGuideOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [readinessOpen, setReadinessOpen] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');
  const [assetLoadStatus, setAssetLoadStatus] = useState<'loading' | 'error' | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingSessionAction | null>(null);
  const [sessionMode, setSessionMode] = useState<SessionMode>('practice');
  const [guidedPacing, setGuidedPacing] = useState(false);
  const [visibilityPaused, setVisibilityPaused] = useState(false);
  const [visibilityPauseCount, setVisibilityPauseCount] = useState(0);
  const [manualPauseCount, setManualPauseCount] = useState(0);
  const [ruleCheckComplete, setRuleCheckComplete] = useState(false);
  const [glyphMnemonics, setGlyphMnemonics] = useState<string[]>([...glyphDefaultMnemonics]);
  const [showGlyphNames, setShowGlyphNames] = useState(true);
  const [practiceConfig, setPracticeConfig] = useState<PracticeConfig>(() => defaultPracticeConfig(gameId));
  const [nbackPreferences, setNBackPreferences] = useState<NBackPreferences>(DEFAULT_NBACK_PREFERENCES);
  const [rotationPreferences, setRotationPreferences] = useState<RotationPreferences>(DEFAULT_ROTATION_PREFERENCES);
  const [appointmentPreferences, setAppointmentPreferences] = useState<AppointmentPreferences>(DEFAULT_APPOINTMENT_PREFERENCES);
  const [focusedPractice, setFocusedPractice] = useState<FocusedPracticePreferences>(DEFAULT_FOCUSED_PRACTICE);
  const panelRef = useRef<HTMLElement>(null);
  const preparationActionFocusRef = useRef<{ action: string; run: number } | null>(null);
  const finishedRun = useRef(false);
  const phaseRef = useRef(phase);
  const onCloseRef = useRef(onClose);
  const onSwitchRef = useRef(onSwitch);
  const overlayWasOpenRef = useRef<'asset' | 'other' | null>(null);
  const reviewReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const overlayOpenRef = useRef(false);
  const visibilityPausedRef = useRef(false);
  const startRequestRef = useRef(0);
  const requestedModeRef = useRef<SessionMode>('practice');
  const game = getGame(gameId);
  const overlayOpen = switcherOpen || feedbackOpen || strategyGuideOpen || reviewOpen || readinessOpen || pendingAction !== null || visibilityPaused || assetLoadStatus !== null;
  const sessionPaused = overlayOpen;
  // 카운트다운 중에는 아직 문제를 보지 않았으므로 멈춤으로 세지 않는다.
  const pauseIsRecorded = phase === 'play' && prepCountdown === null && sessionMode === 'simulation';

  useEffect(() => () => { startRequestRef.current += 1; }, []);

  usePausableTimeout(
    () => {
      if (gameId === 'appointment' && prepCountdown === 1) {
        const active = document.activeElement;
        const action = active instanceof HTMLButtonElement && panelRef.current?.contains(active) && active.closest('.game-appointment .workspace-actions')
          ? ['workspace-switch', 'workspace-report', 'session-close'].find((name) => active.classList.contains(name))
          : undefined;
        preparationActionFocusRef.current = action ? { action, run } : null;
      }
      setPrepCountdown((value) => value === 1 ? null : (value ?? 1) - 1);
    },
    1000,
    phase === 'play' && prepCountdown !== null,
    `prep-${run}-${prepCountdown ?? 'done'}`,
    sessionPaused,
  );

  useEffect(() => {
    const pauseHiddenSession = () => {
      if (document.visibilityState === 'visible' || phaseRef.current !== 'play' || finishedRun.current) return;
      setVisibilityPauseCount((value) => value + 1);
      if (overlayOpenRef.current || visibilityPausedRef.current) return;
      visibilityPausedRef.current = true;
      setVisibilityPaused(true);
    };
    document.addEventListener('visibilitychange', pauseHiddenSession);
    return () => document.removeEventListener('visibilitychange', pauseHiddenSession);
  }, []);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(FOCUSED_PRACTICE_STORAGE_KEY) ?? 'null') as Partial<FocusedPracticePreferences> | null;
      if (!saved) return;
      const potion = saved.potion;
      const normalized: FocusedPracticePreferences = {
        rps: saved.rps && ['full', 'player', 'opponent', 'mixed'].includes(saved.rps) ? saved.rps : 'full',
        path: saved.path && ['all', 'base', 'shared', 'detour', 'crossing-only', 'parallel-only', 'mixed-pairs', 'parallel-first'].includes(saved.path) ? saved.path : 'all',
        potion: {
          comboSize: potion?.comboSize === 1 || potion?.comboSize === 2 || potion?.comboSize === 3 ? potion.comboSize : 'all',
          showEvidence: typeof potion?.showEvidence === 'boolean' ? potion.showEvidence : true,
        },
        number: saved.number && ['full', 'flash', 'rules'].includes(saved.number) ? saved.number : 'full',
        count: saved.count && ['progressive', 'foundation', 'precision'].includes(saved.count) ? saved.count : 'progressive',
        mouse: saved.mouse && ['progressive', 'foundation', 'challenge'].includes(saved.mouse) ? saved.mouse : 'progressive',
      };
      // 저장된 게임별 집중 연습값을 최초 1회 복원한다.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFocusedPractice(normalized);
    } catch { /* 잘못된 설정은 검증된 기본값으로 복구한다. */ }
  }, []);

  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => { onSwitchRef.current = onSwitch; }, [onSwitch]);
  useEffect(() => { overlayOpenRef.current = overlayOpen; }, [overlayOpen]);

  const stopActiveSession = useCallback(() => {
    preparationActionFocusRef.current = null;
    visibilityPausedRef.current = false;
    setVisibilityPaused(false);
    setVisibilityPauseCount(0);
    setManualPauseCount(0);
    setPrepCountdown(null);
    setPhase('intro');
    setResult(null);
    setRun((value) => value + 1);
  }, []);

  const resumeVisibilityPause = useCallback(() => {
    visibilityPausedRef.current = false;
    setVisibilityPaused(false);
    window.requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('.game-workspace')?.focus({ preventScroll: true }));
  }, []);

  const requestClose = useCallback(() => {
    if (phaseRef.current === 'play' && !finishedRun.current) { setPendingAction('close'); return; }
    onCloseRef.current();
  }, []);

  const openGameSwitcher = useCallback(() => {
    if (phaseRef.current === 'play' && !finishedRun.current) { setPendingAction('switch'); return; }
    setSwitcherEndedSession(false);
    setSwitcherOpen(true);
  }, []);

  const openFeedback = useCallback(() => {
    if (phaseRef.current === 'play' && !finishedRun.current) { setPendingAction('feedback'); return; }
    setFeedbackOpen(true);
  }, []);

  const confirmPendingAction = useCallback(() => {
    const action = pendingAction;
    if (!action) return;
    if (phaseRef.current === 'play' && !finishedRun.current) stopActiveSession();
    setPendingAction(null);
    if (action === 'close') { onCloseRef.current(); return; }
    if (action === 'switch') { setSwitcherEndedSession(true); setSwitcherOpen(true); }
    if (action === 'feedback') setFeedbackOpen(true);
  }, [pendingAction, stopActiveSession]);

  useEffect(() => {
    const releaseScrollLock = lockDocumentScroll();
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = panelRef.current?.parentElement;
    const siblings = backdrop?.parentElement ? Array.from(backdrop.parentElement.children).filter((element) => element !== backdrop) as HTMLElement[] : [];
    const siblingState = siblings.map((element) => ({ element, inert: element.inert, ariaHidden: element.getAttribute('aria-hidden') }));
    siblings.forEach((element) => { element.inert = true; element.setAttribute('aria-hidden', 'true'); });
    const focusable = () => Array.from(panelRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])') ?? []).filter((element) => element.offsetParent !== null && !element.closest('[inert]'));
    const onKey = (event: KeyboardEvent) => {
      if (overlayOpenRef.current) return;
      if (event.key === 'Escape') { if (!event.repeat) requestClose(); return; }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) { event.preventDefault(); panelRef.current?.focus(); return; }
      const first = items[0]; const last = items.at(-1)!;
      if (!items.includes(document.activeElement as HTMLElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    const focusFrame = window.requestAnimationFrame(() => { if (!overlayOpenRef.current) (focusable()[0] ?? panelRef.current)?.focus(); });
    return () => {
      window.cancelAnimationFrame(focusFrame);
      releaseScrollLock();
      window.removeEventListener('keydown', onKey);
      siblingState.forEach(({ element, inert, ariaHidden }) => { element.inert = inert; if (ariaHidden === null) element.removeAttribute('aria-hidden'); else element.setAttribute('aria-hidden', ariaHidden); });
      previousFocus?.focus();
    };
  }, [requestClose]);

  useEffect(() => {
    panelRef.current?.scrollTo({ top: 0 });
    panelRef.current?.querySelector<HTMLElement>('.stage-intro')?.scrollTo({ top: 0 });
    const focusFrame = window.requestAnimationFrame(() => {
      if (phase === 'intro' && !overlayOpenRef.current) {
        const preset = panelRef.current?.querySelector<HTMLElement>('.simulation-preset');
        preset?.scrollIntoView({ block: 'start' });
        preset?.focus({ preventScroll: true });
      }
      if (phase === 'play' && prepCountdown === null) {
        const workspace = panelRef.current?.querySelector<HTMLElement>('.game-workspace');
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const preparationAction = preparationActionFocusRef.current;
        preparationActionFocusRef.current = null;
        if (gameId === 'appointment' && overlayOpenRef.current) return;
        if (gameId === 'appointment' && preparationAction?.run === run && workspace &&
          (!active || active === document.body || workspace.contains(active)) && !active?.closest('.workspace-actions')) {
          const target = workspace.querySelector<HTMLButtonElement>(`.workspace-actions > button.${preparationAction.action}`);
          if (target?.isConnected && target.offsetParent !== null && !target.closest('[inert]')) {
            target.focus({ preventScroll: true });
            return;
          }
        }
        if (workspace && (!active || !workspace.contains(active) || active === workspace)) workspace.focus();
      }
      if (phase === 'result') {
        const resultPanel = panelRef.current?.querySelector<HTMLElement>('.stage-result');
        if (resultPanel && !resultPanel.contains(document.activeElement)) resultPanel.focus();
      }
    });
    return () => window.cancelAnimationFrame(focusFrame);
  }, [gameId, phase, prepCountdown, run]);

  useEffect(() => {
    const compactLayout = window.matchMedia('(max-width: 620px)');
    const resetChangedScrollContainer = () => {
      panelRef.current?.scrollTo({ top: 0 });
      panelRef.current?.querySelector<HTMLElement>('.stage-intro')?.scrollTo({ top: 0 });
    };
    compactLayout.addEventListener('change', resetChangedScrollContainer);
    return () => compactLayout.removeEventListener('change', resetChangedScrollContainer);
  }, []);

  useEffect(() => {
    const previousOverlay = overlayWasOpenRef.current;
    overlayWasOpenRef.current = overlayOpen ? (assetLoadStatus !== null ? 'asset' : 'other') : null;
    if (!previousOverlay || overlayOpen) return;
    const focusFrame = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      const reviewOpener = reviewReturnFocusRef.current;
      reviewReturnFocusRef.current = null;
      if (phaseRef.current === 'play') {
        const workspace = panel?.querySelector<HTMLElement>('.game-workspace');
        if (workspace) {
          const active = document.activeElement;
          // Preserve a preparation header action chosen before the queued asset return runs.
          if (previousOverlay === 'asset' && workspace.matches('.game-appointment') && workspace.querySelector('.game-preparation') &&
            active instanceof HTMLButtonElement && workspace.contains(active) && active.matches('.workspace-actions > button[data-game-shortcut-ignore]') &&
            active.isConnected && active.offsetParent !== null && !active.closest('[inert]')) return;
          workspace.focus({ preventScroll: true });
          return;
        }
      }
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (phaseRef.current === 'result' && reviewOpener?.isConnected && !reviewOpener.closest('[inert]')) { reviewOpener.focus({ preventScroll: true }); return; }
      if (panel && active && panel.contains(active) && active !== panel && !active.closest('[inert]')) return;
      const fallback = Array.from(panel?.querySelectorAll<HTMLElement>('.stage-content button:not(:disabled), .stage-content a[href], .stage-content summary, .stage-content [tabindex]:not([tabindex="-1"])') ?? []).find((element) => element.offsetParent !== null && !element.closest('[inert]'));
      (fallback ?? panel)?.focus();
    });
    return () => window.cancelAnimationFrame(focusFrame);
  }, [assetLoadStatus, overlayOpen]);

  useEffect(() => {
    if (phase !== 'play' || finishedRun.current) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [phase]);

  useEffect(() => {
    if (gameId !== 'nback') return;
    try {
      const saved = JSON.parse(window.localStorage.getItem(GLYPH_NAME_STORAGE_KEY) ?? 'null') as unknown;
      if (Array.isArray(saved) && saved.length === glyphDefaultMnemonics.length) {
        const normalized = normalizeGlyphMnemonics(saved, glyphDefaultMnemonics);
        // 로컬 설정을 최초 1회 복원한다.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setGlyphMnemonics(normalized);
      }
    } catch { /* 손상된 암기명은 기본 이름으로 복구하고 다른 설정은 계속 읽는다. */ }
    try {
      const savedVisibility = window.localStorage.getItem(GLYPH_VISIBILITY_STORAGE_KEY);
      if (savedVisibility === 'false') setShowGlyphNames(false);
    } catch { /* 표시 설정 접근이 막혀도 나머지 N-back 설정은 계속 읽는다. */ }
    try {
      const savedPreferences = JSON.parse(window.localStorage.getItem(NBACK_PREFERENCES_STORAGE_KEY) ?? 'null') as Partial<NBackPreferences> | null;
      if (savedPreferences) {
        const task = savedPreferences.task === 'n23' ? 'n23' : 'n2';
        const group = savedPreferences.group === null || (Number.isInteger(savedPreferences.group) && Number(savedPreferences.group) >= 0 && Number(savedPreferences.group) < NBACK_GROUP_COUNT)
          ? savedPreferences.group ?? null
          : null;
        const progression = savedPreferences.progression === 'fast' ? 'fast' : 'fixed';
        // 저장된 도형 순서 연습값을 최초 1회 복원한다.
        setNBackPreferences({ task, group, progression });
      }
    } catch { /* 잘못된 N-back 설정만 사용자 기본값으로 복구한다. */ }
  }, [gameId]);

  useEffect(() => {
    if (gameId !== 'rotation') return;
    try {
      const saved = JSON.parse(window.localStorage.getItem(ROTATION_PREFERENCES_STORAGE_KEY) ?? 'null') as Partial<RotationPreferences> | null;
      if (!saved) return;
      const contentMode = saved.contentMode && ['letters', 'tiles', 'mixed'].includes(saved.contentMode) ? saved.contentMode : DEFAULT_ROTATION_PREFERENCES.contentMode;
      const selectedLetters = Array.isArray(saved.selectedLetters)
        ? canonicalRotationLetters(saved.selectedLetters)
        : [...ROTATION_LETTERS];
      const selectedTransforms = Array.isArray(saved.selectedTransforms)
        ? canonicalRotationTransformIds(saved.selectedTransforms)
        : [...ROTATION_TRANSFORM_IDS];
      // 저장된 도형 회전 연습값을 최초 1회 복원한다.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRotationPreferences({
        contentMode,
        selectedLetters: selectedLetters.length ? selectedLetters : [...ROTATION_LETTERS],
        selectedTransforms: selectedTransforms.length ? selectedTransforms : [...ROTATION_TRANSFORM_IDS],
        showPreview: typeof saved.showPreview === 'boolean' ? saved.showPreview : DEFAULT_ROTATION_PREFERENCES.showPreview,
      });
    } catch { /* 잘못된 설정은 검증된 기본값으로 복구한다. */ }
  }, [gameId]);

  useEffect(() => {
    if (gameId !== 'appointment') return;
    try {
      const saved = JSON.parse(window.localStorage.getItem(APPOINTMENT_PREFERENCES_STORAGE_KEY) ?? 'null') as Partial<AppointmentPreferences> | null;
      const selectedRounds = Array.isArray(saved?.selectedRounds)
        ? APPOINTMENT_KIND_ORDER.filter((kind) => saved.selectedRounds?.includes(kind))
        : [];
      if (selectedRounds.length) {
        // 저장된 약속 정하기 라운드 선택을 최초 1회 복원한다.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setAppointmentPreferences({ selectedRounds });
      }
    } catch { /* 잘못된 설정은 네 라운드 전체 선택으로 복구한다. */ }
  }, [gameId]);

  useEffect(() => {
    try {
      const all = JSON.parse(window.localStorage.getItem(PRACTICE_CONFIG_STORAGE_KEY) ?? '{}') as Record<string, Partial<PracticeConfig>>;
      const saved = all[gameId];
      const spec = practiceSpecs[gameId];
      if (saved) {
        const defaults = defaultPracticeConfig(gameId);
        const snapToStep = (raw: unknown, minimum: number, maximum: number, step: number, fallback: number) => {
          if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
          const clamped = Math.min(maximum, Math.max(minimum, raw));
          return Math.min(maximum, Math.max(minimum, minimum + Math.round((clamped - minimum) / step) * step));
        };
        const normalized = {
          quantity: snapToStep(saved.quantity, spec.quantityMin, spec.quantityMax, spec.quantityStep, defaults.quantity),
          paceMs: snapToStep(saved.paceMs, spec.paceMin, spec.paceMax, spec.paceStep, defaults.paceMs),
        };
        // 저장된 게임별 연습값을 최초 1회 복원한다.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPracticeConfig(normalized);
      }
    } catch { /* 저장 설정이 깨졌다면 공개형식 기본값으로 계속한다. */ }
  }, [gameId]);

  useLayoutEffect(() => {
    let saved = false;
    try { saved = readStoredBooleanField(window.localStorage.getItem(PRACTICE_PACING_STORAGE_KEY), gameId); } catch { /* 저장소 접근 실패 시 시간 제한 기본값을 유지한다. */ }
    // 저장된 게임별 접근성 설정을 최초 1회 복원한다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGuidedPacing(saved);
  }, [gameId]);

  function saveGlyphMnemonics(next: string[]) {
    setGlyphMnemonics(next);
    try { window.localStorage.setItem(GLYPH_NAME_STORAGE_KEY, JSON.stringify(next)); } catch { /* 저장이 막혀도 현재 세션에는 적용한다. */ }
  }

  function saveGlyphVisibility(next: boolean) {
    setShowGlyphNames(next);
    try { window.localStorage.setItem(GLYPH_VISIBILITY_STORAGE_KEY, String(next)); } catch { /* 현재 세션에는 적용한다. */ }
  }

  function savePracticeConfig(next: PracticeConfig) {
    setPracticeConfig(next);
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(PRACTICE_CONFIG_STORAGE_KEY); } catch { /* 읽기가 막혀도 새 스냅샷 저장을 시도한다. */ }
    try { window.localStorage.setItem(PRACTICE_CONFIG_STORAGE_KEY, upsertPracticeConfig(raw, gameId, next)); } catch { /* 저장이 막혀도 현재 세션에는 적용한다. */ }
  }

  function saveGuidedPacing(next: boolean) {
    setGuidedPacing(next);
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(PRACTICE_PACING_STORAGE_KEY); } catch { /* 읽기가 막혀도 현재 게임 설정 저장을 시도한다. */ }
    try { window.localStorage.setItem(PRACTICE_PACING_STORAGE_KEY, upsertStoredObjectField(raw, gameId, next)); } catch { /* 저장이 막혀도 현재 세션에는 적용한다. */ }
  }

  function saveNBackPreferences(next: NBackPreferences) {
    setNBackPreferences(next);
    try { window.localStorage.setItem(NBACK_PREFERENCES_STORAGE_KEY, JSON.stringify(next)); } catch { /* 현재 세션에는 적용한다. */ }
  }

  function saveRotationPreferences(next: RotationPreferences) {
    const selectedLetters = canonicalRotationLetters(next.selectedLetters);
    const selectedTransforms = canonicalRotationTransformIds(next.selectedTransforms);
    const normalized = {
      ...next,
      selectedLetters: selectedLetters.length ? selectedLetters : [...ROTATION_LETTERS],
      selectedTransforms: selectedTransforms.length ? selectedTransforms : [...ROTATION_TRANSFORM_IDS],
    };
    setRotationPreferences(normalized);
    try { window.localStorage.setItem(ROTATION_PREFERENCES_STORAGE_KEY, JSON.stringify(normalized)); } catch { /* 현재 세션에는 적용한다. */ }
  }

  function saveAppointmentPreferences(next: AppointmentPreferences) {
    const selectedRounds = APPOINTMENT_KIND_ORDER.filter((kind) => next.selectedRounds.includes(kind));
    if (!selectedRounds.length) return;
    const normalized = { selectedRounds };
    setAppointmentPreferences(normalized);
    try { window.localStorage.setItem(APPOINTMENT_PREFERENCES_STORAGE_KEY, JSON.stringify(normalized)); } catch { /* 현재 세션에는 적용한다. */ }
  }

  function saveFocusedPractice(next: FocusedPracticePreferences) {
    setFocusedPractice(next);
    const key = gameId as keyof FocusedPracticePreferences;
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(FOCUSED_PRACTICE_STORAGE_KEY); } catch { /* 읽기가 막혀도 현재 게임 설정 저장을 시도한다. */ }
    try { window.localStorage.setItem(FOCUSED_PRACTICE_STORAGE_KEY, upsertStoredObjectField(raw, key, next[key])); } catch { /* 현재 세션에는 적용한다. */ }
  }

  function finish(raw: RawResult) {
    if (finishedRun.current) return;
    finishedRun.current = true;
    const activeSessionConfig = sessionMode === 'practice' ? practiceConfig : simulationConfig(gameId);
    const practiceDetail: Record<string, string | number> = {
      quantity: activeSessionConfig.quantity,
      paceMs: activeSessionConfig.paceMs,
      ...(sessionMode === 'simulation' ? { simulationPresetVersion: SIMULATION_PRESET_VERSION } : {}),
    };
    const rawPreviewUsed = raw.detail?.previewUsed;
    const rotationDetail: Record<string, string | number> = gameId === 'rotation'
      ? sessionMode === 'simulation'
        ? { rotationContent: '알파벳 → 격자 도형', rotationLetters: '전체', rotationTargets: '전체 15유형', rotationTargetIds: 'simulation-all', previewUsed: '숨김' }
        : {
            rotationContent: rotationPreferences.contentMode,
            rotationLetters: rotationPreferences.contentMode === 'tiles' ? 'N/A' : ROTATION_LETTERS.filter((letter) => rotationPreferences.selectedLetters.includes(letter)).join(''),
            rotationTargets: `${rotationPreferences.selectedTransforms.length}/15유형`,
            rotationTargetIds: ROTATION_TRANSFORM_IDS.filter((id) => rotationPreferences.selectedTransforms.includes(id)).join(','),
            previewUsed: typeof rawPreviewUsed === 'string' ? rawPreviewUsed : rotationPreferences.showPreview ? '사용' : '숨김',
          }
      : {};
    const appointmentDetail: Record<string, string | number> = gameId === 'appointment' ? { appointmentRounds: sessionMode === 'simulation' ? '2023 공개 영상형 · 1→2→3→4 · 각 10문항' : appointmentPreferences.selectedRounds.map((kind) => APPOINTMENT_ROUNDS.find((round) => round.kind === kind)?.number).join('→') } : {};
    const guidedPacingDetail: Record<string, string | number> = sessionMode === 'practice'
      ? { guidedPacing: guidedPacing ? '제한시간 없음' : '설정 제한시간 적용' }
      : {};
    const focusDetail: Record<string, string | number> = sessionMode === 'practice' && gameId in focusedPractice
      ? gameId === 'potion'
        ? { practiceFocus: focusedPractice.potion.comboSize === 'all' ? '전체 14개 조합' : `재료 ${focusedPractice.potion.comboSize}개 조합`, evidenceHint: focusedPractice.potion.showEvidence ? '답한 뒤 표시' : '숨김' }
        : { practiceFocus: focusedPractice[gameId as keyof Omit<FocusedPracticePreferences, 'potion'>] as string }
      : {};
    const rawNBackGroup = raw.detail?.nbackGroup;
    const nbackDetail: Record<string, string | number> = gameId === 'nback' ? {
      nbackTask: sessionMode === 'simulation' ? '2-back → 2·3-back' : nbackPreferences.task,
      nbackGroup: typeof rawNBackGroup === 'number' || typeof rawNBackGroup === 'string' ? rawNBackGroup : nbackPreferences.group === null ? '자동 선택' : nbackPreferences.group + 1,
      nbackGroupSetting: sessionMode === 'simulation' ? 'simulation-preset' : nbackPreferences.group === null ? 'auto' : `fixed-${nbackPreferences.group}`,
      nbackProgression: sessionMode === 'simulation' ? '고정' : nbackPreferences.progression,
    } : {};
    const rawNBackNameLabels = raw.detail?.nbackNameLabels;
    const rawNBackMnemonics = raw.detail?.nbackMnemonics;
    const nbackAssistanceDetail: Record<string, string | number> = gameId === 'nback' && sessionMode === 'practice'
      ? {
          nbackNameLabels: typeof rawNBackNameLabels === 'string' ? rawNBackNameLabels : showGlyphNames ? '표시' : '숨김',
          nbackMnemonics: typeof rawNBackMnemonics === 'string' ? rawNBackMnemonics : showGlyphNames ? glyphMnemonics.join('·') : '숨김',
        }
      : {};
    const visibilityDetail: Record<string, string | number> = visibilityPauseCount > 0
      ? { visibilityPauses: visibilityPauseCount, comparisonStatus: manualPauseCount > 0 ? '탭 이탈·일시 정지로 참고용' : '탭 이탈로 참고용' }
      : { visibilityPauses: 0, ...(manualPauseCount > 0 ? { comparisonStatus: '일시 정지로 참고용' } : {}) };
    const manualPauseDetail: Record<string, string | number> = sessionMode === 'simulation' ? { manualPauses: manualPauseCount } : {};
    const completed: SessionResult = { ...raw, detail: { ...raw.detail, ...practiceDetail, ...rotationDetail, ...appointmentDetail, ...guidedPacingDetail, ...focusDetail, ...nbackDetail, ...nbackAssistanceDetail, ...visibilityDetail, ...manualPauseDetail, accessibilityProfile: currentAccessibilityProfile(), ruleCheckStatus: ruleCheckComplete ? '완료' : '미완료', sessionMode: sessionMode === 'practice' ? '연습 모드' : '실전형 연습' }, id: newSessionResultId(gameId), completedAt: new Date().toISOString() };
    visibilityPausedRef.current = false;
    setVisibilityPaused(false);
    setResult(completed);
    setPhase('result');
    let saved = false;
    const persistResult = () => {
      if (saved) return;
      saved = true;
      window.removeEventListener('pagehide', persistResult);
      try {
        setSaveNotice(onSave(completed));
      } catch {
        setSaveNotice('결과 저장 중 오류가 발생했지만 이번 결과 화면은 유지합니다.');
      }
    };
    window.addEventListener('pagehide', persistResult, { once: true });
    const fallback = window.setTimeout(persistResult, 500);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.clearTimeout(fallback);
        window.setTimeout(persistResult, 0);
      });
    });
    try { onComplete?.(); } catch { /* 훈련 진행 알림 오류가 기존 결과 저장 예약을 막지 않게 한다. */ }
  }

  function restart(nextMode: SessionMode = sessionMode) {
    void startSession(nextMode);
  }

  async function startSession(nextMode: SessionMode = sessionMode) {
    const request = ++startRequestRef.current;
    requestedModeRef.current = nextMode;
    if (gameId === 'appointment' && (nextMode === 'simulation' || appointmentPreferences.selectedRounds.includes('food'))) {
      if (!appointmentFoodAtlas?.complete || appointmentFoodAtlas.naturalWidth === 0) setAssetLoadStatus('loading');
      const loaded = await preloadAppointmentFoodAtlas();
      if (startRequestRef.current !== request) return;
      if (!loaded) { setAssetLoadStatus('error'); return; }
    }
    setAssetLoadStatus(null);
    const startsHidden = document.visibilityState === 'hidden';
    visibilityPausedRef.current = startsHidden;
    setVisibilityPaused(startsHidden);
    setVisibilityPauseCount(startsHidden ? 1 : 0);
    setManualPauseCount(0);
    finishedRun.current = false;
    setSaveNotice('');
    setResult(null);
    setSessionMode(nextMode);
    setRun((value) => value + 1);
    setPrepCountdown(gameId === 'nback' ? null : 3);
    setPhase('play');
  }

  function cancelPendingStart() {
    startRequestRef.current += 1;
    setAssetLoadStatus(null);
  }

  const selectedAppointmentRounds = APPOINTMENT_ROUNDS.filter((round) => appointmentPreferences.selectedRounds.includes(round.kind));
  const appointmentPracticeSummary = `선택: ${selectedAppointmentRounds.map((round) => round.kind === 'bus' ? round.label : round.shortLabel).join(' · ')} · 총 ${selectedAppointmentRounds.length * practiceConfig.quantity}문항`;

  function focusPracticeSettings() {
    const selector = sessionMode === 'simulation'
      ? '.simulation-preset'
      : gameId === 'appointment'
        ? '.appointment-practice-options'
        : '.session-settings';
    const target = panelRef.current?.querySelector<HTMLElement>(selector);
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }

  return (
    <div className="stage-backdrop" role="presentation">
      <section ref={panelRef} className="stage-panel" data-game={gameId} role={overlayOpen ? undefined : 'dialog'} aria-modal={overlayOpen ? undefined : true} aria-label={overlayOpen ? undefined : `${game.title} ${sessionMode === 'practice' ? '연습' : '실전형 연습'}`} tabIndex={-1}>
        <div className="stage-content" inert={overlayOpen ? true : undefined} aria-hidden={overlayOpen ? true : undefined}>
        {phase === 'intro' && (
          <>
            <div className="stage-intro-toolbar"><div><button className="stage-tool-switch" type="button" aria-label="게임 바꾸기" onClick={openGameSwitcher}>게임 바꾸기</button><button className="stage-tool-guide" type="button" aria-label={`${game.title} 공략 보기`} onClick={() => setStrategyGuideOpen(true)}>공략 보기</button><button className="stage-tool-ready" type="button" aria-label="응시 준비센터 열기" onClick={(event) => { event.currentTarget.focus({ preventScroll: true }); setReadinessOpen(true); }}>준비 점검</button><button className="stage-tool-report" type="button" aria-label="문제 신고" onClick={openFeedback}>문제 신고</button></div><button className="stage-close session-close" aria-label={`${sessionMode === 'practice' ? '연습' : '실전형 연습'} 닫기`} onClick={requestClose}>×</button></div>
            <div className="stage-intro">
              <div className="intro-heading">
                <div><p>{game.no} · {game.skill}</p><h2>{game.title}</h2><span>{game.rounds}</span></div>
              </div>
              <button className="intro-settings-shortcut" type="button" onClick={focusPracticeSettings}>
                <span><b>내 연습 설정 바로가기</b><small>{gameId === 'appointment' && sessionMode === 'practice' ? appointmentPracticeSummary : sessionMode === 'practice' ? '분량·속도·세부 훈련 설정 확인' : '현재 게임의 실전형 고정 설정 확인'}</small></span>
                <em>설정 확인 <i aria-hidden="true">↓</i></em>
              </button>
              <ol className="intro-flow" aria-label="시작 전 확인 순서">
                <li><span>1</span><div><b>과제 이해</b><small>목표·조작 확인</small></div></li>
                <li><span>2</span><div><b>무점수 예제</b><small>규칙 2문항 확인</small></div></li>
                <li><span>3</span><div><b>방식 선택</b><small>맞춤 또는 실전형</small></div></li>
                <li><span>4</span><div><b>훈련 시작</b><small>결과·복습 저장</small></div></li>
              </ol>
              <div className={`intro-config-grid ${gameId === 'nback' ? 'has-nback-map' : ''}`.trim()}>
                <div className="intro-config-main">
                  <section className="intro-rule" aria-labelledby={`${gameId}-task-goal`}>
                    <div className="intro-rule-head"><b id={`${gameId}-task-goal`}>과제 목표</b><span>공개 구조 기반</span></div>
                    <p>{game.rule}</p>
                    {introRuleNotes[gameId] && <p className="intro-rule-note">{introRuleNotes[gameId]}</p>}
                    <dl className="intro-task-brief">
                      <div><dt>응답 방식</dt><dd>{game.input}</dd></div>
                      <div><dt>진행 순서</dt><dd>{game.rounds}</dd></div>
                      <div><dt>연습 기준</dt><dd>{game.focus}</dd></div>
                    </dl>
                  </section>
                  <details className="intro-details">
                    <summary>공개 근거와 시간 보기</summary>
                    <dl className="stage-meta">
                      <div><dt>공개 시간 자료</dt><dd>{game.time}</dd></div>
                      <div><dt>규칙 근거</dt><dd>2023 개발사 공개 해설</dd></div>
                      <div><dt>화면 흐름</dt><dd>2026 설명·연습 분리 구조</dd></div>
                      <div><dt>최종 기준</dt><dd>기업 초대 화면 안내</dd></div>
                    </dl>
                  </details>
                  <RuleCheck gameId={gameId} onCompletionChange={setRuleCheckComplete} />
                  <ModeSelector mode={sessionMode} onChange={setSessionMode} />
                  {sessionMode === 'practice'
                    ? <>
                        <SessionSettings gameId={gameId} value={practiceConfig} onChange={savePracticeConfig} guidedPacing={guidedPacing} onGuidedPacingChange={saveGuidedPacing} />
                        {gameId === 'potion' && <PotionExposureNote quantity={practiceConfig.quantity} comboSize={focusedPractice.potion.comboSize} />}
                        {gameId === 'appointment' && <AppointmentPracticeOptions value={appointmentPreferences} questionsPerRound={practiceConfig.quantity} onChange={saveAppointmentPreferences} />}
                        {gameId !== 'appointment' && <details className="advanced-settings practice-advanced-settings"><summary><span><b>세부 훈련 설정</b><small>유형·힌트·난이도를 더 정교하게 조절합니다</small></span><em>설정 열기</em></summary><div className="advanced-settings-content"><FocusedPracticeOptions gameId={gameId} value={focusedPractice} onChange={saveFocusedPractice} />{gameId === 'rotation' && <RotationPracticeOptions value={rotationPreferences} onChange={saveRotationPreferences} />}{gameId === 'nback' && <NBackPracticeOptions value={nbackPreferences} onChange={saveNBackPreferences} guidedPacing={guidedPacing} />}</div></details>}
                      </>
                    : <SimulationPreset gameId={gameId} />}
                </div>
                {gameId === 'nback' && <aside className="nback-intro-column">{sessionMode === 'simulation' ? <NBackSimulationDiagram /> : <NBackIntroDiagram task={nbackPreferences.task} />}</aside>}
              </div>
              {gameId === 'nback' && sessionMode === 'practice' && <details className="advanced-settings"><summary><span><b>도형 이름표 설정</b><small>한 글자 암기명 15개와 표시 여부</small></span><em>설정 열기</em></summary><GlyphNameLegend names={glyphMnemonics} onChange={saveGlyphMnemonics} showDuringPlay={showGlyphNames} onShowDuringPlayChange={saveGlyphVisibility} /></details>}
              <aside className="intro-evidence-boundary" aria-label="공식 자료와 독립 훈련의 경계"><b>{sessionMode === 'practice' ? '맞춤 연습' : '독립 실전형 프리셋'}</b><p>{sessionMode === 'practice' ? '공개된 과제 목표와 조작을 익히는 모드입니다. 분량·속도·힌트는 이 앱의 연습 설정입니다.' : '2023 개발사 공개 레거시 흐름을 바탕으로 재구성했습니다. 비공개 문항·타이밍·채점식과 동일함을 뜻하지 않습니다.'} 실제 응시에서는 기업 초대 화면을 우선하세요.</p></aside>
            </div>
            <div className="intro-actions">
              <a href={`https://www.jobda.im/info/${officialInfo[gameId]}`} target="_blank" rel="noreferrer"><span>공식 공개 해설</span><small>2023 레거시 ↗</small></a>
              <div className="intro-start-options" aria-label="시작 방식 바로 선택">
                <button className={`stage-start stage-start-practice ${sessionMode === 'practice' ? 'is-selected' : ''}`.trim()} type="button" onPointerEnter={() => gameId === 'appointment' && appointmentPreferences.selectedRounds.includes('food') && preloadAppointmentFoodAtlas()} onFocus={() => gameId === 'appointment' && appointmentPreferences.selectedRounds.includes('food') && preloadAppointmentFoodAtlas()} onClick={() => startSession('practice')}><span>설명·연습 시작</span><small>{gameId === 'appointment' ? appointmentPracticeSummary : sessionMode === 'practice' ? '선택한 내 설정으로 시작' : '맞춤 연습으로 바로 전환'}</small></button>
                <button className={`stage-start stage-start-simulation ${sessionMode === 'simulation' ? 'is-selected' : ''}`.trim()} type="button" onPointerEnter={() => gameId === 'appointment' && preloadAppointmentFoodAtlas()} onFocus={() => gameId === 'appointment' && preloadAppointmentFoodAtlas()} onClick={() => startSession('simulation')}><span>실전형 연습 시작</span><small>{ruleCheckComplete ? '규칙 확인 완료 · 고정 프리셋' : sessionMode === 'simulation' ? '무점수 예제는 선택 사항입니다' : '실전형으로 바로 전환'}</small></button>
              </div>
            </div>
          </>
        )}
        {phase === 'play' && <GamePauseContext.Provider value={sessionPaused}><SessionModeContext.Provider value={{ mode: sessionMode, showGlyphNames }}><GuidedPacingContext.Provider value={sessionMode === 'practice' && guidedPacing}><FocusedPracticeContext.Provider value={sessionMode === 'practice' ? focusedPractice : DEFAULT_FOCUSED_PRACTICE}><StageActionsContext.Provider value={{ openGameSwitcher, openFeedback }}>{prepCountdown !== null ? <GamePreparation gameId={gameId} countdown={prepCountdown} total={gameId === 'rotation' && sessionMode === 'simulation' ? 2 : gameId === 'appointment' ? (sessionMode === 'simulation' ? APPOINTMENT_SIMULATION_TOTAL_QUESTIONS : practiceConfig.quantity * appointmentPreferences.selectedRounds.length) : (sessionMode === 'practice' ? practiceConfig : simulationConfig(gameId)).quantity} onClose={requestClose} /> : <GameRouter key={`${gameId}-${run}`} gameId={gameId} config={sessionMode === 'practice' ? practiceConfig : simulationConfig(gameId)} glyphMnemonics={glyphMnemonics} nbackPreferences={nbackPreferences} rotationPreferences={rotationPreferences} appointmentPreferences={appointmentPreferences} onRotationPreviewChange={(showPreview) => saveRotationPreferences({ ...rotationPreferences, showPreview })} onFinish={finish} onClose={requestClose} />}</StageActionsContext.Provider></FocusedPracticeContext.Provider></GuidedPacingContext.Provider></SessionModeContext.Provider></GamePauseContext.Provider>}
        {phase === 'result' && result && <ResultView result={result} mode={sessionMode} storageNotice={saveNotice} onClose={requestClose} onRestart={() => restart()} onOpenSimulationSettings={() => { setSessionMode('simulation'); stopActiveSession(); }} onOpenGuide={() => setStrategyGuideOpen(true)} onReview={(opener) => { reviewReturnFocusRef.current = opener; setReviewOpen(true); }} />}
        </div>
        {switcherOpen && <GameSwitcher currentGameId={gameId} sessionWasStopped={switcherEndedSession} onClose={() => setSwitcherOpen(false)} onSelect={(nextGameId) => { setSwitcherOpen(false); if (nextGameId !== gameId) onSwitchRef.current(nextGameId); }} />}
        {feedbackOpen && <FeedbackDialog initialGameId={gameId} sessionMode={sessionMode === 'practice' ? '연습 모드' : '실전형 연습'} nested onClose={() => setFeedbackOpen(false)} />}
        {strategyGuideOpen && <StrategyGuideDialog initialGameId={gameId} nested onClose={() => setStrategyGuideOpen(false)} />}
        {reviewOpen && result && <ReviewDialog results={[result]} initialSessionId={result.id} nested onClose={() => setReviewOpen(false)} onPracticeGame={() => { setReviewOpen(false); restart('practice'); }} />}
        {readinessOpen && <ReadinessCenter gameId={gameId} onChecked={onReadinessChecked} onClose={() => setReadinessOpen(false)} />}
        {pendingAction && <SessionActionConfirmation action={pendingAction} pauseNote={pauseIsRecorded ? '계속하면 멈춘 횟수가 결과에 남고 최고 기록 비교에서 빠집니다.' : undefined} onCancel={() => { if (pauseIsRecorded) setManualPauseCount((value) => value + 1); setPendingAction(null); }} onConfirm={confirmPendingAction} />}
        {visibilityPaused && <VisibilityPauseDialog count={visibilityPauseCount} onResume={resumeVisibilityPause} />}
        {assetLoadStatus && <AppointmentAssetDialog status={assetLoadStatus} onRetry={() => void startSession(requestedModeRef.current)} onCancel={cancelPendingStart} />}
      </section>
    </div>
  );
}

function ModeSelector({ mode, onChange }: { mode: SessionMode; onChange: (mode: SessionMode) => void }) {
  const practiceRef = useRef<HTMLButtonElement>(null);
  const simulationRef = useRef<HTMLButtonElement>(null);
  function select(next: SessionMode) {
    onChange(next);
    (next === 'practice' ? practiceRef : simulationRef).current?.focus();
  }
  function navigate(event: React.KeyboardEvent<HTMLButtonElement>) {
    let next: SessionMode;
    if (event.key === 'Home') next = 'practice';
    else if (event.key === 'End') next = 'simulation';
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = mode === 'practice' ? 'simulation' : 'practice';
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = mode === 'simulation' ? 'practice' : 'simulation';
    else return;
    event.preventDefault();
    select(next);
  }
  return (
    <section className="mode-selector" aria-label="진행 모드 선택" tabIndex={-1}>
      <div><b>진행 모드</b><small>시작 전에 연습 또는 실전형 연습을 선택하세요</small></div>
      <div className="mode-options" role="radiogroup" aria-label="진행 방식">
        <button ref={practiceRef} type="button" role="radio" aria-checked={mode === 'practice'} tabIndex={mode === 'practice' ? 0 : -1} className={mode === 'practice' ? 'active' : ''} onKeyDown={navigate} onClick={() => onChange('practice')}>
          <span>연습 모드</span><b>내 설정으로 반복</b><small>분량·속도 조절 · 이름표 · 학습 도움</small>
        </button>
        <button ref={simulationRef} type="button" role="radio" aria-checked={mode === 'simulation'} tabIndex={mode === 'simulation' ? 0 : -1} className={mode === 'simulation' ? 'active' : ''} onKeyDown={navigate} onClick={() => onChange('simulation')}>
          <span>실전형 연습</span><b>고정 설정으로 집중</b><small>앱 자체 고정값 · 도움 표시 최소화</small>
        </button>
      </div>
    </section>
  );
}

function PotionExposureNote({ quantity, comboSize }: { quantity: number; comboSize: PotionPracticePreferences['comboSize'] }) {
  const { recipes, perRecipe, tooFew } = potionRecipeExposure(quantity, comboSize === 'all' ? [1, 2, 3] : [comboSize]);
  return <p className="potion-exposure-note">지금 설정이면 조합 {recipes}개가 {perRecipe}번 정도씩 나옵니다.{tooFew ? ' 이 정도로는 직전 결과만 따라가도 점수가 높게 나와서 누적 비교 연습이 잘 안 됩니다. 시행 수를 늘리거나 세부 훈련 설정에서 재료 1개 조합을 골라 보세요.' : ''}</p>;
}

type FocusOption = { value: string; label: string; description: string };
const focusedOptionSets: Partial<Record<GameId, { title: string; description: string; options: FocusOption[] }>> = {
  rps: {
    title: '연습할 라운드', description: '2023 공개 순서의 1→2→3라운드 전체 흐름 또는 취약 관점만 반복합니다.',
    options: [
      { value: 'full', label: '전체 흐름', description: '내 패 → 상대 패 → 관점 혼합' },
      { value: 'player', label: '1R · 내 패', description: '내가 낼 패만 반복' },
      { value: 'opponent', label: '2R · 상대 패', description: '상대가 낼 패만 반복' },
      { value: 'mixed', label: '3R · 혼합', description: '물음표 위치가 섞여 나옴' },
    ],
  },
  path: {
    title: '길 만들기 집중 유형', description: 'T(목표 울타리)와 B(각 경로 기본값), 교차·평행 조합을 기준으로 골라 연습합니다.',
    options: [
      { value: 'all', label: '전체 혼합', description: '모든 T/B·경로 조합' },
      { value: 'base', label: '기본형 · T=B', description: '기본 울타리 수 그대로' },
      { value: 'shared', label: '공유형 · T<B', description: '한 울타리를 여러 경로가 공유' },
      { value: 'detour', label: '우회형 · T>B', description: '간섭을 피해 추가 우회' },
      { value: 'crossing-only', label: '교차쌍 집중', description: '쌍마다 기본 1회전' },
      { value: 'parallel-only', label: '평행쌍 집중', description: '쌍마다 기본 2회전' },
      { value: 'mixed-pairs', label: '교차+평행', description: '두 관계가 섞인 복합판' },
      { value: 'parallel-first', label: '평행 먼저', description: 'T>B라 평행 경로부터 고정하는 꼬인 판' },
    ],
  },
  potion: {
    title: '레시피 범위', description: '재료 수별 조합을 먼저 익힌 뒤 전체 14개 조합으로 확장합니다.',
    options: [
      { value: 'all', label: '전체 14개', description: '1·2·3개 재료 조합' },
      { value: '1', label: '재료 1개', description: '4개 레시피 집중' },
      { value: '2', label: '재료 2개', description: '6개 레시피 집중' },
      { value: '3', label: '재료 3개', description: '4개 레시피 집중' },
    ],
  },
  number: {
    title: '연습할 라운드', description: '점등 반응과 예외 규칙을 따로 익히거나 2023 공개 순서대로 이어갑니다.',
    options: [
      { value: 'full', label: '전체 흐름', description: '점등 숫자 → 예외 순서' },
      { value: 'flash', label: '1R · 점등', description: '배열이 바뀌는 판에서 반응' },
      { value: 'rules', label: '2R · 규칙', description: '건너뛰기·두 번 누르기' },
    ],
  },
  count: {
    title: '개수 차이', description: '큰 차이부터 익히거나 비슷한 개수만 집중 비교합니다.',
    options: [
      { value: 'progressive', label: '점진 상승', description: '명확한 차이 → 근소한 차이' },
      { value: 'foundation', label: '기초', description: '큰 차이, 적은 개수' },
      { value: 'precision', label: '정밀', description: '2~4개 차이 집중' },
    ],
  },
  mouse: {
    title: '기억 부하', description: '생쥐·고양이 수를 선택해 위치 기억과 확신도 고르기를 함께 연습합니다.',
    options: [
      { value: 'progressive', label: '점진 상승', description: '6개에서 10개까지 증가' },
      { value: 'foundation', label: '기초', description: '6~7개 위치' },
      { value: 'challenge', label: '고부하', description: '9~10개 위치' },
    ],
  },
};

function FocusedPracticeOptions({ gameId, value, onChange }: { gameId: GameId; value: FocusedPracticePreferences; onChange: (value: FocusedPracticePreferences) => void }) {
  const definition = focusedOptionSets[gameId];
  if (!definition) return null;
  const options = definition.options;
  const selected = gameId === 'potion' ? String(value.potion.comboSize) : String(value[gameId as keyof Omit<FocusedPracticePreferences, 'potion'>]);
  function select(next: string) {
    if (gameId === 'potion') {
      const comboSize = next === 'all' ? 'all' : Number(next) as PotionComboSize;
      onChange({ ...value, potion: { ...value.potion, comboSize } });
      return;
    }
    if (gameId === 'rps') onChange({ ...value, rps: next as RpsFocus });
    if (gameId === 'path') onChange({ ...value, path: next as PathFocus });
    if (gameId === 'number') onChange({ ...value, number: next as NumberFocus });
    if (gameId === 'count') onChange({ ...value, count: next as CountFocus });
    if (gameId === 'mouse') onChange({ ...value, mouse: next as MouseLoad });
  }
  function navigateOption(event: ReactKeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    const lastIndex = options.length - 1;
    let nextIndex = currentIndex;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = lastIndex;
    else return;
    event.preventDefault();
    select(options[nextIndex].value);
    const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    window.requestAnimationFrame(() => buttons?.[nextIndex]?.focus());
  }
  return (
    <section className="focused-practice-options" aria-labelledby={`${gameId}-focus-title`}>
      <header><div><b id={`${gameId}-focus-title`}>{definition.title}</b><small>{definition.description}</small></div><button type="button" onClick={() => onChange({ ...value, [gameId]: DEFAULT_FOCUSED_PRACTICE[gameId as keyof FocusedPracticePreferences] })}>기본값</button></header>
      <div className="focused-practice-grid" role="radiogroup" aria-label={definition.title}>
        {options.map((option, index) => <button type="button" role="radio" aria-checked={selected === option.value} tabIndex={selected === option.value ? 0 : -1} className={selected === option.value ? 'active' : ''} key={option.value} onClick={() => select(option.value)} onKeyDown={(event) => navigateOption(event, index)}><b>{option.label}</b><small>{option.description}</small></button>)}
      </div>
      {gameId === 'path' && <div className="path-focus-formula" aria-label="길 만들기 유형 계산법"><span><b>T = B</b><small>기본형</small></span><span><b>T &lt; B</b><small>공유형</small></span><span><b>T &gt; B</b><small>우회형</small></span><p><b>B 계산</b> 교차쌍 × 1 + 평행쌍 × 2 · 직진쌍 × 0</p><p><b>조작 수</b> 공개 화면에는 클릭 가능 횟수가 있지만 정확한 차감·복원 규칙은 확인되지 않아, 이 도구는 제한 대신 실제 조작 수와 더 누른 횟수를 기록합니다. JOBDA 공식 글은 울타리와 클릭 횟수를 모두 최소로 쓰라고 안내합니다. <a href="https://www.jobda.im/info/406" target="_blank" rel="noreferrer">공식 글 보기 ↗</a></p></div>}
      {gameId === 'path' && <details className="path-type-index"><summary><span><b>12개 대표 조합표</b><small>비공식 개인 공략의 유형을 독립 훈련용으로 정리</small></span><i aria-hidden="true" /></summary><div>
        <section><b>기본 · T=B</b><p><span>C3 · T3</span><span>P2 · T4</span><span>C1P2 · T5</span><span>C2P1 · T4</span></p></section>
        <section><b>공유 · T&lt;B</b><p><span>C2P1 · T2</span><span>C2P1 · T3</span><span>P3 · T5</span><span>C1P2 · T3</span></p></section>
        <section><b>추가 · T&gt;B</b><p><span>C2 · T3</span><span>P2 · T5</span></p></section>
        <section><b>평행 먼저</b><p><span>C1P1 · T5</span><span>C1P1 · T4</span></p></section>
        <footer><span>C=교차쌍 · P=평행쌍 · T=목표 울타리</span><a href="https://www.youtube.com/watch?v=UDYLBG__Jeg" target="_blank" rel="noreferrer">비공식 참고 영상 ↗</a></footer>
      </div></details>}
      {gameId === 'potion' && <label className="focused-practice-toggle"><span><b>누적 근거 힌트</b><small>답한 뒤에 같은 조합의 파랑·빨강 누적 횟수를 보여 줍니다. 답하기 전에는 보이지 않습니다.</small></span><input type="checkbox" checked={value.potion.showEvidence} onChange={(event) => onChange({ ...value, potion: { ...value.potion, showEvidence: event.target.checked } })} /><i aria-hidden="true" /></label>}
    </section>
  );
}

function SimulationPreset({ gameId }: { gameId: GameId }) {
  if (gameId === 'rotation') {
    return (
      <section className="simulation-preset rotation-simulation-preset" aria-label="도형 회전 실전형 연습 고정 설정" tabIndex={-1}>
        <div><span><b>실전형 흐름 고정 설정</b><small>세션 시작 후 변경할 수 없습니다</small></span><em>훈련용 6 MIN</em></div>
        <dl>
          <div><dt>1단계</dt><dd>알파벳 · 훈련용 3분</dd></div>
          <div><dt>2단계</dt><dd>4×4 격자 · 훈련용 3분</dd></div>
          <div><dt>도움 표시</dt><dd>미리보기·정답 해설 숨김 · 정오 신호 표시</dd></div>
          <div><dt>결과 확인</dt><dd>앱 훈련값 최대 1초 · 단계 종료 우선</dd></div>
        </dl>
        <p>2023 개발사 영상은 전체 약 6분, 2024 JAINWON 공개 기업자료는 4분으로 서로 다릅니다. 이 도구의 단계별 3분은 6분을 같은 길이로 나눈 독립 훈련값입니다. 문항마다 다시 주어지는 20회 조작 한도도 범위가 공개되지 않은 자체값이며, 실제 응시에서는 기업 초대 안내를 우선하세요. 단계가 끝날 때 풀고 있던 문제는 오답으로 치지 않고 미완료로 따로 적습니다.</p>
      </section>
    );
  }
  if (gameId === 'nback') {
    return (
      <section className="simulation-preset nback-simulation-preset" aria-label="도형 순서 실전형 연습 고정 설정" tabIndex={-1}>
        <div><span><b>실전형 흐름 고정 설정</b><small>세션 시작 시 5개 고정 묶음 중 하나를 고르고 두 라운드에서 유지합니다</small></span><em>훈련용 {NBACK_SIMULATION_N2_PROBLEM_COUNT + NBACK_SIMULATION_N23_PROBLEM_COUNT}문항</em></div>
        <dl>
          <div><dt>출제 도형</dt><dd>선택된 한 묶음의 3개 도형</dd></div>
          <div><dt>도형 간격</dt><dd>3초</dd></div>
          <div><dt>라운드</dt><dd>2-back {NBACK_SIMULATION_N2_PROBLEM_COUNT} → 2·3-back {NBACK_SIMULATION_N23_PROBLEM_COUNT}</dd></div>
          <div><dt>기억 준비</dt><dd>2개 → 3개 · 무채점</dd></div>
          <div><dt>도움 표시</dt><dd>이름표·정답 해설 숨김 · 정오 신호 표시</dd></div>
        </dl>
        <p>공개 개발사 영상은 5개 묶음 중 한 묶음을 사용한다고만 안내합니다. 라운드별 재추첨 근거가 없어 보수적으로 같은 묶음을 유지하며, 문항 수와 시간은 독립 훈련값입니다.</p>
      </section>
    );
  }
  if (gameId === 'appointment') {
    return (
      <section className="simulation-preset appointment-simulation-preset" aria-label="약속 정하기 실전형 연습 고정 설정" tabIndex={-1}>
        <div><span><b>2023 공개 영상형</b><small>요일 → 위치 → 메뉴 → 미탑승 버스</small></span><em>4R · 40문항</em></div>
        <dl>
          {APPOINTMENT_ROUNDS.map((round) => <div key={round.kind}><dt>{round.number}라운드</dt><dd>{round.shortLabel} · {APPOINTMENT_SIMULATION_QUESTIONS_PER_ROUND}문항</dd></div>)}
          <div><dt>메뉴 답안</dt><dd>이미지 6개 · 공개 예시 기반 자체 구성</dd></div>
          <div><dt>버스 답안</dt><dd>숫자 5개 · 친구별 2·1·2개는 공개 예시 반복값</dd></div>
          <div><dt>진행</dt><dd>자동 제시 · 정답 해설 숨김 · 정오 신호 표시</dd></div>
          <div><dt>조작</dt><dd>클릭 또는 방향키와 Enter · 숫자키 없음</dd></div>
        </dl>
        <p>공식 영상에서 확인되는 네 라운드와 라운드별 10문항을 적용합니다. 1~3라운드의 ‘후반 4개’는 절반 이후로 운용하며, 정확한 전환 문항·노출시간·응답시간은 비공개라 약 4분에 맞춘 독립 훈련값입니다. 2024 공개자료의 버스 6선지 변형과 섞지 않았습니다.</p>
      </section>
    );
  }
  const spec = practiceSpecs[gameId];
  const config = simulationConfig(gameId);
  const publicFlow = gameId === 'rps' ? '내 패 → 상대 패 → 관점 혼합'
    : gameId === 'path' ? '최소 울타리 계획 → 경로 제출'
    : gameId === 'potion' ? '4가지 재료 조합 반복 → 성공·실패와 실제 제조색 피드백'
    : gameId === 'number' ? '점등 숫자 → 건너뛰기·두 번 누르기'
    : gameId === 'count' ? '좌우 단어 개수 비교'
    : gameId === 'mouse' ? '생쥐 → 고양이 → 빨강 → 파랑'
    : '';
  const publicDuration = '2024 공개 기업자료상 4분(현행 보장 아님)';
  const publicQuantityNote = '독립 훈련값';
  return (
    <section className="simulation-preset" aria-label="실전형 연습 고정 설정" tabIndex={-1}>
      <div><span><b>실전형 연습 고정 설정</b><small>세션 시작 후 변경할 수 없습니다</small></span><em>고정</em></div>
      <dl>
        <div><dt>{spec.quantityLabel}</dt><dd>{config.quantity} · {publicQuantityNote}</dd></div>
        {gameId === 'rps' && <><div><dt>라운드별 분량</dt><dd>1R 10 → 2R 10 → 3R 10 · 독립값</dd></div><div><dt>이 연습 길이</dt><dd>답하는 속도에 따라 약 1~3분</dd></div></>}
        {gameId === 'number' && <div><dt>라운드별 분량</dt><dd>1R 6 → 2R 6 · 독립값</dd></div>}
        {gameId === 'number' && <div><dt>틀렸을 때</dt><dd>한 번 틀리면 그 문제 종료 · 독립값</dd></div>}
        {gameId === 'potion' && <div><dt>조합별 확률</dt><dd>시작할 때마다 새로 섞임 · 독립값</dd></div>}
        <div><dt>{spec.paceLabel}</dt><dd>{formatPace(config.paceMs)}</dd></div>
        <div><dt>공개 진행 순서</dt><dd>{publicFlow}</dd></div>
        <div><dt>자료상 시간</dt><dd>{publicDuration}</dd></div>
        {gameId === 'count' && <><div><dt>훈련용 응답 제한</dt><dd>{formatPace(Math.max(2500, config.paceMs * 3))}</dd></div><div><dt>이 연습 길이</dt><dd>답하는 속도에 따라 약 1분 30초~3분 30초</dd></div></>}
        {gameId === 'mouse' && <><div><dt>색별 판단</dt><dd>{config.quantity * 2}회 · 라운드마다 빨강·파랑 각 1회</dd></div><div><dt>훈련용 중간 제시</dt><dd>빈칸 {MOUSE_BLANK_MS / 1000}초 · 고양이 {MOUSE_CATS_MS / 1000}초 · 색 {MOUSE_HIGHLIGHT_MS / 1000}초</dd></div><div><dt>훈련용 응답 제한</dt><dd>색마다 {formatPace(Math.max(4000, config.paceMs * 4))}</dd></div></>}
        <div><dt>도움 표시</dt><dd>{gameId === 'potion' ? '해설 숨김 · 학습에 필요한 제조 결과 표시' : '해설 숨김 · 정오 신호 표시'}</dd></div>
      </dl>
      {gameId === 'count' && <p>화면 낭독기를 쓰신다면 1초 안에 단어를 다 듣기 어렵습니다. 연습 모드에서 ‘시간 제한 없이 연습’을 켜고 풀어 주세요.</p>}
      {gameId === 'path' && <p>2023 개발사 영상은 경로가 맞더라도 목표보다 많은 울타리를 쓰면 감점된다고 설명합니다. 비공개 감점식은 흉내 내지 않고 경로 성공과 목표 울타리 일치를 별도 기록하며, 클릭 제한 대신 전체 조작 수와 더 누른 횟수를 남깁니다. 배치를 끝냈어도 제한시간 안에 경로 확인을 눌러야 인정됩니다.</p>}
      <p>공개된 라운드·판정·조작 순서를 유지합니다. 공개 튜토리얼 화면에서 확인한 분량은 이 버전의 연습 프로필에만 적용하며 현행 기업 초대의 총문항을 보장하지 않습니다. 그 밖의 공개되지 않은 수량·시간·채점식은 독립 훈련값이며 JOBDA 공식 모의검사나 동일 문항을 뜻하지 않습니다.</p>
    </section>
  );
}

function NBackGroupPreview({ group }: { group: number | null }) {
  if (group === null) return <span className="nback-group-preview nback-random-preview" aria-hidden="true"><span>1 / 5</span></span>;
  const variants = Array.from({ length: 3 }, (_, index) => group * 3 + index);
  return <span className="nback-group-preview" aria-hidden="true">{variants.map((variant) => <CognitiveGlyph key={variant} variant={variant} size={28} color="#237b76" label={glyphShapeNames[variant]} />)}</span>;
}

function NBackGroupPicker({ value, onChange, label }: { value: number | null; onChange: (group: number | null) => void; label: string }) {
  const options = [null, ...Array.from({ length: NBACK_GROUP_COUNT }, (_, index) => index)];
  function navigate(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const group = event.currentTarget.parentElement;
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + direction + options.length) % options.length;
    onChange(options[nextIndex]);
    window.requestAnimationFrame(() => group?.querySelectorAll<HTMLButtonElement>('button')[nextIndex]?.focus());
  }
  return (
    <fieldset className="nback-group-picker">
      <legend>{label}</legend>
      <div className="rotation-mode-options nback-group-options" role="radiogroup" aria-label={label}>
        {options.map((group, index) => {
          const active = value === group;
          return <button type="button" role="radio" aria-checked={active} tabIndex={active ? 0 : -1} className={active ? 'active' : ''} key={group ?? 'random'} onKeyDown={(event) => navigate(event, index)} onClick={() => onChange(group)}><b>{group === null ? '자동 선택' : `묶음 ${group + 1}`}</b><NBackGroupPreview group={group} /><small>{group === null ? '5개 고정 묶음 중 1개' : glyphDefaultMnemonics.slice(group * 3, group * 3 + 3).join(' · ')}</small></button>;
        })}
      </div>
    </fieldset>
  );
}

function NBackPracticeOptions({ value, onChange, guidedPacing }: { value: NBackPreferences; onChange: (value: NBackPreferences) => void; guidedPacing: boolean }) {
  const tasks: NBackTask[] = ['n2', 'n23'];
  const progressions: NBackPreferences['progression'][] = ['fixed', 'fast'];
  function navigateOption<T>(event: React.KeyboardEvent<HTMLButtonElement>, index: number, options: readonly T[], select: (option: T) => void) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const group = event.currentTarget.parentElement;
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + direction + options.length) % options.length;
    select(options[nextIndex]);
    window.requestAnimationFrame(() => group?.querySelectorAll<HTMLButtonElement>('button')[nextIndex]?.focus());
  }
  return (
    <section className="rotation-practice-options nback-practice-options" aria-labelledby="nback-options-title">
      <header><div><b id="nback-options-title">도형 순서 세부 설정</b><small>난이도·도형 묶음·응답 후 진행 방식을 선택하세요</small></div><button type="button" onClick={() => onChange(DEFAULT_NBACK_PREFERENCES)}>기본값</button></header>
      <fieldset className="nback-difficulty-picker">
        <legend>난이도</legend>
        <div className="rotation-mode-options nback-difficulty-options" role="radiogroup" aria-label="도형 순서 난이도">
          <button type="button" role="radio" aria-checked={value.task === 'n2'} tabIndex={value.task === 'n2' ? 0 : -1} className={value.task === 'n2' ? 'active' : ''} onKeyDown={(event) => navigateOption(event, 0, tasks, (task) => onChange({ ...value, task }))} onClick={() => onChange({ ...value, task: 'n2' })}><b>2-back</b><small>2번째 전과 같음 / 다름</small></button>
          <button type="button" role="radio" aria-checked={value.task === 'n23'} tabIndex={value.task === 'n23' ? 0 : -1} className={value.task === 'n23' ? 'active' : ''} onKeyDown={(event) => navigateOption(event, 1, tasks, (task) => onChange({ ...value, task }))} onClick={() => onChange({ ...value, task: 'n23' })}><b>2·3-back</b><small>2번째 전 / 3번째 전 / 둘 다 다름</small></button>
        </div>
      </fieldset>
      <NBackGroupPicker value={value.group} onChange={(group) => onChange({ ...value, group })} label="출제 도형 묶음" />
      <fieldset className="nback-progression-picker" disabled={guidedPacing} aria-describedby={guidedPacing ? 'nback-progression-note' : undefined}>
        <legend>진행 방식</legend>
        <div className="rotation-mode-options nback-progression-options" role="radiogroup" aria-label="도형 순서 진행 방식">
          <button type="button" role="radio" aria-checked={value.progression === 'fixed'} tabIndex={value.progression === 'fixed' ? 0 : -1} className={value.progression === 'fixed' ? 'active' : ''} onKeyDown={(event) => navigateOption(event, 0, progressions, (progression) => onChange({ ...value, progression }))} onClick={() => onChange({ ...value, progression: 'fixed' })}><b>고정 간격</b><small>응답해도 설정한 시간이 끝난 뒤 전환</small></button>
          <button type="button" role="radio" aria-checked={value.progression === 'fast'} tabIndex={value.progression === 'fast' ? 0 : -1} className={value.progression === 'fast' ? 'active' : ''} onKeyDown={(event) => navigateOption(event, 1, progressions, (progression) => onChange({ ...value, progression }))} onClick={() => onChange({ ...value, progression: 'fast' })}><b>응답 빠른 전환</b><small>정오답과 관계없이 약 0.3초 뒤 다음 도형</small></button>
        </div>
        {guidedPacing && <p id="nback-progression-note" className="glyph-legend-note" role="status">지금은 직접 다음 도형으로 이동합니다. 자동 전환 설정은 ‘시간 제한 없이 연습’을 끄면 다시 적용됩니다.</p>}
      </fieldset>
    </section>
  );
}

function RotationPracticeOptions({ value, onChange }: { value: RotationPreferences; onChange: (value: RotationPreferences) => void }) {
  const selectedSet = new Set(value.selectedTransforms);
  function toggleLetter(letter: string) {
    const selected = value.selectedLetters.includes(letter);
    if (selected && value.selectedLetters.length === 1) return;
    onChange({ ...value, selectedLetters: selected ? value.selectedLetters.filter((item) => item !== letter) : [...value.selectedLetters, letter] });
  }
  function replaceTransforms(selectedTransforms: readonly RotationTransformId[]) {
    const normalized = ROTATION_TRANSFORM_IDS.filter((id) => selectedTransforms.includes(id));
    if (!normalized.length) return;
    onChange({ ...value, selectedTransforms: normalized });
  }
  function toggleTransform(transformId: RotationTransformId) {
    const next = selectedSet.has(transformId)
      ? value.selectedTransforms.filter((id) => id !== transformId)
      : [...value.selectedTransforms, transformId];
    replaceTransforms(next);
  }
  function toggleTransformGroup(groupId: RotationTransformGroupId) {
    const groupTransforms = rotationTransformDefinitions.filter((definition) => definition.groupId === groupId).map((definition) => definition.id);
    const allSelected = groupTransforms.every((id) => selectedSet.has(id));
    replaceTransforms(allSelected ? value.selectedTransforms.filter((id) => !groupTransforms.includes(id)) : [...value.selectedTransforms, ...groupTransforms]);
  }
  function navigateMode(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? ROTATION_CONTENT_OPTIONS.length - 1 : (index + direction + ROTATION_CONTENT_OPTIONS.length) % ROTATION_CONTENT_OPTIONS.length;
    const group = event.currentTarget.parentElement;
    onChange({ ...value, contentMode: ROTATION_CONTENT_OPTIONS[nextIndex].id });
    window.requestAnimationFrame(() => group?.querySelectorAll<HTMLButtonElement>('button')[nextIndex]?.focus());
  }
  return (
    <section className="rotation-practice-options" aria-labelledby="rotation-options-title">
      <header><div><b id="rotation-options-title">도형 회전 연습 설정</b><small>문제 유형과 학습 보조를 선택하세요</small></div><button type="button" onClick={() => onChange(DEFAULT_ROTATION_PREFERENCES)}>기본값</button></header>
      <div className="rotation-mode-options" role="radiogroup" aria-label="도형 회전 문제 유형">
        {ROTATION_CONTENT_OPTIONS.map((item, index) => <button type="button" role="radio" aria-checked={value.contentMode === item.id} tabIndex={value.contentMode === item.id ? 0 : -1} className={value.contentMode === item.id ? 'active' : ''} key={item.id} onKeyDown={(event) => navigateMode(event, index)} onClick={() => onChange({ ...value, contentMode: item.id })}><b>{item.label}</b><small>{item.description}</small></button>)}
      </div>
      {value.contentMode !== 'tiles' && (
        <div className="rotation-letter-picker">
          <div><b>연습할 알파벳</b><small>{value.selectedLetters.length}개 선택</small></div>
          <div role="group" aria-label="연습할 알파벳 선택">{ROTATION_LETTERS.map((letter) => { const selected = value.selectedLetters.includes(letter); const lastSelected = selected && value.selectedLetters.length === 1; return <button type="button" aria-pressed={selected} disabled={lastSelected} title={lastSelected ? '알파벳을 최소 1개 선택해야 합니다.' : undefined} className={selected ? 'active' : ''} key={letter} onClick={() => toggleLetter(letter)}>{letter}</button>; })}</div>
        </div>
      )}
      <fieldset className="rotation-transform-picker">
        <legend><span><b>연습할 변환 유형</b><small>8개 훈련군 · 정확한 목표 상태 15개</small></span><em aria-live="polite">{value.selectedTransforms.length} / 15 선택</em></legend>
        <div className="rotation-transform-presets" role="group" aria-label="도형 회전 변환 빠른 선택">
          <button type="button" className={value.selectedTransforms.length === 15 ? 'active' : ''} aria-pressed={value.selectedTransforms.length === 15} onClick={() => replaceTransforms(ROTATION_TRANSFORM_IDS)}>전체 15</button>
          <button type="button" className={ROTATION_ONLY_TRANSFORMS.every((id) => selectedSet.has(id)) && value.selectedTransforms.length === ROTATION_ONLY_TRANSFORMS.length ? 'active' : ''} aria-pressed={ROTATION_ONLY_TRANSFORMS.every((id) => selectedSet.has(id)) && value.selectedTransforms.length === ROTATION_ONLY_TRANSFORMS.length} onClick={() => replaceTransforms(ROTATION_ONLY_TRANSFORMS)}>회전 7</button>
          <button type="button" className={REFLECTION_ONLY_TRANSFORMS.every((id) => selectedSet.has(id)) && value.selectedTransforms.length === REFLECTION_ONLY_TRANSFORMS.length ? 'active' : ''} aria-pressed={REFLECTION_ONLY_TRANSFORMS.every((id) => selectedSet.has(id)) && value.selectedTransforms.length === REFLECTION_ONLY_TRANSFORMS.length} onClick={() => replaceTransforms(REFLECTION_ONLY_TRANSFORMS)}>반전 8</button>
          <button type="button" className={THREE_CLICK_TRANSFORMS.every((id) => selectedSet.has(id)) && value.selectedTransforms.length === THREE_CLICK_TRANSFORMS.length ? 'active' : ''} aria-pressed={THREE_CLICK_TRANSFORMS.every((id) => selectedSet.has(id)) && value.selectedTransforms.length === THREE_CLICK_TRANSFORMS.length} onClick={() => replaceTransforms(THREE_CLICK_TRANSFORMS)}>3클릭 4</button>
        </div>
        <div className="rotation-transform-group-grid" role="group" aria-label="도형 회전 훈련군 선택">
          {rotationTransformGroups.map((group) => {
            const transforms = rotationTransformDefinitions.filter((definition) => definition.groupId === group.id);
            const selectedCount = transforms.filter((definition) => selectedSet.has(definition.id)).length;
            const allSelected = selectedCount === transforms.length;
            return (
              <button type="button" className={allSelected ? 'active' : selectedCount ? 'partial' : ''} aria-pressed={allSelected ? true : selectedCount ? 'mixed' : false} disabled={allSelected && selectedSet.size === transforms.length} title={allSelected && selectedSet.size === transforms.length ? '변환 유형을 최소 1개 선택해야 합니다.' : undefined} key={group.id} onClick={() => toggleTransformGroup(group.id)}>
                <span><b>{group.label}</b><em>{selectedCount}/{transforms.length}</em></span>
                <small>{group.description}</small>
                <i>{transforms.map((definition) => definition.compact).join(' · ')}</i>
              </button>
            );
          })}
        </div>
        <details className="rotation-transform-exact">
          <summary><span><b>15개 목표 상태 직접 선택</b><small>왼쪽·오른쪽 또는 반전 순서까지 나눠 집중 연습</small></span><i aria-hidden="true" /></summary>
          <div>
            {rotationTransformDefinitions.map((definition) => (
              <button type="button" aria-pressed={selectedSet.has(definition.id)} disabled={selectedSet.has(definition.id) && selectedSet.size === 1} title={selectedSet.has(definition.id) && selectedSet.size === 1 ? '변환 유형을 최소 1개 선택해야 합니다.' : undefined} className={selectedSet.has(definition.id) ? 'active' : ''} key={definition.id} onClick={() => toggleTransform(definition.id)}>
                <span><b>{definition.label}</b><em>{definition.sequence.length}클릭</em></span>
                <small>{definition.formula}</small>
              </button>
            ))}
          </div>
        </details>
        <p><b>표기</b> L/R = 왼쪽/오른쪽 45° 회전, LR/UD = 좌우/상하 반전. 알파벳·격자 혼합은 두 형식의 변환 순서를 따로 섞습니다. 선택한 {value.selectedTransforms.length}개 변환을 두 형식에서 모두 보려면 최소 {value.selectedTransforms.length * 2}문항을 설정하세요. 마지막 1개 유형은 해제되지 않습니다.</p>
      </fieldset>
      <label className="rotation-preview-setting"><span><b>단계별 과정 미리보기</b><small>각 조작 뒤의 모양을 저장하고 앞뒤 이동·자동 재생으로 확인합니다</small></span><input type="checkbox" checked={value.showPreview} onChange={(event) => onChange({ ...value, showPreview: event.target.checked })} /><i aria-hidden="true" /></label>
      <RotationStrategyGuide />
    </section>
  );
}

function RotationGuideExampleCard({ example }: { example: RotationGuideExample }) {
  const shape = { kind: example.kind, letter: example.letter, pattern: example.pattern };
  const target = matrixForRotationSequence(example.sequence);
  return (
    <article className="rotation-guide-example-card">
      <header><b>{example.title}</b><span>{example.sequence.map((id) => rotationOperation(id).short).join(' ')}</span></header>
      <div className="rotation-guide-example-visual">
        <div><small>시작</small><RotationShape puzzle={shape} matrix={IDENTITY_MATRIX} label={`${example.title} 시작 모양`} /></div>
        <i aria-hidden="true">→</i>
        <div><small>변환 후</small><RotationShape puzzle={shape} matrix={target} label={`${example.title} 변환 후 모양`} /></div>
      </div>
      <p>{example.caption}</p>
    </article>
  );
}

function RotationStrategyGuide() {
  return (
    <details className="rotation-strategy-guide">
      <summary><span><b>도형 회전 전체 규칙·공략</b><small>알파벳·격자 공통 · 8개 훈련군 · 목표 상태 15개</small></span><i aria-hidden="true" /></summary>
      <div className="rotation-guide-body">
        <p className="rotation-guide-formula"><b>한 줄 공식</b><span>회전/거울상 판별 → 45° 눈금 수 → 축 또는 순서 → 1~3클릭 공식</span><small>문자와 격자는 같은 변환을 사용합니다. 글자를 읽지 말고 꼬리·외딴 칸처럼 비대칭 특징 두 곳을 추적하세요.</small></p>
        <section className="rotation-guide-correction" aria-labelledby="rotation-correction-title">
          <span>분류 정정</span>
          <div><b id="rotation-correction-title">‘8개 공식’이 아니라 15개 목표 상태입니다.</b><p>4개 조작이 만드는 상태는 시작을 포함해 16개이며, 시작과 같은 항등을 빼면 회전 7개와 반전 8개가 남습니다. 아래 8개는 이를 외우기 쉽게 묶은 이 연습장의 훈련 분류입니다.</p></div>
          <p><b>P형·b형은 별도 수학적 변환이 아닙니다.</b> 글자의 외관만 다를 뿐 대각선 반전은 ↗축·↘축 두 상태입니다. 글자별 훈련 사례로는 나눌 수 있지만, 45°·135° 회전과 네 개의 기울어진 반전을 빠뜨리면 전체 변환을 연습할 수 없습니다.</p>
        </section>
        <section className="rotation-transform-atlas" aria-labelledby="rotation-atlas-title">
          <header><div><b id="rotation-atlas-title">전체 변환 공식표</b><small>이 연습장의 4개 조작을 수학적으로 전개한 자체 학습 분류 · 모든 공식은 최소 3클릭 이내</small></div><em>15 states</em></header>
          <div>
            {rotationTransformGroups.map((group) => {
              const definitions = rotationTransformDefinitions.filter((definition) => definition.groupId === group.id);
              return (
                <article key={group.id}>
                  <header><span>{group.compact}</span><div><b>{group.label}</b><small>{group.description}</small></div><em>{definitions.length}개</em></header>
                  <ul>{definitions.map((definition) => <li key={definition.id}><span><b>{definition.label}</b><small>{definition.formula}{definition.alternateFormula ? ` = ${definition.alternateFormula}` : ''}</small></span><em>{definition.sequence.length}클릭</em></li>)}</ul>
                  <p>{group.tip}</p>
                </article>
              );
            })}
          </div>
          <p className="rotation-symbol-key"><b>L/R</b> 왼쪽/오른쪽 45° 회전 <span>·</span> <b>LR/UD</b> 좌우/상하 반전 <span>·</span> 화살표 순서대로 입력</p>
        </section>
        <section className="rotation-guide-examples" aria-labelledby="rotation-guide-example-title">
          <header><div><b id="rotation-guide-example-title">공개 형식 기반 자체 제작 예시</b><small>공식 문제·이미지를 복제하지 않고 같은 조작 원리로 새로 구성했습니다.</small></div></header>
          <div>{rotationGuideExamples.map((example) => <RotationGuideExampleCard example={example} key={example.id} />)}</div>
        </section>
        <section className="rotation-tip-grid" aria-label="도형 회전 유형별 풀이 팁">
          {rotationGuideTips.map((tip, index) => (
            <article key={tip.id}>
              <header><span>{String(index + 1).padStart(2, '0')}</span><b>{tip.title}</b><i>{tip.badge}</i></header>
              <dl>
                <div><dt>판단 기준</dt><dd>{tip.criterion}</dd></div>
                <div><dt>흔한 실수</dt><dd>{tip.mistake}</dd></div>
                <div><dt>실행 순서</dt><dd>{tip.steps}</dd></div>
              </dl>
              <p>{tip.example}</p>
            </article>
          ))}
        </section>
        <p className="rotation-guide-source-note"><b>근거 구분</b> 45° 단위 회전·반전 조작, 클릭 제한, 특징점 추적은 2023 JOBDA 공개 레거시 자료를 기준으로 했습니다. 8개 훈련군·15개 상태와 공식표는 그 조작을 빠짐없이 연습하기 위해 수학적으로 정리한 자체 분류이며 비공개 출제·채점식을 뜻하지 않습니다.</p>
      </div>
    </details>
  );
}

function AppointmentPracticeOptions({ value, questionsPerRound, onChange }: { value: AppointmentPreferences; questionsPerRound: number; onChange: (value: AppointmentPreferences) => void }) {
  const selected = new Set(value.selectedRounds);
  const selectedLabels = APPOINTMENT_ROUNDS
    .filter((round) => selected.has(round.kind))
    .map((round) => round.kind === 'bus' ? round.label : round.shortLabel);
  function toggle(kind: AppointmentKind) {
    const next = selected.has(kind) ? value.selectedRounds.filter((item) => item !== kind) : [...value.selectedRounds, kind];
    if (next.length) onChange({ selectedRounds: APPOINTMENT_KIND_ORDER.filter((item) => next.includes(item)) });
  }
  return (
    <section className="appointment-practice-options" aria-labelledby="appointment-round-picker-title" tabIndex={-1}>
      <header>
        <span><i>맞춤 연습 필수 설정</i><b id="appointment-round-picker-title">연습할 게임 선택</b><small>요일·위치·메뉴·미탑승 버스 중 원하는 유형만 고르세요. 최소 1개는 유지됩니다.</small></span>
        <div><em>{value.selectedRounds.length} / 4 선택</em><button type="button" onClick={() => onChange(DEFAULT_APPOINTMENT_PREFERENCES)}>전체 4개</button></div>
      </header>
      <div className="appointment-round-picker" role="group" aria-label="약속 정하기 연습 유형">
        {APPOINTMENT_ROUNDS.map((round) => (
          <article className={selected.has(round.kind) ? 'is-selected' : ''} key={round.kind}>
            <label>
              <input type="checkbox" aria-label={`${round.kind === 'bus' ? round.label : round.shortLabel} 연습 포함`} checked={selected.has(round.kind)} disabled={selected.size === 1 && selected.has(round.kind)} title={selected.size === 1 && selected.has(round.kind) ? '연습 유형을 최소 1개 선택해야 합니다.' : undefined} onChange={() => toggle(round.kind)} />
              <span><small>ROUND {round.number}</small><b>{round.kind === 'bus' ? round.label : round.shortLabel}</b><em>{round.answerRule === 'common' ? '세 사람의 공통 항목' : '한 번도 안 나온 번호'}</em></span>
            </label>
            <button type="button" aria-label={`${round.number}라운드 ${round.kind === 'bus' ? round.label : round.shortLabel}만 연습`} onClick={() => onChange({ selectedRounds: [round.kind] })}>이것만 연습</button>
          </article>
        ))}
      </div>
      <p aria-live="polite"><span><b>선택: {selectedLabels.join(' · ')}</b><small>여러 개를 고르면 1→2→3→4 공식 순서로 진행합니다.</small></span><em>총 {value.selectedRounds.length * questionsPerRound}문항</em></p>
    </section>
  );
}

function SessionSettings({ gameId, value, onChange, guidedPacing, onGuidedPacingChange }: { gameId: GameId; value: PracticeConfig; onChange: (value: PracticeConfig) => void; guidedPacing: boolean; onGuidedPacingChange: (enabled: boolean) => void }) {
  const spec = practiceSpecs[gameId];
  function change(field: keyof PracticeConfig, delta: number) {
    const min = field === 'quantity' ? spec.quantityMin : spec.paceMin;
    const max = field === 'quantity' ? spec.quantityMax : spec.paceMax;
    onChange({ ...value, [field]: Math.min(max, Math.max(min, value[field] + delta)) });
  }
  return (
    <section className="session-settings" aria-label="연습 세션 설정" tabIndex={-1}>
      <div><span><b>세션 설정</b><small>공개 형식 기반 연습값 · 언제든 변경 가능</small></span><button type="button" onClick={() => onChange(defaultPracticeConfig(gameId))}>기본값</button></div>
      <div className="session-steppers">
        <div className="session-stepper" role="group" aria-labelledby={`${gameId}-quantity-label`}><span id={`${gameId}-quantity-label`}>{spec.quantityLabel}</span><div><button type="button" aria-label={`${spec.quantityLabel} 줄이기`} onClick={() => change('quantity', -spec.quantityStep)}>−</button><output aria-live="polite" aria-label={`${spec.quantityLabel} 현재 값`}>{value.quantity}</output><button type="button" aria-label={`${spec.quantityLabel} 늘리기`} onClick={() => change('quantity', spec.quantityStep)}>＋</button></div></div>
        <div className="session-stepper" role="group" aria-labelledby={`${gameId}-pace-label`}><span id={`${gameId}-pace-label`}>{spec.paceLabel}</span><div><button type="button" aria-label={`${spec.paceLabel} 줄이기`} onClick={() => change('paceMs', -spec.paceStep)}>−</button><output aria-live="polite" aria-label={`${spec.paceLabel} 현재 값`}>{formatPace(value.paceMs)}</output><button type="button" aria-label={`${spec.paceLabel} 늘리기`} onClick={() => change('paceMs', spec.paceStep)}>＋</button></div></div>
      </div>
      {gameId === 'mouse' && <p><b>색별 응답 제한 {formatPace(Math.max(4000, value.paceMs * 4))}</b> · 생쥐 제시 속도에 맞춰 함께 조절됩니다.</p>}
      {gameId === 'count' && <p><b>판단 응답 제한 {formatPace(Math.max(2500, value.paceMs * 3))}</b> · 제시가 끝난 뒤 이 시간 안에 더 많았던 쪽을 선택합니다.</p>}
      {gameId === 'appointment' && <p><b>선택 응답 제한 {formatPace(appointmentPracticeAnswerMs(value.paceMs))}</b> · 세 사람의 정보 제시가 끝난 뒤 이 시간 안에 답을 선택합니다.{value.paceMs <= APPOINTMENT_SIMULATION_PERSON_MS ? ' 이 앱의 실전형과 같은 속도입니다.' : ''}</p>}
      <label className="rotation-preview-setting accessible-pacing-setting"><span><b>시간 제한 없이 연습</b><small>{gameId === 'nback' ? '도형을 충분히 확인하고 기억·응답을 마친 뒤 직접 다음 도형으로 이동합니다' : gameId === 'appointment' || gameId === 'count' || gameId === 'mouse' ? '제시·응답 제한시간을 끄고 내용을 다 들은 뒤 직접 이동합니다' : '문제 응답 제한시간을 끄고 준비가 끝났을 때 직접 제출합니다'}</small></span><input type="checkbox" checked={guidedPacing} onChange={(event) => onGuidedPacingChange(event.target.checked)} /><i aria-hidden="true" /></label>
      <p>정확한 최신 문항 수·노출시간은 공개되지 않아 조절값으로 제공합니다. 게임 구조와 조작은 2023 JOBDA 공개 레거시 해설을 기준으로 했습니다.</p>
    </section>
  );
}

function GlyphNameLegend({ names, onChange, showDuringPlay, onShowDuringPlayChange }: { names: string[]; onChange: (names: string[]) => void; showDuringPlay: boolean; onShowDuringPlayChange: (show: boolean) => void }) {
  function update(index: number, raw: string) {
    const value = normalizeGlyphMnemonic(raw, glyphDefaultMnemonics[index]);
    const next = [...names]; next[index] = value; onChange(next);
  }
  return (
    <section className="glyph-legend" aria-labelledby="glyph-legend-title">
      <header className="glyph-legend-head">
        <div><h3 id="glyph-legend-title">내 한 글자 이름표</h3><p>한 행이 한 묶음입니다. 도형 3개를 왼쪽부터 묶어서 외우세요.</p></div>
        <div className="glyph-legend-tools">
          <label className="glyph-visibility"><input type="checkbox" checked={showDuringPlay} onChange={(event) => onShowDuringPlayChange(event.target.checked)} /><i aria-hidden="true" /><span>연습 중 이름 표시</span></label>
          <button type="button" onClick={() => onChange([...glyphDefaultMnemonics])}>기본값 복원</button>
        </div>
      </header>
      <div className="glyph-set-list">
        {Array.from({ length: 5 }, (_, setIndex) => (
          <section className="glyph-set" role="group" aria-labelledby={`glyph-set-${setIndex + 1}`} key={setIndex}>
            <h4 id={`glyph-set-${setIndex + 1}`}><span>묶음</span><b>{setIndex + 1}</b></h4>
            <div className="glyph-set-grid">
              {names.slice(setIndex * 3, setIndex * 3 + 3).map((name, itemIndex) => {
                const index = setIndex * 3 + itemIndex;
                return (
                  <label className="glyph-card" key={index}>
                    <span className="glyph-order" aria-hidden="true">{itemIndex + 1}</span>
                    <span className="glyph-visual" aria-hidden="true"><CognitiveGlyph variant={index} size={48} color="#237b76" label={glyphShapeNames[index]} /></span>
                    <span className="glyph-card-copy"><small>{glyphShapeNames[index]}</small><span>암기명</span></span>
                    <input aria-label={`${setIndex + 1}행 ${itemIndex + 1}열 ${glyphShapeNames[index]} 암기명`} inputMode="text" maxLength={2} value={name} onFocus={(event) => event.currentTarget.select()} onChange={(event) => update(index, event.target.value)} />
                  </label>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <p className="glyph-legend-note">긴 이름은 모양을 구분하기 위한 설명이며 공식 명칭이 아닙니다. 입력한 한 글자는 이 브라우저에 저장됩니다.</p>
    </section>
  );
}

function GameRouter({ gameId, glyphMnemonics, nbackPreferences, rotationPreferences, appointmentPreferences, onRotationPreviewChange, config, ...props }: GameProps & { gameId: GameId; glyphMnemonics: string[]; nbackPreferences: NBackPreferences; rotationPreferences: RotationPreferences; appointmentPreferences: AppointmentPreferences; onRotationPreviewChange: (showPreview: boolean) => void; config: PracticeConfig }) {
  if (gameId === 'rps') return <RpsGame {...props} config={config} />;
  if (gameId === 'rotation') return <RotationGame {...props} config={config} preferences={rotationPreferences} onPreviewChange={onRotationPreviewChange} />;
  if (gameId === 'appointment') return <AppointmentGame {...props} config={config} preferences={appointmentPreferences} />;
  if (gameId === 'path') return <PathGame {...props} config={config} />;
  if (gameId === 'potion') return <PotionGame {...props} config={config} />;
  if (gameId === 'nback') return <NBackGame {...props} config={config} glyphMnemonics={glyphMnemonics} preferences={nbackPreferences} />;
  if (gameId === 'number') return <NumberGame {...props} config={config} />;
  if (gameId === 'count') return <CountGame {...props} config={config} />;
  return <MouseGame {...props} config={config} />;
}

function GameFrame({ gameId, current, total, children, helper, simulationHelper, feedback, statusMessage, showFeedbackInSimulation = false, bodyFocusable = false, onClose, progressLabel, progressUnit, zeroLabel = '시작 전' }: { gameId: GameId; current: number; total: number; children: ReactNode; helper: string; simulationHelper?: string; feedback?: string; statusMessage?: string; showFeedbackInSimulation?: boolean; bodyFocusable?: boolean; onClose: () => void; progressLabel?: string; progressUnit?: string; zeroLabel?: string }) {
  const game = getGame(gameId);
  const { mode } = useContext(SessionModeContext);
  const { openGameSwitcher, openFeedback } = useContext(StageActionsContext);
  const bodyRef = useRef<HTMLDivElement>(null);
  const unit = progressUnit ?? progressUnitForGame(gameId, mode);
  const visibleFeedback = mode === 'practice' || showFeedbackInSimulation ? feedback ?? '' : '';
  const signal = gameFeedbackSignal(feedback ?? '');
  const feedbackTone = signal ? `is-${signal.tone}` : '';
  const liveDetail = visibleFeedback || signal?.label || statusMessage;
  const progressContext = progressLabel ? `${progressLabel}. ` : '';
  const progressText = `${progressContext}${current === 0 ? `${total}${unit} 중 ${zeroLabel}` : `${total}${unit} 중 ${current}번째`}`;
  const liveMessage = `${progressText}${liveDetail ? `. ${liveDetail}` : ''}`;
  const footerHelper = mode === 'practice' ? helper : simulationHelper ?? '고정 설정으로 진행 중';
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const previousPadding = { value: body.style.getPropertyValue('scroll-padding-block-start'), priority: body.style.getPropertyPriority('scroll-padding-block-start') };
    const shell = gameId === 'path' && current > 0 ? body.querySelector<HTMLElement>('.path-shell') : null;
    let top = 0;
    if (shell && body.clientHeight > 0) {
      const origin = body.getBoundingClientRect().top + body.clientTop;
      const bounds = [shell, ...shell.querySelectorAll<HTMLElement>('.edge-marker > span, .edge-marker > span b')]
        .map((element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
      const contentTop = Math.min(...bounds.map((rect) => rect.top)) - origin + body.scrollTop;
      const contentBottom = Math.max(...bounds.map((rect) => rect.bottom)) - origin + body.scrollTop;
      const contentHeight = contentBottom - contentTop;
      const deadline = body.querySelector<HTMLElement>(':scope > .time-strip');
      const style = deadline ? getComputedStyle(deadline) : null;
      const deadlineBounds = deadline?.getBoundingClientRect();
      const inset = style?.position === 'sticky' && deadlineBounds && deadlineBounds.height > 0
        ? Math.max(0, deadlineBounds.bottom - origin + Math.max(0, Number.parseFloat(style.marginBottom) || 0)) : 0;
      // Native focus scrolling uses the same measured reservation; no new focus handler or timer.
      body.style.setProperty('scroll-padding-block-start', `${inset}px`);
      const usableHeight = body.clientHeight - inset;
      if (contentHeight > 0 && usableHeight > 0) {
        if (contentTop < inset) top = contentTop - inset;
        else if (contentBottom > body.clientHeight) top = contentHeight <= usableHeight ? contentBottom - body.clientHeight : contentTop - inset;
      }
    }
    body.scrollTo({ top: Math.max(0, Math.min(top, body.scrollHeight - body.clientHeight)), left: 0, behavior: 'auto' });
    if (gameId === 'path') return () => body.style.setProperty('scroll-padding-block-start', previousPadding.value, previousPadding.priority);
  }, [current, gameId]);
  return (
    <div className={`game-workspace game-${gameId}`} data-mode={mode} role="region" aria-labelledby={`${gameId}-workspace-title`} tabIndex={-1}>
      <header className="workspace-head">
        <div><p>{game.no} · {game.skill} <span className="mode-chip">{mode === 'practice' ? '연습' : '실전형 연습'}</span></p><div className="workspace-title-row"><h2 id={`${gameId}-workspace-title`}>{game.title}</h2>{signal && <span className={`answer-signal ${feedbackTone}`} data-feedback-tone={signal.tone} aria-label={`응답 결과: ${signal.label}`}><i aria-hidden="true" />{signal.label}</span>}</div></div>
        <div className="workspace-progress"><span>{progressLabel ? `${progressLabel} · ` : ''}{current} / {total} {unit}</span><i role="progressbar" aria-label={`${progressLabel ? `${progressLabel} ` : ''}${unit} 진행률`} aria-valuemin={current === 0 ? 0 : 1} aria-valuemax={total} aria-valuenow={current} aria-valuetext={progressText}><b style={{ width: `${Math.round((current / total) * 100)}%` }} /></i></div>
        <div className="workspace-actions"><button type="button" data-game-shortcut-ignore className="workspace-switch" aria-label="게임 바꾸기" onClick={openGameSwitcher}>게임 바꾸기</button><button type="button" data-game-shortcut-ignore className="workspace-report" aria-label="문제 신고" onClick={openFeedback}>문제 신고</button><button data-game-shortcut-ignore className="session-close" aria-label={`${mode === 'practice' ? '연습' : '실전형 연습'} 닫기`} onClick={onClose}>×</button></div>
      </header>
      <div ref={bodyRef} className="workspace-body" tabIndex={bodyFocusable ? 0 : undefined} aria-label={bodyFocusable ? `${game.title} 문제와 응답 영역` : undefined}>{children}</div>
      <footer className="workspace-foot"><span>{footerHelper}</span><b className={feedbackTone}>{visibleFeedback}</b></footer>
      <span className="sr-only" aria-live="polite" aria-atomic="true">{liveMessage}</span>
    </div>
  );
}

function GamePreparation({ gameId, countdown, total, onClose }: { gameId: GameId; countdown: number; total: number; onClose: () => void }) {
  return (
    <GameFrame gameId={gameId} current={0} total={total} zeroLabel="시작 전" helper="화면과 조작 위치를 확인한 뒤 시작하세요." onClose={onClose}>
      <div className="game-preparation" role="timer" aria-live="polite" aria-label={`${countdown}초 뒤 ${getGame(gameId).title} 시작`}><span>READY</span><b>{countdown}</b><h3>{getGame(gameId).title}</h3><p>첫 문제는 카운트다운이 끝난 뒤 시작됩니다.</p></div>
    </GameFrame>
  );
}

function ResultView({ result, mode, storageNotice, onClose, onRestart, onOpenSimulationSettings, onOpenGuide, onReview }: { result: SessionResult; mode: SessionMode; storageNotice?: string; onClose: () => void; onRestart: () => void; onOpenSimulationSettings: () => void; onOpenGuide: () => void; onReview: (opener: HTMLButtonElement) => void }) {
  const game = getGame(result.gameId);
  const visibilityPauses = typeof result.detail?.visibilityPauses === 'number' ? result.detail.visibilityPauses : 0;
  const trialCount = typeof result.detail?.trialCount === 'number' ? result.detail.trialCount : 0;
  const manualPauses = typeof result.detail?.manualPauses === 'number' ? result.detail.manualPauses : 0;
  const consistency = resultConsistency(result);
  const coaching = resultCoaching(result);
  const rotationDetail = result.gameId === 'rotation' ? [
    ['풀이 수', result.detail?.attemptCount ?? 0],
    ...(typeof result.detail?.unfinishedCount === 'number' ? [['단계 종료 시 미완료', `${result.detail.unfinishedCount}문제`]] : []),
    ['조작 효율', result.detail?.clickEfficiency ?? '—'],
    ['평균 추가 단계', result.detail?.averageExtraClicks === '—' ? '—' : `${result.detail?.averageExtraClicks ?? 0}회`],
    ['알파벳 정확도', result.detail?.letterAccuracy ?? '—'],
    ['격자 정확도', result.detail?.tileAccuracy ?? '—'],
    ['취약 훈련군', result.detail?.weakestTransform ?? '—'],
    ['취약 세부 유형', result.detail?.weakestExactTransform ?? '—'],
  ] : [];
  const percentMetric = (value: unknown) => typeof value === 'number' ? `${value}%` : '—';
  const nbackDetail = result.gameId === 'nback' ? ([
    ['최고 연속 정답', result.detail?.bestStreak ?? 0],
    ['놓친 표적', result.detail?.misses ?? 0],
    ['시간 초과', result.detail?.omissions ?? 0],
    ['오경보', result.detail?.falseAlarms ?? 0],
    ['간격 혼동', result.detail?.wrongLag ?? 0],
    ['2-back 정확도', percentMetric(result.detail?.n2Accuracy)],
    ['2·3-back 정확도', percentMetric(result.detail?.n23Accuracy)],
    ['2번째 전 정확도', percentMetric(result.detail?.secondAccuracy)],
    ['3번째 전 정확도', percentMetric(result.detail?.thirdAccuracy)],
    ['다름 판단 정확도', percentMetric(result.detail?.neitherAccuracy)],
  ] as Array<[string, string | number]>).filter(([, value]) => value !== '—') : [];
  // 모리의 코칭은 약한 근거를 따로 세므로(예: 6번 + 1번) 합친 값 7 옆에 그 몫을 적는다.
  const potionWeakOpposed = result.review?.summary.errorCounts['potion-weak-opposed'] ?? 0;
  const potionDetail = result.gameId === 'potion' ? [
    ['근거 정렬률', result.detail?.evidenceDecisionRate ?? '—'],
    ['근거 판정 가능 시행', `${result.detail?.evidenceTrials ?? 0} / ${result.detail?.totalTrials ?? trialCount}`],
    ['두 번 이상 차이 났을 때', `${result.detail?.strongEvidenceRate ?? '—'} (${result.detail?.strongEvidenceTrials ?? 0}회)`],
    ['전반 → 후반 정렬률', `${result.detail?.firstHalfEvidenceRate ?? '—'} → ${result.detail?.secondHalfEvidenceRate ?? '—'}`],
    ['근거와 반대 선택', `${result.detail?.evidenceOpposed ?? 0}${potionWeakOpposed > 0 ? ` (약한 근거 ${potionWeakOpposed})` : ''}`],
    ['시간 초과', result.detail?.timeouts ?? 0],
    ['실제 색 적중률(참고)', result.detail?.outcomeAccuracy ?? '—'],
    ['근거는 맞고 결과만 빗나감', result.detail?.stochasticMisses ?? 0],
  ] : [];
  const millisecondMetric = (value: unknown) => typeof value === 'number' ? `${value}ms` : '—';
  const numberFlashTotal = result.gameId === 'number' && typeof result.detail?.flashTotal === 'number' ? result.detail.flashTotal : 0;
  const numberRulesTotal = result.gameId === 'number' && typeof result.detail?.rulesTotal === 'number' ? result.detail.rulesTotal : 0;
  const numberDetail = result.gameId === 'number' ? [
    ...(numberFlashTotal > 0 ? [['1R 정답', `${result.detail?.flashCorrect ?? 0} / ${numberFlashTotal}`], ['1R 일관성', percentMetric(result.detail?.flashStability)]] : []),
    ...(numberRulesTotal > 0 ? [['2R 정답', `${result.detail?.rulesCorrect ?? 0} / ${numberRulesTotal}`], ['2R 일관성', percentMetric(result.detail?.rulesStability)], ['2R 한 번 누르는 시간', millisecondMetric(result.detail?.rulesPerPressMs)]] : []),
    ['입력 방식', result.detail?.numberInput ?? '—'],
  ] : [];
  const pathDetail = result.gameId === 'path' ? [
    ['경로 연결 완료', `${result.detail?.functionalCompleted ?? 0} / ${trialCount}`],
    ...(typeof result.detail?.connectedUnsubmitted === 'number' && result.detail.connectedUnsubmitted > 0 ? [['연결했지만 확인 안 누름', result.detail.connectedUnsubmitted]] : []),
    // 실전형은 다시 고칠 기회가 없어 아래 두 값이 늘 0이다.
    ...(mode === 'practice' ? [
      ['수정 후 최대득점', result.detail?.correctedAfterRetry ?? 0],
      ['고쳐야 했던 확인', result.detail?.attemptErrors ?? 0],
    ] : []),
    ['전체 조작', result.detail?.clicks ?? 0],
    ...(typeof result.detail?.extraClicks === 'number' || typeof result.detail?.extraClicks === 'string' ? [['더 누른 횟수', result.detail.extraClicks]] : []),
  ] : [];
  const appointmentDetail = result.gameId === 'appointment' ? appointmentResultDetail(result.detail) : null;
  const mouseDetail = result.gameId === 'mouse' ? [
    ['위치 판단 정확도', `${result.accuracy}%`],
    ['평균 확신도', result.detail?.averageConfidence === '—' ? '—' : `${result.detail?.averageConfidence ?? '—'} / 4`],
    ['확신 응답', `${result.detail?.confidenceResponses ?? 0} / ${trialCount}`],
    ['고확신 오답', result.review?.summary.errorCounts['mouse-overconfidence'] ?? 0],
    // 아래 값은 나중에 추가한 지표라 예전 기록에는 없다.
    ...(typeof result.detail?.unsureCorrect === 'number' ? [
      ['맞힌 판단 평균 확신도', result.detail.confidenceWhenCorrect === '—' ? '—' : `${result.detail.confidenceWhenCorrect} / 4`],
      ['틀린 판단 평균 확신도', result.detail.confidenceWhenWrong === '—' ? '—' : `${result.detail.confidenceWhenWrong} / 4`],
      ['맞혔는데 불확실', result.detail.unsureCorrect],
      ['시간 초과', result.detail.timeouts ?? 0],
      ['답한 것 중 정답률', result.detail.answeredAccuracy ?? '—'],
      ['정답이 찾았다일 때 맞힌 비율', result.detail.caughtAccuracy ?? '—'],
      ['정답이 놓쳤다일 때 맞힌 비율', result.detail.missedAccuracy ?? '—'],
    ] : []),
  ] : [];
  const mouseAdvice = result.gameId === 'mouse' ? mouseConfidenceAdvice(result.detail) : null;
  // 라운드별 값이 없는 이전 기록은 이 칸을 아예 보여 주지 않는다.
  const rpsDetail = result.gameId === 'rps' ? ['1R 내 패', '2R 상대 패', '3R 혼합'].flatMap((label, index) => {
    const accuracy = result.detail?.[`rpsRound${index + 1}Accuracy`];
    const medianRt = result.detail?.[`rpsRound${index + 1}MedianRt`];
    return typeof accuracy === 'number' ? [[label, `${accuracy}%, ${typeof medianRt === 'number' ? `${medianRt}ms` : '응답 없음'}`]] : [];
  }) : [];
  const hasReview = hasReviewData(result.review);
  const potionEvidenceTrials = typeof result.detail?.evidenceTrials === 'number' ? result.detail.evidenceTrials : 0;
  const potionEvidenceRate = typeof result.detail?.evidenceDecisionRate === 'string' ? Number.parseInt(result.detail.evidenceDecisionRate, 10) : 0;
  const potionUsesEvidenceScore = result.gameId === 'potion' && result.detail?.scoringVersion === 'potion-evidence-v1';
  // 마법약은 가장 많이 나온 오류보다 근거의 세기에 따라 필요한 조언이 다르다.
  const potionCoaching = result.gameId === 'potion'
    ? potionCoach({ evidenceTrials: potionEvidenceTrials, evidenceRate: potionEvidenceRate, timeouts: Number(result.detail?.timeouts ?? 0), evidenceOpposed: Number(result.detail?.evidenceOpposed ?? 0), weakOpposed: potionWeakOpposed, totalTrials: Number(result.detail?.totalTrials ?? 0) })
    : null;
  const accuracyLabel = potionUsesEvidenceScore ? '근거 정렬률' : result.gameId === 'potion' ? '결과 적중률' : result.gameId === 'path' ? '첫 제출 최대득점률' : '정확도';
  const errorLabel = potionUsesEvidenceScore ? '근거 반대·무응답' : result.gameId === 'potion' ? '결과 미적중' : result.gameId === 'path' ? '첫 제출 최대득점 미달' : '오류';
  const responseTimeLabel = result.gameId === 'path' ? '경로 연결 중앙시간' : '중앙 반응';
  const coachTitle = potionCoaching?.title ?? (coaching
    ? coaching.title
    : result.gameId === 'potion' && potionEvidenceTrials === 0
      ? '아직 비교할 누적 근거가 적습니다. 관찰을 더 쌓아 보세요.'
      : result.gameId === 'potion' && potionEvidenceRate >= 85
        ? '실제 색과 별개로, 누적 근거에 맞춰 안정적으로 판단했습니다.'
    : result.accuracy >= 85
      ? '흐름을 안정적으로 마쳤어요. 같은 감각을 한 번 더 이어가 보세요.'
      : '한 세션을 끝낸 것부터 좋은 출발이에요. 다음에는 한 가지 기준만 더 선명하게 잡아보세요.');
  const coachCopy = potionCoaching?.copy ?? (coaching
    ? coaching.copy
    : result.gameId === 'potion'
      ? '확률적 결과 적중률보다 같은 조합의 누적 우세색과 판단이 일치했는지를 먼저 확인하세요.'
    : mode === 'practice'
      ? '같은 설정으로 다시 연습하거나, 준비됐다면 실전형 흐름으로 넘어가도 좋습니다.'
      : '문항별 기록을 확인한 뒤 필요한 유형만 연습 모드에서 짧게 반복해 보세요.');
  return (
    <section className="stage-result" role="region" aria-labelledby="result-title" tabIndex={-1}>
      <span className="result-check" aria-hidden="true">✓</span><p>{mode === 'practice' ? '연습 모드' : '실전형 연습'} 완료 · {game.no}</p><h2 id="result-title">{game.title} 결과</h2>
      <aside className="result-coach" aria-label="모리의 다음 연습 안내">
        <Image src="/assets/mori-coach-hero-v2-800.webp" alt="" width={800} height={700} sizes="(max-width: 620px) 62px, 82px" />
        <div><span>모리의 한 줄 코칭</span><b>{coachTitle}</b><p>{coachCopy}</p></div>
      </aside>
      <div className="result-metrics">
        <article><span>{accuracyLabel}</span><b>{potionUsesEvidenceScore && potionEvidenceTrials === 0 ? '—' : `${result.accuracy}%`}</b></article>
        {numberDetail.length > 0
          ? <>{numberFlashTotal > 0 && <article aria-describedby={result.medianRt > 0 ? 'result-time-note' : undefined}><span>1R 중앙 반응</span><b>{millisecondMetric(result.detail?.flashMedianMs)}</b></article>}{numberRulesTotal > 0 && <article aria-describedby={result.medianRt > 0 ? 'result-time-note' : undefined}><span>2R 문항당 시간</span><b>{millisecondMetric(result.detail?.rulesMedianMs)}</b></article>}</>
          : <><article aria-describedby={result.medianRt > 0 ? 'result-time-note' : undefined}><span>{responseTimeLabel}</span><b>{result.medianRt ? `${result.medianRt}ms` : '—'}</b></article>
        <article aria-describedby="result-consistency-note"><span>일관성</span><b>{consistency.value === null ? '—' : `${consistency.value}%`}</b></article></>}
        <article><span>{errorLabel}</span><b>{result.errors}</b></article>
      </div>
      {result.medianRt > 0 && <aside id="result-time-note" className="result-time-note" aria-label="시간 기록 안내"><p>시간값은 응답·풀이 기록의 중앙값이며 전체 진행시간이 아닙니다. 기기·화면·입력 방식에 영향을 받으니 비슷한 환경에서 비교하세요. 기기 지연은 따로 보정하지 않습니다.</p></aside>}
      {numberDetail.length === 0 && <aside id="result-consistency-note" className="result-time-note" aria-label="일관성 안내"><p>{consistency.note}</p></aside>}
      {rotationDetail.length > 0 && <aside className="rotation-result-detail" aria-label="도형 회전 상세 결과"><b>도형 회전 상세</b><dl>{rotationDetail.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>조작 효율은 정답 문제의 최소 단계 수를 회전·반전·지움·초기화에 실제 사용한 조작 수로 나눈 연습 지표입니다.{typeof result.detail?.unfinishedCount === 'number' ? ' 정확도는 제출한 문제로만 계산하고, 단계가 끝날 때 풀고 있던 문제는 미완료로 따로 셉니다. 한 단계에서 하나도 제출하지 않았다면 열려 있던 문제를 오류로 셉니다.' : ''}</p></aside>}
      {rpsDetail.length > 0 && <aside className="rotation-result-detail rps-result-detail" aria-label="가위바위보 라운드별 결과"><b>라운드별 정확도와 중앙 반응</b><dl>{rpsDetail.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>일관성은 모든 라운드의 반응시간을 합쳐 계산합니다. 뒤 라운드에서 조금 느려지기만 해도 낮게 나올 수 있으니 라운드별 숫자를 같이 보세요.</p></aside>}
      {nbackDetail.length > 0 && <aside className="rotation-result-detail nback-result-detail" aria-label="도형 순서 상세 결과"><b>도형 순서 상세</b><dl>{nbackDetail.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>{result.detail?.nbackTask === 'n2' ? '정확도는 응답 유형별 채점 문항을 기준으로 계산합니다.' : '2번째 전 정확도와 다름 판단 정확도는 이번에 푼 라운드를 모두 합친 값입니다. 2번째 전과 3번째 전이 둘 다 같은 문제는 정답이 둘이 되므로 내지 않습니다.'}</p></aside>}
      {potionDetail.length > 0 && <aside className="rotation-result-detail potion-result-detail" aria-label="마법약 판단 상세 결과"><b>판단 품질과 실제 결과를 분리했습니다</b><dl>{potionDetail.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>근거 정렬률은 같은 조합에서 그때까지 더 많이 나온 색을 고른 비율입니다. 아무렇게나 찍으면 50% 안팎입니다. 결과가 확률로 정해지니 근거대로 잘 골라도 실제 색 적중률은 평균 60%를 넘기 어렵고, 빗나간 결과는 판단 오류가 아닙니다.</p></aside>}
      {numberDetail.length > 0 && <aside className="rotation-result-detail" aria-label="숫자 누르기 상세 결과"><b>{numberFlashTotal > 0 && numberRulesTotal > 0 ? '라운드별로 나눠 봤습니다' : '숫자 누르기 상세'}</b><dl>{numberDetail.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>시간과 일관성은 맞힌 문제만으로 계산합니다.{numberFlashTotal > 0 && numberRulesTotal > 0 ? ' 1R은 한 번, 2R은 열 번 누르니 두 라운드 시간을 서로 비교하지는 마세요.' : ''}</p></aside>}
      {pathDetail.length > 0 && <aside className="rotation-result-detail path-result-detail" aria-label="길 만들기 상세 결과"><b>첫 제출과 최종 해결을 분리했습니다</b><dl>{pathDetail.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>첫 제출 최대득점률은 첫 확인에서 모든 차량이 도착하고 목표 울타리 수도 맞은 문제만 계산합니다.{pathDetail.some(([label]) => label === '수정 후 최대득점') ? ' 연습에서 고쳐 푼 문제는 경로 연결 완료와 수정 후 최대득점에 따로 남깁니다.' : ''}{result.detail?.extraClicks !== undefined ? ` 더 누른 횟수는 최대득점을 낸 문제에서 그 배치에 꼭 필요한 클릭보다 더 누른 합계입니다. 칸을 눌러 바꾸는 작은 화면에서는 ${'\\'} 울타리 하나를 2회로 봅니다.` : ''}</p></aside>}
      {appointmentDetail && <aside className="rotation-result-detail appointment-result-detail" aria-label="약속 정하기 상세 결과"><b>유형별로 확인하세요</b><dl>{appointmentDetail.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>{appointmentDetail.note}</p></aside>}
      {mouseDetail.length > 0 && <aside className="rotation-result-detail mouse-result-detail" aria-label="고양이 술래잡기 상세 결과"><b>판단과 확신을 함께 확인하세요</b><dl>{mouseDetail.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>{mouseAdvice ? `${mouseAdvice} ` : ''}둘 중 하나를 고르는 판단이라 찍어도 약 50%는 맞습니다. 확신도 지표는 이 앱이 계산한 값이고, 실제 검사에서 확신도를 점수에 어떻게 쓰는지는 공개되지 않았습니다.</p></aside>}
      {visibilityPauses > 0 && <aside className="result-storage-notice result-comparison-notice" role="status"><b>탭 이탈 {visibilityPauses}회 · 참고용 기록</b><p>다른 탭에 있던 시간은 제외했으며, 공정한 비교를 위해 이 결과는 동일 설정 최고 기록 계산에 포함하지 않습니다.</p></aside>}
      {manualPauses > 0 && <aside className="result-storage-notice result-comparison-notice" role="status"><b>중간에 멈춤 {manualPauses}회 · 참고용 기록</b><p>멈춘 시간은 제외했지만 그동안에도 문제를 생각할 수 있어서, 이 결과는 동일 설정 최고 기록 계산에 포함하지 않습니다.</p></aside>}
      {storageNotice && <aside className="result-storage-notice" role="status"><b>기록 저장 안내</b><p>{storageNotice}</p></aside>}
      {!potionCoaching && coaching?.next && <aside className="result-review"><b>함께 볼 복습 포인트: {coaching.next.label} ({coaching.next.count}번)</b><p>{coaching.next.tip}</p></aside>}
      <div className="result-actions"><button onClick={onRestart}>{mode === 'practice' ? '다시 연습' : '실전형으로 다시 하기'}</button>{mode === 'practice' && <button type="button" className="result-guide" onClick={onOpenSimulationSettings}>실전형 설정 확인</button>}{hasReview && <button className="result-review-button" onClick={(event) => onReview(event.currentTarget)}>문항별 복습</button>}<button className="result-guide" onClick={onOpenGuide}>공략 복습</button><button className="stage-start" onClick={onClose}>게임 목록 <span>→</span></button></div>
      <small>개인 연습 기록이며 실제 역량검사 점수나 채용 결과가 아닙니다.</small>
    </section>
  );
}

const rpsChoices = [
  { id: 'scissors', label: '가위', key: '←', image: RPS_ASSET_PATHS.scissors },
  { id: 'rock', label: '바위', key: '↓', image: RPS_ASSET_PATHS.rock },
  { id: 'paper', label: '보', key: '→', image: RPS_ASSET_PATHS.paper },
] as const;
const rpsChoiceLabels: Record<RpsChoice, string> = { scissors: '가위', rock: '바위', paper: '보' };
function RpsGame({ onFinish, onClose, config }: GameProps & { config: PracticeConfig }) {
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const { mode } = useContext(SessionModeContext);
  const { rps: focus } = useContext(FocusedPracticeContext);
  const [seed] = useState(newSessionSeed);
  const trials = useMemo(() => buildRpsTrials(config.quantity, seed, focus), [config.quantity, focus, seed]);
  const [round, setRound] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [errors, setErrors] = useState(0);
  const [rts, setRts] = useState<number[]>([]);
  const [feedback, setFeedback] = useState('');
  const [locked, setLocked] = useState(false);
  const [phaseTransition, setPhaseTransition] = useState(false);
  const [transitionCountdown, setTransitionCountdown] = useState<number | null>(null);
  const responseClock = useActiveElapsedClock();
  const resolvedRef = useRef(false);
  const reviewAttemptsRef = useRef<GenericReviewAttempt[]>([]);
  const outcomesRef = useRef<RpsOutcome[]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const transitionRef = useRef<HTMLElement>(null);
  const schedule = useManagedTimeout();
  const item = trials[round];

  function choose(choice: RpsChoice | null) {
    if (locked || resolvedRef.current) return;
    resolvedRef.current = true;
    setLocked(true);
    const ok = choice === item.answer;
    const rt = Math.round(responseClock.elapsed());
    const nextCorrect = correct + (ok ? 1 : 0);
    const nextErrors = errors + (ok ? 0 : 1);
    const nextRts = choice === null ? rts : [...rts, rt];
    const errorCodes = ok ? [] : choice === null ? ['timeout'] : choice === item.shown ? ['rps-tie'] : ['rps-loss'];
    // 이기는 쪽은 항상 나다. 물음표가 상대면 정답은 내 패에 지는 패다.
    const winner = rpsChoiceLabels[item.unknown === 'player' ? item.answer : item.shown];
    const loser = rpsChoiceLabels[item.unknown === 'player' ? item.shown : item.answer];
    const correction = `정답은 ${rpsChoiceLabels[item.answer]}, 내 ${winner}가 ${loser}를 이깁니다.`;
    outcomesRef.current.push({ correct: ok, rtMs: choice === null ? null : rt });
    reviewAttemptsRef.current.push(genericReviewAttempt({
      index: round,
      status: ok ? 'correct' : 'error',
      errorCodes,
      title: `${round + 1}번 · ${item.phase}`,
      prompt: `${item.unknown === 'player' ? '내 패' : '상대 패'}가 물음표, 보이는 패는 ${rpsChoiceLabels[item.shown]}`,
      expected: rpsChoiceLabels[item.answer],
      selected: choice === null ? '응답 없음' : rpsChoiceLabels[choice],
      explanation: ok ? '내가 이기는 관계를 완성했습니다.' : choice === null ? '제한시간 안에 응답하지 못했습니다.' : choice === item.shown ? '보이는 패와 같은 패를 골라 비기는 관계가 됐습니다.' : '선택한 패에서는 내가 지는 관계가 됐습니다. 물음표가 누구 패인지 거꾸로 봤는지 확인해 보세요.',
      rtMs: rt,
    }));
    setCorrect(nextCorrect); setErrors(nextErrors); setRts(nextRts);
    setFeedback(ok ? '정답' : `${choice === null ? '시간 초과' : '오답'}. ${correction}`);
    schedule(() => {
      if (round === trials.length - 1) onFinish(resultFor('rps', nextCorrect, trials.length, nextRts, nextErrors, summarizeRpsRounds(trials, outcomesRef.current), compactReviewPayload('rps', reviewAttemptsRef.current)));
      else {
        schedule(() => {
          const nextRound = round + 1;
          const changesPhase = trials[nextRound].phase !== item.phase;
          setRound(nextRound);
          setFeedback('');
          if (mode === 'simulation' && changesPhase) {
            setPhaseTransition(true);
            setTransitionCountdown(3);
          } else {
            resolvedRef.current = false;
            setLocked(false);
          }
        }, ROUND_INPUT_SETTLE_MS);
      }
    }, RPS_FEEDBACK_HOLD_MS);
  }

  useLayoutEffect(() => {
    if (locked) return;
    resolvedRef.current = false;
    responseClock.restart();
  }, [locked, responseClock, round]);
  usePausableTimeout(() => choose(null), config.paceMs, !locked && !guidedPacing, round);
  const beginNextPhase = useCallback(() => {
    setPhaseTransition(false);
    setTransitionCountdown(null);
    resolvedRef.current = false;
    setLocked(false);
  }, []);
  usePausableTimeout(beginNextPhase, 3000, phaseTransition && mode === 'simulation', `rps-phase-transition-${round}`);
  usePausableTimeout(() => {
    setTransitionCountdown((value) => value === null ? null : Math.max(1, value - 1));
  }, 1000, phaseTransition && transitionCountdown !== null && transitionCountdown > 1, `rps-phase-countdown-${round}-${transitionCountdown ?? 'done'}`);

  // 답 버튼에 초점을 두면 그 답이 힌트처럼 보이고 Enter나 Space로 잘못 제출된다.
  // 문제판에 두면 방향키는 그대로 되고 Tab 한 번으로 첫 버튼에 간다.
  useEffect(() => {
    if (locked || isPaused || phaseTransition) return;
    const frame = window.requestAnimationFrame(() => boardRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [isPaused, locked, phaseTransition, round]);

  useEffect(() => {
    if (!phaseTransition || isPaused) return;
    const frame = window.requestAnimationFrame(() => transitionRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [isPaused, phaseTransition]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isPaused || phaseTransition || event.repeat || shouldIgnoreGameShortcut(event)) return;
      if (['ArrowLeft','ArrowDown','ArrowRight'].includes(event.key)) event.preventDefault();
      if (event.key === 'ArrowLeft') choose('scissors');
      if (event.key === 'ArrowDown') choose('rock');
      if (event.key === 'ArrowRight') choose('paper');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const shown = rpsChoices.find((choice) => choice.id === item.shown)!;
  const phaseNumber = item.phase === '내 패 찾기' ? 1 : item.phase === '상대 패 찾기' ? 2 : 3;
  const phaseStart = trials.findIndex((trial) => trial.phase === item.phase);
  const phaseTotal = trials.filter((trial) => trial.phase === item.phase).length;
  const phasePosition = round - phaseStart + 1;
  const revealAnswer = mode === 'practice' && locked && feedback !== '' && feedback !== '정답';
  const phaseNotice = mode === 'practice' && round > 0 && phasePosition === 1
    ? phaseNumber === 2 ? '이번 문제부터 상대 패가 물음표' : '이번 문제부터 물음표 위치가 섞임'
    : '';
  const statusMessage = `${item.unknown === 'player' ? `내 패 물음표, 상대 ${shown.label}` : `상대 패 물음표, 나 ${shown.label}`}. ${phaseNotice ? `${phaseNotice}. ` : ''}${item.phase}. 내가 이기는 관계를 선택하세요.`;
  return (
    <GameFrame gameId="rps" current={mode === 'simulation' ? phaseTransition ? 0 : phasePosition : round + 1} total={mode === 'simulation' ? phaseTotal : trials.length} progressLabel={mode === 'simulation' ? `${phaseNumber}라운드 · ${item.phase}` : undefined} zeroLabel="전환 준비" helper="← 가위 · ↓ 바위 · → 보" feedback={feedback} statusMessage={phaseTransition ? `${phaseNumber}라운드 ${item.phase} 전환 준비.` : statusMessage} onClose={onClose}>
      {phaseTransition ? (
        <section ref={transitionRef} className="rps-round-transition" role="region" tabIndex={-1} aria-labelledby="rps-round-transition-title">
          <span>ROUND {phaseNumber} / 3</span>
          <h3 id="rps-round-transition-title">{item.phase}</h3>
          <p>{phaseNumber === 2 ? '이번에는 상대 패가 물음표입니다.' : '내 패와 상대 패의 물음표 위치가 섞여 나옵니다.'}</p>
          <div className="rps-transition-countdown" role="timer" aria-label={`${transitionCountdown ?? 0}초 뒤 ${phaseNumber}라운드 시작`}><b>{transitionCountdown}</b><small>초 뒤 자동 시작</small></div>
        </section>
      ) : <>
        <div className="round-label"><span>라운드 {phaseNumber} / 3</span><b>{phaseNotice || item.phase}</b></div>
        {guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중 · 준비되면 답을 선택하세요</p> : <DeadlineBar key={round} duration={config.paceMs} label="문제 제한시간" active={!locked} />}
        <div ref={boardRef} className="rps-board" role="group" tabIndex={-1} aria-label="가위바위보 문제">
          <article><span>나</span>{item.unknown === 'player' ? <b className="rps-question">?</b> : <Image src={shown.image} alt={shown.label} width={126} height={126} />}</article>
          <div><b>VS</b><span>내가 이기는 관계</span></div>
          <article><span>상대</span>{item.unknown === 'opponent' ? <b className="rps-question">?</b> : <Image src={shown.image} alt={shown.label} width={126} height={126} />}</article>
        </div>
        <div className="rps-actions">{rpsChoices.map((choice) => { const isAnswer = revealAnswer && choice.id === item.answer; return <button key={choice.id} disabled={locked} data-answer={isAnswer || undefined} style={isAnswer ? { outline: '3px solid #197067', outlineOffset: -3, opacity: 1 } : undefined} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; choose(choice.id); }}><Image src={choice.image} alt="" width={42} height={42} /><span>{choice.key}</span><b>{choice.label}{isAnswer ? ' ✓ 정답' : ''}</b></button>; })}</div>
      </>}
    </GameFrame>
  );
}

type RotationAttempt = {
  kind: RotationPuzzle['kind'];
  transformId: RotationTransformId;
  correct: boolean;
  used: number;
  edits: number;
  optimal: number;
  extra: number;
  rt: number;
  responded: boolean;
};
type RotationReview = RotationAttempt & { timedOut?: boolean; budgetExhausted?: boolean };
type RotationReplaySource = 'mine' | 'optimal';
const ROTATION_PHASE_MS = 180_000;
// 이 앱의 결과 확인 시간이며, 표시 중에도 실전형 단계 시간은 흐른다.
const ROTATION_FEEDBACK_HOLD_MS = 1000;

// 바뀐 만큼만 3D로 보여 준다: 뒤집기는 거울 축을 중심으로 카드처럼 180° 넘기고, 돌리기는 그 각도만큼 실제로 돌린다.
// 채점에 쓰는 행렬은 그대로이고, 움직임만 Web Animations로 덧입힌다. 동작 줄이기를 켜면 바로 바뀐다.
function rotationMotion(from: RotationMatrix, to: RotationMatrix): Keyframe[] | null {
  const [a, b, c, d] = from;
  const det = a * d - b * c;
  if (!det) return null;
  const inv = [d / det, -b / det, -c / det, a / det];
  const [p, q, r, s] = to;
  const m = [p * inv[0] + r * inv[1], q * inv[0] + s * inv[1], p * inv[2] + r * inv[3], q * inv[2] + s * inv[3]];
  const base = rotationCssMatrix(from);
  const deltaDet = m[0] * m[3] - m[1] * m[2];
  if (deltaDet < 0) {
    const theta = Math.atan2(m[1], m[0]) / 2;
    const axis = `${Math.cos(theta).toFixed(4)},${Math.sin(theta).toFixed(4)},0`;
    return [
      { transform: `perspective(520px) rotate3d(${axis},0deg) ${base}`, filter: 'brightness(1)' },
      { transform: `perspective(520px) rotate3d(${axis},90deg) scale(1.08) ${base}`, filter: 'brightness(.72)', offset: 0.5 },
      { transform: `perspective(520px) rotate3d(${axis},180deg) ${base}`, filter: 'brightness(1)' },
    ];
  }
  const angle = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  if (Math.abs(angle) < 0.5) return null;
  return [
    { transform: `rotate(0deg) ${base}` },
    { transform: `rotate(${(angle / 2).toFixed(2)}deg) scale(1.06) ${base}`, offset: 0.5 },
    { transform: `rotate(${angle.toFixed(2)}deg) ${base}` },
  ];
}

function RotationShape({ puzzle, matrix, label }: { puzzle: Pick<RotationPuzzle, 'kind' | 'letter' | 'pattern'>; matrix: RotationMatrix; label: string }) {
  const shapeRef = useRef<HTMLDivElement>(null);
  const previous = useRef<RotationMatrix>(matrix);
  const key = matrix.join(',');
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = matrix;
    const el = shapeRef.current;
    if (!el || from.join(',') === key || typeof el.animate !== 'function') return;
    if (document.documentElement.dataset.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const frames = rotationMotion(from, matrix);
    if (frames) el.animate(frames, { duration: 380, easing: 'cubic-bezier(.3,.7,.25,1)' });
  }, [key, matrix]);
  return (
    <div className="rotation-shape-wrap" role="img" aria-label={label}>
      <div ref={shapeRef} className={`rotation-shape ${puzzle.kind}`} style={{ transform: rotationCssMatrix(matrix), transition: 'none' }} aria-hidden="true">
        {puzzle.kind === 'letter' ? <b>{puzzle.letter}</b> : <div className="rotation-tile-grid">{puzzle.pattern!.map((cell, index) => <i className={cell ? 'filled' : ''} key={index} />)}</div>}
      </div>
    </div>
  );
}

const rotationWrongMessage: Record<ReturnType<typeof classifyRotationError>, string> = {
  'rotation-angle': '모양이 다릅니다. 거울상 여부는 맞았으니 돌린 방향과 45° 칸 수를 다시 세어 보세요.',
  'rotation-reflection': '모양이 다릅니다. 거울상 여부가 반대라 반전이 한 번 빠졌거나 더 들어갔습니다.',
  'rotation-mixed': '모양이 다릅니다. 거울상 여부와 각도를 모두 다시 확인하세요.',
  'rotation-order': '모양이 다릅니다. 같은 버튼을 반대 순서로 누르면 맞습니다. 누른 순서와 회전 방향을 확인하세요.',
};

function rotationSequenceText(sequence: readonly RotationOpId[]) {
  return sequence.length ? sequence.map((id) => rotationOperation(id).short).join('  ') : '입력 없음';
}

function RotationProcessPreview({ puzzle, sequence, frames, currentStep, playing, source, canShowOptimal, reducedMotion, guidedPacing, onStepChange, onPlayingChange, onSourceChange }: {
  puzzle: RotationPuzzle;
  sequence: readonly RotationOpId[];
  frames: readonly RotationMatrix[];
  currentStep: number;
  playing: boolean;
  source: RotationReplaySource;
  canShowOptimal: boolean;
  reducedMotion: boolean;
  guidedPacing: boolean;
  onStepChange: (step: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onSourceChange: (source: RotationReplaySource) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const currentCardRef = useRef<HTMLButtonElement | null>(null);
  const operation = currentStep > 0 ? rotationOperation(sequence[currentStep - 1]) : null;
  const status = sequence.length === 0
    ? '조작을 입력하면 단계별 변화가 여기에 쌓입니다.'
    : currentStep === 0
      ? `0 / ${sequence.length} · 시작 모양`
      : `${currentStep} / ${sequence.length} · ${operation?.label ?? '변환'} 적용`;

  useEffect(() => {
    const track = trackRef.current;
    const card = currentCardRef.current;
    if (!track || !card) return;
    const left = card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2;
    track.scrollTo({ left: Math.max(0, left) });
  }, [currentStep, sequence.length]);

  function move(step: number) {
    onPlayingChange(false);
    onStepChange(Math.max(0, Math.min(step, sequence.length)));
  }

  // 마우스·터치로 누른 뒤에는 1~4, Enter 단축키가 바로 먹도록 초점을 돌려준다.
  // 키보드로 누른 경우(detail 0)는 같은 버튼을 이어 누를 수 있게 초점을 그대로 둔다.
  function returnFocusAfterPointer(event: React.MouseEvent<HTMLElement>) {
    if (event.detail > 0) restoreGameShortcutFocus(event.currentTarget);
  }

  return (
    <section className="rotation-process-preview" aria-labelledby="rotation-process-title">
      <header className="rotation-process-head">
        <div><b id="rotation-process-title">{canShowOptimal ? '풀이 과정 비교' : '내 입력 과정'}</b><small>{canShowOptimal ? '내 풀이와 채점 후 공개된 최소 조작 과정을 비교합니다.' : '정답은 공개하지 않고 현재 입력한 순서만 재생합니다.'}</small></div>
        {canShowOptimal && (
          <div className="rotation-replay-source" role="group" aria-label="재생할 풀이 선택">
            <button type="button" data-game-shortcut-ignore aria-pressed={source === 'mine'} onClick={(event) => { onSourceChange('mine'); returnFocusAfterPointer(event); }}>내 풀이</button>
            <button type="button" data-game-shortcut-ignore aria-pressed={source === 'optimal'} onClick={(event) => { onSourceChange('optimal'); returnFocusAfterPointer(event); }}>최소 조작</button>
          </div>
        )}
      </header>
      <div className="rotation-process-status" aria-live="polite" aria-atomic="true"><span>{source === 'optimal' ? '최소 과정' : '현재 풀이'}</span><b>{status}</b></div>
      <div className="rotation-process-controls" role="group" aria-label="과정 재생 조작">
        <button type="button" data-game-shortcut-ignore onClick={(event) => { move(0); returnFocusAfterPointer(event); }} disabled={currentStep === 0 || sequence.length === 0}><span aria-hidden="true">|‹</span><b>처음</b></button>
        <button type="button" data-game-shortcut-ignore onClick={(event) => { move(currentStep - 1); returnFocusAfterPointer(event); }} disabled={currentStep === 0 || sequence.length === 0}><span aria-hidden="true">‹</span><b>이전</b></button>
        <button type="button" data-game-shortcut-ignore className="is-play" aria-pressed={playing} title={reducedMotion ? '움직임 줄이기 설정에 따라 자동 재생을 끄며, 이전·다음 단계는 수동으로 확인할 수 있습니다.' : undefined} onClick={(event) => { onPlayingChange(!playing); returnFocusAfterPointer(event); }} disabled={sequence.length === 0 || reducedMotion}><span aria-hidden="true">{playing ? 'Ⅱ' : '▶'}</span><b>{reducedMotion ? '재생 꺼짐' : playing ? '일시정지' : currentStep >= sequence.length ? '다시 재생' : '재생'}</b></button>
        <button type="button" data-game-shortcut-ignore onClick={(event) => { move(currentStep + 1); returnFocusAfterPointer(event); }} disabled={currentStep >= sequence.length}><span aria-hidden="true">›</span><b>다음</b></button>
        <button type="button" data-game-shortcut-ignore onClick={(event) => { move(sequence.length); returnFocusAfterPointer(event); }} disabled={currentStep >= sequence.length}><span aria-hidden="true">›|</span><b>끝</b></button>
      </div>
      <div ref={trackRef} className="rotation-process-track" tabIndex={0} aria-label="시작부터 8단계까지의 도형 변화. 가로로 스크롤할 수 있습니다.">
        <ol>
          {Array.from({ length: 9 }, (_, index) => {
            const available = index <= sequence.length;
            const active = index === currentStep;
            const stepOperation = index > 0 && available ? rotationOperation(sequence[index - 1]) : null;
            return (
              <li key={index}>
                <button
                  type="button"
                  data-game-shortcut-ignore
                  ref={active ? currentCardRef : undefined}
                  className={active ? 'is-current' : ''}
                  aria-current={active ? 'step' : undefined}
                  aria-label={available ? index === 0 ? '시작 모양 보기' : `${index}단계 ${stepOperation?.label} 적용 모양 보기` : `${index}단계 비어 있음`}
                  disabled={!available}
                  onClick={(event) => { move(index); returnFocusAfterPointer(event); }}
                >
                  <span>{index === 0 ? '시작' : `${index}단계`}</span>
                  {available ? <RotationShape puzzle={puzzle} matrix={frames[index]} label={index === 0 ? '과정 시작 모양' : `${index}단계 누적 변환 모양`} /> : <i aria-hidden="true">{index}</i>}
                  <small>{index === 0 ? '원본' : stepOperation ? `${stepOperation.short} ${stepOperation.label.replace(' 45°', '')}` : '대기'}</small>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="rotation-process-note">{canShowOptimal ? '채점이 끝나 제한시간이 멈췄습니다. 천천히 비교해도 됩니다.' : guidedPacing ? '과정 재생은 조작 20회에 포함되지 않습니다.' : '과정 재생은 조작 20회에 포함되지 않지만 문제 제한시간은 계속 흐릅니다.'}</p>
    </section>
  );
}

function RotationGame({ onFinish, onClose, config, preferences, onPreviewChange }: GameProps & { config: PracticeConfig; preferences: RotationPreferences; onPreviewChange: (showPreview: boolean) => void }) {
  const { mode } = useContext(SessionModeContext);
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const [seed] = useState(newSessionSeed);
  const [simulationPhase, setSimulationPhase] = useState<'letters' | 'tiles'>('letters');
  const contentMode = mode === 'simulation' ? simulationPhase : preferences.contentMode;
  const selectedLetters = mode === 'simulation' ? ROTATION_LETTERS : preferences.selectedLetters;
  const selectedTransforms = mode === 'simulation' ? ROTATION_TRANSFORM_IDS : preferences.selectedTransforms;
  const puzzleCount = mode === 'simulation' ? 120 : config.quantity;
  const puzzles = useMemo(
    () => buildRotationPuzzles(puzzleCount, seed + (simulationPhase === 'tiles' ? 73_001 : 0), contentMode, selectedLetters, selectedTransforms),
    [contentMode, puzzleCount, seed, selectedLetters, selectedTransforms, simulationPhase],
  );
  const [round, setRound] = useState(0);
  const [sequence, setSequence] = useState<RotationOpId[]>([]);
  const [previewStep, setPreviewStep] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [previewSource, setPreviewSource] = useState<RotationReplaySource>('mine');
  const [clicks, setClicks] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [review, setReview] = useState<RotationReview | null>(null);
  const [locked, setLocked] = useState(false);
  const responseClock = useActiveElapsedClock();
  const resolvedRef = useRef(false);
  const finishedRef = useRef(false);
  const attemptsRef = useRef<RotationAttempt[]>([]);
  const unfinishedCountRef = useRef(0);
  const reviewAttemptsRef = useRef<RotationReviewAttempt[]>([]);
  const sequenceRef = useRef<RotationOpId[]>([]);
  const clicksRef = useRef(0);
  const eventTraceRef = useRef<RotationReviewEvent[]>([]);
  const previewUsedRef = useRef(mode === 'practice' && preferences.showPreview);
  const nextRoundRef = useRef<HTMLButtonElement>(null);
  const schedule = useManagedTimeout();
  const cancelFeedbackRef = useRef<(() => void) | null>(null);
  const puzzle = puzzles[round % puzzles.length];
  const puzzleId = puzzle.id;
  const puzzleOptimalLength = puzzle.optimal.length;
  const puzzleRef = useRef(puzzle);
  const roundRef = useRef(round);
  const remaining = Math.max(0, 20 - clicks);
  const processPreviewEnabled = mode === 'practice' && (preferences.showPreview || Boolean(review));
  const replaySequence = review && previewSource === 'optimal' ? puzzle.optimal : sequence;
  const replayFrames = useMemo(() => rotationSequenceFrames(replaySequence), [replaySequence]);
  const boundedPreviewStep = Math.min(previewStep, replaySequence.length);
  const previewMatrix = processPreviewEnabled ? replayFrames[boundedPreviewStep] : IDENTITY_MATRIX;

  function resultFromAttempts() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    cancelFeedbackRef.current?.();
    cancelFeedbackRef.current = null;
    const attempts = attemptsRef.current;
    const correctAttempts = attempts.filter((attempt) => attempt.correct);
    const letters = attempts.filter((attempt) => attempt.kind === 'letter');
    const tiles = attempts.filter((attempt) => attempt.kind === 'tiles');
    const optimalTotal = correctAttempts.reduce((sum, attempt) => sum + attempt.optimal, 0);
    const editTotal = correctAttempts.reduce((sum, attempt) => sum + attempt.edits, 0);
    const averageExtra = correctAttempts.length ? correctAttempts.reduce((sum, attempt) => sum + attempt.extra, 0) / correctAttempts.length : 0;
    const typeAccuracy = (items: RotationAttempt[]) => items.length ? Math.round((items.filter((item) => item.correct).length / items.length) * 100) : '—';
    const transformStats = rotationTransformGroups.flatMap((group) => {
      const items = attempts.filter((attempt) => rotationTransformDefinition(attempt.transformId).groupId === group.id);
      return items.length ? [{ label: group.label, attempts: items.length, accuracy: Number(typeAccuracy(items)) }] : [];
    }).sort((left, right) => left.accuracy - right.accuracy || right.attempts - left.attempts);
    const weakestTransform = transformStats[0];
    const exactTransformStats = rotationTransformDefinitions.flatMap((definition) => {
      const items = attempts.filter((attempt) => attempt.transformId === definition.id);
      return items.length ? [{ label: definition.label, attempts: items.length, accuracy: Number(typeAccuracy(items)) }] : [];
    }).sort((left, right) => left.accuracy - right.accuracy || right.attempts - left.attempts);
    const weakestExactTransform = exactTransformStats[0];
    // 다 맞힌 유형을 약점이라고 적지 않는다.
    const weakestLabel = (stat?: { label: string; attempts: number; accuracy: number }) => !stat ? '—' : stat.accuracy >= 100 ? '없음' : `${stat.label} ${stat.accuracy}% (${stat.attempts}문제)`;
    onFinish(resultFor('rotation', correctAttempts.length, attempts.length, attempts.filter((attempt) => attempt.responded).map((attempt) => attempt.rt), attempts.length - correctAttempts.length, {
      attemptCount: attempts.length,
      ...(mode === 'simulation' ? { rotationPhaseCount: 2, rotationPhaseDurationMs: ROTATION_PHASE_MS, unfinishedCount: unfinishedCountRef.current } : {}),
      clickEfficiency: editTotal ? `${Math.round((optimalTotal / editTotal) * 100)}%` : '—',
      averageExtraClicks: correctAttempts.length ? averageExtra.toFixed(1) : '—',
      letterAccuracy: typeof typeAccuracy(letters) === 'number' ? `${typeAccuracy(letters)}%` : '—',
      tileAccuracy: typeof typeAccuracy(tiles) === 'number' ? `${typeAccuracy(tiles)}%` : '—',
      weakestTransform: weakestLabel(weakestTransform),
      weakestExactTransform: weakestLabel(weakestExactTransform),
      ...(mode === 'practice' ? { previewUsed: previewUsedRef.current ? '사용' : '숨김' } : {}),
    }, compactReviewPayload('rotation', reviewAttemptsRef.current)));
  }

  function clearRoundState() {
    cancelFeedbackRef.current?.();
    cancelFeedbackRef.current = null;
    setSequence([]);
    sequenceRef.current = [];
    setPreviewStep(0);
    setPreviewPlaying(false);
    setPreviewSource('mine');
    setClicks(0);
    clicksRef.current = 0;
    eventTraceRef.current = [];
    setFeedback('');
    setAnnouncement('');
    setReview(null);
    setLocked(false);
  }

  function advanceRound() {
    if (finishedRef.current) return;
    if (mode === 'practice' && round >= puzzles.length - 1) { resultFromAttempts(); return; }
    clearRoundState();
    setRound((value) => value + 1);
  }

  function createRotationEvent(action: RotationReviewAction, nextSequence: readonly RotationOpId[], chargedClicks: number): RotationReviewEvent {
    const currentPuzzle = puzzleRef.current;
    const correction = shortestRotationCorrection(currentPuzzle, matrixForRotationSequence(nextSequence), currentPuzzle.target);
    const eventIndex = eventTraceRef.current.length;
    return {
      index: eventIndex,
      action,
      elapsedMs: Math.round(responseClock.elapsed()),
      chargedClicks,
      remainingOptimal: correction.length,
      inefficient: action !== 'start' && chargedClicks + correction.length > currentPuzzle.optimal.length,
    };
  }

  function appendRotationEvent(action: RotationReviewAction, nextSequence = sequenceRef.current, chargedClicks = clicksRef.current) {
    const event = createRotationEvent(action, nextSequence, chargedClicks);
    eventTraceRef.current = [...eventTraceRef.current, event];
    return event;
  }

  function recordAttempt(ok: boolean, timedOut = false, usedOverride?: number, editsOverride?: number, includeInScore = true, phaseEnded = false) {
    if (resolvedRef.current) return null;
    resolvedRef.current = true;
    const currentPuzzle = puzzleRef.current;
    const currentRound = roundRef.current;
    const reviewIndex = reviewAttemptsRef.current.length;
    const finalSequence = [...sequenceRef.current];
    const used = usedOverride ?? finalSequence.length;
    const optimal = currentPuzzle.optimal.length;
    const attempt: RotationAttempt = {
      kind: currentPuzzle.kind,
      transformId: currentPuzzle.transformId,
      correct: ok,
      used,
      edits: editsOverride ?? clicksRef.current,
      optimal,
      extra: ok ? Math.max(0, used - optimal) : 0,
      rt: phaseEnded
        ? Math.round(responseClock.elapsed())
        : timedOut ? (mode === 'simulation' ? ROTATION_PHASE_MS : config.paceMs) : Math.round(responseClock.elapsed()),
      responded: !timedOut,
    };
    if (includeInScore) attemptsRef.current.push(attempt);
    const correction = shortestRotationCorrection(currentPuzzle, matrixForRotationSequence(finalSequence), currentPuzzle.target);
    const errorCodes: string[] = [];
    // 실전형 구간 끝에 열려 있던 문제는 미완료로 복습에만 남긴다.
    // 그 구간에서 한 문제도 제출하지 않았을 때만 시간 초과로 채점한다(shouldScoreRotationPhaseEnd).
    const terminalAction = eventTraceRef.current.at(-1)?.action;
    if (phaseEnded && includeInScore) errorCodes.push('timeout');
    if (!phaseEnded) {
      if (timedOut) errorCodes.push('timeout');
      if (terminalAction === 'budget') errorCodes.push('rotation-budget');
      if (!ok && !timedOut && terminalAction !== 'budget') {
        errorCodes.push(classifyRotationError(currentPuzzle, finalSequence));
      }
      if (ok && used > optimal) errorCodes.push('rotation-redundant');
      if (eventTraceRef.current.some((event) => event.action === 'undo' || event.action === 'reset')) errorCodes.push('rotation-editing');
    }
    const status = phaseEnded ? includeInScore ? 'error' : 'neutral' : ok ? errorCodes.length ? 'neutral' : 'correct' : 'error';
    const explanation = phaseEnded
      ? includeInScore
        ? '이 단계에서 제출한 문제가 하나도 없어 열려 있던 문제를 시간 초과로 셌습니다.'
        : `단계가 끝날 때 ${(attempt.rt / 1000).toFixed(1)}초째 풀고 있던 문제입니다. 미완료로만 적고 정확도에서는 뺐습니다.${attempt.rt < ROTATION_PHASE_END_MIN_EXPOSURE_MS ? '' : correction.length ? ` 목표까지 최소 ${correction.length}회 조작이 남아 있었습니다.` : ' 모양은 이미 목표와 같았습니다.'}`
      : timedOut && !correction.length
      ? '모양은 목표와 같았지만 제출하기 전에 시간이 끝났습니다. 다음에는 모양이 맞으면 바로 제출하세요.'
      : timedOut
      ? `시간 종료 시점의 모양에서 목표까지 최소 ${correction.length}회 보정이 필요했습니다.`
      : terminalAction === 'budget'
        ? `20회 조작을 사용한 시점의 모양에서 목표까지 최소 ${correction.length}회 보정이 필요했습니다.`
        : ok && errorCodes.includes('rotation-redundant')
          ? `모양은 맞았지만 최소 조작 예시보다 ${used - optimal}단계 더 사용했습니다.`
          : ok && attempt.edits > optimal
            ? `최종 답은 최소 조작이지만 지움과 초기화까지 합쳐 ${attempt.edits}회 눌렀습니다.`
          : ok
            ? '목표 모양을 최소 조작 수로 완성했습니다.'
            : `최종 모양에서 목표까지 가능한 최소 보정 예시는 ${rotationSequenceText(correction)}입니다.`;
    reviewAttemptsRef.current.push({
      kind: 'rotation',
      id: `rotation-${simulationPhase}-${currentRound}`,
      index: reviewIndex,
      status,
      errorCodes: [...new Set(errorCodes)],
      title: `${currentPuzzle.kind === 'letter' ? '알파벳' : '4×4 격자'} ${currentRound + 1}번 · ${rotationTransformGroup(rotationTransformDefinition(currentPuzzle.transformId).groupId).label}`,
      prompt: `${currentPuzzle.kind === 'letter' ? `알파벳 ${currentPuzzle.letter}` : '4×4 격자 도형'} · ${rotationTransformDefinition(currentPuzzle.transformId).label}`,
      expected: `최소 조작 예시 ${rotationSequenceText(currentPuzzle.optimal)}`,
      selected: rotationSequenceText(finalSequence),
      explanation,
      rtMs: attempt.rt,
      ...(phaseEnded ? includeInScore ? { phaseEnded: true } : { phaseEnded: true, scored: false as const } : {}),
      puzzle: {
        kind: currentPuzzle.kind,
        baseId: currentPuzzle.baseId,
        transformId: currentPuzzle.transformId,
        ...(currentPuzzle.letter ? { letter: currentPuzzle.letter } : {}),
        ...(currentPuzzle.pattern ? { pattern: [...currentPuzzle.pattern] } : {}),
        target: [...currentPuzzle.target] as RotationMatrix,
        optimal: [...currentPuzzle.optimal],
      },
      submitted: finalSequence,
      correction,
      events: eventTraceRef.current.map((event) => ({ ...event })),
      firstInefficientEvent: eventTraceRef.current.find((event) => event.inefficient)?.index ?? null,
    });
    return attempt;
  }

  function resolveAnswer(ok: boolean, timedOut = false, options?: { used?: number; edits?: number; budgetExhausted?: boolean }) {
    const terminalAction: RotationReviewAction = options?.budgetExhausted ? 'budget' : timedOut ? 'timeout' : 'submit';
    if (eventTraceRef.current.at(-1)?.action !== terminalAction) appendRotationEvent(terminalAction);
    const attempt = recordAttempt(ok, timedOut, options?.used, options?.edits);
    if (!attempt) return;
    setPreviewPlaying(false);
    setLocked(true);
    if (mode === 'simulation') {
      setFeedback(options?.budgetExhausted ? '20회 조작을 모두 사용했습니다.' : ok ? '정답' : '오답');
      cancelFeedbackRef.current = schedule(() => {
        cancelFeedbackRef.current = null;
        advanceRound();
      }, ROTATION_FEEDBACK_HOLD_MS);
      return;
    }
    const message = options?.budgetExhausted
      ? '20회 조작을 모두 사용해 빈 답안이 되었습니다. 최소 조작 순서를 확인하세요.'
      : timedOut && rotationShapeMatches(puzzleRef.current, sequenceRef.current)
      ? '시간이 끝났습니다. 모양은 맞았지만 제출하지 못했습니다.'
      : timedOut
      ? '시간이 끝났습니다. 최소 조작 순서를 확인하세요.'
      : ok && attempt.extra === 0 && attempt.edits > attempt.optimal
        ? `정답 · 최종 답은 최소 ${attempt.optimal}회, 실제로는 ${attempt.edits}회 눌렀습니다.`
      : ok && attempt.extra === 0
        ? `정답 · 최소 ${attempt.optimal}회로 해결했습니다.`
        : ok
          ? `정답 · 최소보다 ${attempt.extra}회 더 사용했습니다.`
          : rotationWrongMessage[classifyRotationError(puzzleRef.current, sequenceRef.current)];
    setFeedback(message);
    setPreviewSource('optimal');
    setPreviewStep(0);
    setReview({ ...attempt, timedOut, budgetExhausted: options?.budgetExhausted });
  }

  useLayoutEffect(() => {
    puzzleRef.current = puzzle;
  }, [puzzle]);

  useLayoutEffect(() => {
    roundRef.current = round;
    responseClock.restart();
    // 이전 문제의 제출과 구간 타이머가 같은 순간 겹쳐도, 새 문제가 실제 렌더된 뒤에만 다시 미해결 상태가 된다.
    resolvedRef.current = false;
    sequenceRef.current = [];
    clicksRef.current = 0;
    eventTraceRef.current = [{ index: 0, action: 'start', elapsedMs: 0, chargedClicks: 0, remainingOptimal: puzzleOptimalLength, inefficient: false }];
  }, [mode, puzzleId, puzzleOptimalLength, responseClock, round, simulationPhase]);
  usePausableTimeout(() => resolveAnswer(false, true), config.paceMs, mode === 'practice' && !locked && !guidedPacing, `practice-${round}-${puzzle.id}`);

  usePausableTimeout(() => {
      if (!resolvedRef.current) {
        appendRotationEvent('timeout');
        const exposureMs = responseClock.elapsed();
        const phaseKind = simulationPhase === 'letters' ? 'letter' : 'tiles';
        const includeInScore = shouldScoreRotationPhaseEnd(exposureMs, attemptsRef.current.filter((attempt) => attempt.kind === phaseKind).length);
        if (!includeInScore && exposureMs >= ROTATION_PHASE_END_MIN_EXPOSURE_MS) unfinishedCountRef.current += 1;
        recordAttempt(false, true, undefined, undefined, includeInScore, true);
      }
      if (simulationPhase === 'letters') {
        setSimulationPhase('tiles');
        setRound(0);
        clearRoundState();
      } else resultFromAttempts();
  }, ROTATION_PHASE_MS, mode === 'simulation', `simulation-${simulationPhase}`);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const applyPreference = () => {
      const reduced = query.matches || document.documentElement.dataset.motion === 'reduce';
      setReducedMotion(reduced);
      if (reduced) setPreviewPlaying(false);
    };
    const update = () => applyPreference();
    const preferenceObserver = new MutationObserver(applyPreference);
    const frame = window.requestAnimationFrame(applyPreference);
    query.addEventListener('change', update);
    preferenceObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
    return () => {
      window.cancelAnimationFrame(frame);
      query.removeEventListener('change', update);
      preferenceObserver.disconnect();
    };
  }, []);

  usePausableTimeout(() => {
    const nextStep = boundedPreviewStep + 1;
    setPreviewStep(nextStep);
    if (nextStep >= replaySequence.length) setPreviewPlaying(false);
  }, 700, !reducedMotion && previewPlaying && processPreviewEnabled && boundedPreviewStep < replaySequence.length, `replay-${previewSource}-${boundedPreviewStep}-${replaySequence.length}`);

  useEffect(() => {
    if (!review || isPaused) return;
    const frame = window.requestAnimationFrame(() => {
      nextRoundRef.current?.focus({ preventScroll: true });
      // 결과와 다음 버튼이 접힌 아래쪽에 있으면 본문만 필요한 만큼 내린다. 이미 보이면 움직이지 않는다.
      nextRoundRef.current?.closest('.rotation-review')?.scrollIntoView({ block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isPaused, review]);

  function addOperation(id: RotationOpId) {
    const currentSequence = sequenceRef.current;
    const currentClicks = clicksRef.current;
    if (locked || resolvedRef.current || currentClicks >= 20 || currentSequence.length >= 8) return;
    const nextSequence = [...currentSequence, id];
    const nextLength = nextSequence.length;
    const nextClicks = currentClicks + 1;
    sequenceRef.current = nextSequence;
    clicksRef.current = nextClicks;
    appendRotationEvent(id, nextSequence, nextClicks);
    setSequence(nextSequence);
    setPreviewSource('mine');
    setPreviewStep(nextLength);
    setPreviewPlaying(false);
    setClicks(nextClicks);
    setAnnouncement(`${rotationOperation(id).label} 추가, ${nextLength}단계 입력, ${20 - nextClicks}회 남음${nextLength === 8 ? '. 입력 8칸이 모두 찼습니다. 한 단계를 지우거나 제출하세요.' : ''}`);
  }
  function undoOperation() {
    const currentSequence = sequenceRef.current;
    const currentClicks = clicksRef.current;
    if (!currentSequence.length || locked || resolvedRef.current || currentClicks >= 20) return;
    const nextSequence = currentSequence.slice(0, -1);
    const nextClicks = currentClicks + 1;
    sequenceRef.current = nextSequence;
    clicksRef.current = nextClicks;
    appendRotationEvent('undo', nextSequence, nextClicks);
    setSequence(nextSequence);
    setPreviewSource('mine');
    setPreviewStep(nextSequence.length);
    setPreviewPlaying(false);
    setClicks(nextClicks);
    setAnnouncement(`마지막 조작 삭제, ${nextSequence.length}단계 입력, ${20 - nextClicks}회 남음`);
    if (nextClicks === 20 && nextSequence.length === 0) resolveAnswer(false, false, { used: 0, edits: nextClicks, budgetExhausted: true });
  }
  function resetOperations() {
    const currentSequence = sequenceRef.current;
    const currentClicks = clicksRef.current;
    if (!currentSequence.length || locked || resolvedRef.current || currentClicks >= 20) return;
    const nextClicks = currentClicks + 1;
    sequenceRef.current = [];
    clicksRef.current = nextClicks;
    appendRotationEvent('reset', [], nextClicks);
    setSequence([]);
    setPreviewSource('mine');
    setPreviewStep(0);
    setPreviewPlaying(false);
    setClicks(nextClicks);
    setAnnouncement(`전체 입력 초기화, ${20 - nextClicks}회 남음`);
    if (nextClicks === 20) resolveAnswer(false, false, { used: 0, edits: nextClicks, budgetExhausted: true });
  }
  function submit() {
    if (!sequenceRef.current.length || locked || resolvedRef.current) return;
    resolveAnswer(rotationShapeMatches(puzzle, sequenceRef.current));
  }

  const onRotationKey = useEffectEvent((event: KeyboardEvent) => {
    if (isPaused || event.repeat || shouldIgnoreGameShortcut(event)) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest('button')) return;
    const operation = rotationOperations.find((item) => item.key === event.key);
    if (operation) { event.preventDefault(); addOperation(operation.id); return; }
    if (event.key === 'Backspace') { event.preventDefault(); undoOperation(); return; }
    if (event.key === 'Delete') { event.preventDefault(); resetOperations(); return; }
    if (event.key === 'Enter') { event.preventDefault(); if (review) advanceRound(); else submit(); }
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onRotationKey(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const currentPhase = simulationPhase === 'letters' ? '알파벳' : '4×4 격자 도형';
  const sequenceStatus = `${sequence.length}/8단계 · ${remaining}/20회 남음`;
  function changePreviewSource(source: RotationReplaySource) {
    setPreviewSource(source);
    setPreviewStep(0);
    setPreviewPlaying(false);
  }
  function changePreviewPlaying(playing: boolean) {
    if (!playing) { setPreviewPlaying(false); return; }
    if (reducedMotion) return;
    if (!replaySequence.length) return;
    if (boundedPreviewStep >= replaySequence.length) setPreviewStep(0);
    setPreviewPlaying(true);
  }
  function toggleProcessPreview() {
    const next = !preferences.showPreview;
    if (next) previewUsedRef.current = true;
    setPreviewPlaying(false);
    setPreviewSource('mine');
    setPreviewStep(next ? sequence.length : 0);
    onPreviewChange(next);
    setAnnouncement(next ? '단계별 과정 예시를 켰습니다.' : '단계별 과정 예시를 숨겼습니다. 제출 후 최소 풀이 예시는 계속 표시됩니다.');
  }
  const accessibleRotationStatus = announcement || `${mode === 'simulation' ? currentPhase : `${round + 1}번 문제`} 시작. ${puzzle.kind === 'letter' ? `알파벳 ${puzzle.letter}` : '4×4 격자 도형'}, 목표 방향은 ${rotationMatrixDescription(puzzle.target)}`;
  return (
    <GameFrame gameId="rotation" current={mode === 'simulation' ? (simulationPhase === 'letters' ? 1 : 2) : round + 1} total={mode === 'simulation' ? 2 : puzzles.length} helper="1·2 회전 · 3·4 반전 · Backspace 지움 · Delete 초기화 · Enter 제출" simulationHelper="정오 최대 1초 표시 · 단계 종료 우선 · 단계 시간은 계속 흐릅니다" feedback={feedback} showFeedbackInSimulation statusMessage={accessibleRotationStatus} onClose={onClose}>
      <div className="rotation-stage-layout">
        {mode === 'simulation' ? <div className="rotation-phase-banner"><span>실전형 단계 {simulationPhase === 'letters' ? '1' : '2'} / 2</span><b>{currentPhase}</b><small>훈련용 3분 구간 · 문항별 20회도 앱 자체 한도</small></div> : <div className="rotation-practice-banner"><b>{puzzle.kind === 'letter' ? '알파벳' : '4×4 격자 도형'}</b>{review ? <span className="rotation-review-preview-label">제출 후 최소 풀이 예시</span> : <button type="button" data-game-shortcut-ignore aria-pressed={preferences.showPreview} onClick={(event) => { toggleProcessPreview(); restoreGameShortcutFocus(event.currentTarget); }}><span>조작 과정 예시</span><b>{preferences.showPreview ? '켜짐' : '꺼짐'}</b></button>}<small>비대칭 특징 2곳 → 45° 눈금 → 거울상</small></div>}
      {!review && (guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중 · 조작을 확인한 뒤 직접 제출하세요</p> : <DeadlineBar key={mode === 'simulation' ? simulationPhase : round} duration={mode === 'simulation' ? ROTATION_PHASE_MS : config.paceMs} label={mode === 'simulation' ? `${currentPhase} 단계 남은 시간` : '문제 제한시간'} />)}
      <div className="rotation-comparison">
        <article className={processPreviewEnabled ? 'is-preview' : ''}><span>{processPreviewEnabled ? `${previewSource === 'optimal' ? '최소 과정' : '현재 풀이'} · ${boundedPreviewStep}/${replaySequence.length}` : '시작'}</span><RotationShape key={puzzle.id} puzzle={puzzle} matrix={previewMatrix} label={`${processPreviewEnabled ? `${boundedPreviewStep}단계 누적 조작이 반영된` : '시작'} ${puzzle.kind === 'letter' ? `알파벳 ${puzzle.letter}` : '4×4 격자 도형'}. 현재 방향은 ${rotationMatrixDescription(previewMatrix)}`} /></article>
        <b aria-hidden="true">→</b>
        <article><span>목표</span><RotationShape key={puzzle.id} puzzle={puzzle} matrix={puzzle.target} label={`목표 ${puzzle.kind === 'letter' ? `알파벳 ${puzzle.letter}` : '4×4 격자 도형'}. 목표 방향은 ${rotationMatrixDescription(puzzle.target)}`} /></article>
      </div>
      <div className="rotation-controls">
        <div className="rotation-control-head"><div><b>변환 선택</b><small>최대 8단계 · 앱 훈련값은 문항마다 조작 20회</small></div><span className={remaining <= 5 ? 'is-low' : ''}>{sequenceStatus}</span></div>
        <div className="rotation-op-grid">{rotationOperations.map((operation) => <button type="button" key={operation.id} disabled={locked || remaining === 0 || sequence.length >= 8} onClick={(event) => { addOperation(operation.id); restoreGameShortcutFocus(event.currentTarget); }} aria-label={`${operation.key}번 ${operation.label}`}><kbd>{operation.key}</kbd><b aria-hidden="true">{operation.short}</b><span>{operation.label}</span></button>)}</div>
        {processPreviewEnabled ? (
          <RotationProcessPreview
            puzzle={puzzle}
            sequence={replaySequence}
            frames={replayFrames}
            currentStep={boundedPreviewStep}
            playing={previewPlaying}
            source={previewSource}
            canShowOptimal={Boolean(review)}
            reducedMotion={reducedMotion}
            guidedPacing={guidedPacing}
            onStepChange={setPreviewStep}
            onPlayingChange={changePreviewPlaying}
            onSourceChange={changePreviewSource}
          />
        ) : <div className="operation-sequence"><span>입력 순서</span><ol aria-label="입력한 변환 순서">{Array.from({ length: 8 }, (_, index) => <li className={sequence[index] ? 'filled' : ''} key={index}><span>{index + 1}</span><b>{sequence[index] ? rotationOperation(sequence[index]).short : ''}</b><small>{sequence[index] ? rotationOperation(sequence[index]).label.replace(' 45°', '') : '비어 있음'}</small></li>)}</ol></div>}
        <div className="rotation-click-meter" role="progressbar" aria-label="남은 조작 기회" aria-valuemin={0} aria-valuemax={20} aria-valuenow={remaining} aria-valuetext={`20회 중 ${remaining}회 남음`}><i style={{ width: `${remaining * 5}%` }} /></div>
        <div className="rotation-submit-row"><span>남은 조작 <b>{remaining}</b><small>/ 20</small></span><button type="button" onClick={(event) => { undoOperation(); restoreGameShortcutFocus(event.currentTarget); }} disabled={!sequence.length || locked || remaining <= 0}>하나 지움 <kbd>⌫</kbd></button><button type="button" onClick={(event) => { resetOperations(); restoreGameShortcutFocus(event.currentTarget); }} disabled={!sequence.length || locked || remaining <= 0}>전체 초기화 <kbd>Del</kbd></button><button type="button" className="primary-submit" onClick={submit} disabled={!sequence.length || locked}>답안 제출 <kbd>Enter</kbd></button></div>
      </div>
      {review && (
        <section className={`rotation-review ${review.correct ? 'is-correct' : 'is-wrong'}`} aria-label="문제 풀이 결과">
          <header><div><span>{review.correct ? '정답' : review.timedOut ? '시간 초과' : review.budgetExhausted ? '조작 소진' : '오답'}</span><b>{review.correct ? `모양 일치 · 최소보다 +${review.extra}회` : review.timedOut && rotationShapeMatches(puzzle, sequence) ? '모양은 맞았지만 제출 전에 시간이 끝남' : '목표 모양과 불일치'}</b></div><dl><div><dt>최소</dt><dd>{review.optimal}회</dd></div><div><dt>최종 단계</dt><dd>{review.used}회</dd></div><div><dt>편집 조작</dt><dd>{review.edits}회</dd></div></dl></header>
          <div className="rotation-answer-compare"><div><span>내 입력</span><b>{rotationSequenceText(sequence)}</b></div><div><span>최소 조작 예시</span><b>{rotationSequenceText(puzzle.optimal)}</b></div></div>
          <button ref={nextRoundRef} type="button" className="primary-submit" onClick={advanceRound}>{round >= puzzles.length - 1 ? '결과 보기' : '다음 문제'} <span>→</span></button>
        </section>
      )}
      </div>
    </GameFrame>
  );
}

const personNames = ['친구 1', '친구 2', '친구 3'];
const foodSpritePosition = new Map<string, { column: number; row: number }>(APPOINTMENT_FOODS.map((food, index) => [food, { column: index % 6, row: Math.floor(index / 6) }]));

function FoodStimulus({ value }: { value: string }) {
  const position = foodSpritePosition.get(value) ?? { column: 0, row: 0 };
  const style = { '--food-x': `${(position.column / 5) * 100}%`, '--food-y': `${(position.row / 3) * 100}%` } as CSSProperties;
  return <span className="food-sprite" style={style} aria-hidden="true" />;
}

function BusStimulus({ value }: { value: string }) {
  return <span className="bus-stimulus" aria-hidden="true"><i className="bus-window" /><i className="bus-door" /><b>{value}</b><i className="bus-wheel bus-wheel-left" /><i className="bus-wheel bus-wheel-right" /></span>;
}

function PersonMemory({ trial, person }: { trial: AppointmentTrial; person: number }) {
  const { mode } = useContext(SessionModeContext);
  const values = trial.people[person];
  if (trial.kind === 'location') return <div className="location-memory" role="img" aria-label={`선호 위치 ${values.map((value) => appointmentItemLabel('location', value)).join(', ')}`}>{APPOINTMENT_LOCATIONS.map((id, index) => <i aria-hidden="true" className={values.includes(id) ? 'selected' : ''} key={id}><b>{APPOINTMENT_LOCATION_LABELS[index]}</b><small>{Math.floor(index / 4) + 1}-{(index % 4) + 1}</small></i>)}</div>;
  if (trial.kind === 'food') return <div className="food-memory" role="img" aria-label={`선호 메뉴 ${values.join(', ')}`}>{values.map((value) => <span className="food-card" key={value}><FoodStimulus value={value} /><b className={mode === 'simulation' ? 'sr-only' : ''}>{value}</b></span>)}</div>;
  if (trial.kind === 'bus') return <div className={`bus-memory ${mode === 'simulation' ? 'is-simulation' : ''}`} role="img" aria-label={`탑승 버스 ${values.join(', ')}번`}>{values.map((value) => <span className="bus-card" key={value}><BusStimulus value={value} /><b className={mode === 'simulation' ? 'sr-only' : ''}>{value}번</b></span>)}</div>;
  const visibleDays = mode === 'simulation' ? values : APPOINTMENT_WEEKDAYS;
  return <div className={`day-memory ${mode === 'simulation' ? 'is-compact' : ''}`} role="img" aria-label={`가능한 요일 ${values.join(', ')}`}>{visibleDays.map((value) => <span className={values.includes(value) ? 'selected' : ''} key={value}><small>{value}</small><b aria-hidden="true">{values.includes(value) ? '✓' : ''}</b></span>)}</div>;
}

function AppointmentRoundRail({ currentRound, selectedRounds }: { currentRound: number; selectedRounds: readonly AppointmentKind[] }) {
  return (
    <ol className="appointment-round-rail" aria-label={`현재 ${currentRound}라운드`}>
      {APPOINTMENT_ROUNDS.map((round) => {
        const selected = selectedRounds.includes(round.kind);
        const stateClass = round.number === currentRound ? 'is-current' : selected && round.number < currentRound ? 'is-done' : '';
        return <li className={`${stateClass} ${selected ? 'is-selected' : 'is-skipped'}`.trim()} key={round.kind}><span>{round.number}</span><b>{round.shortLabel}</b></li>;
      })}
    </ol>
  );
}

function AppointmentChoices({ trial, locked, settling, showNumberShortcuts, onChoose }: { trial: AppointmentTrial; locked: boolean; settling: boolean; showNumberShortcuts: boolean; onChoose: (value: string) => void }) {
  const { mode } = useContext(SessionModeContext);
  function moveChoiceFocus(event: ReactKeyboardEvent<HTMLFieldSetElement>) {
    if (shouldIgnoreGameShortcut(event.nativeEvent)) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const current = event.target instanceof HTMLElement ? event.target.closest<HTMLButtonElement>('button') : null;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const index = current ? buttons.indexOf(current) : -1;
    if (index < 0) return;
    event.preventDefault();
    const isLocation = trial.kind === 'location';
    // 요일·메뉴·버스는 화면 폭에 따라 줄 수가 달라져서 실제로 그려진 첫 줄의 칸 수를 쓴다.
    const columns = isLocation ? 4 : buttons.filter((button) => button.offsetTop === buttons[0].offsetTop).length;
    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' ? -columns : columns;
    const next = index + delta;
    if (next < 0 || next >= buttons.length || (isLocation && Math.abs(delta) === 1 && Math.floor(next / 4) !== Math.floor(index / 4))) return;
    buttons[next].focus();
  }
  if (trial.kind === 'location') return <fieldset className="appointment-choice-grid location-choice-grid" onKeyDown={moveChoiceFocus}><legend className="sr-only">세 사람에게 공통된 위치 선택. 방향키로 격자를 이동하고 Enter로 선택합니다.</legend>{trial.choices.map((value, index) => <button type="button" disabled={locked} aria-disabled={settling} aria-label={appointmentItemLabel('location', value)} onKeyDown={(event) => { if (event.repeat && event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault(); }} onClick={() => onChoose(value)} key={value}><span aria-hidden="true" /><b>{APPOINTMENT_LOCATION_LABELS[index]}</b><small aria-hidden="true">{Math.floor(index / 4) + 1}-{(index % 4) + 1}</small></button>)}</fieldset>;
  return (
    <fieldset className={`appointment-choice-grid ${trial.kind}-choice-grid ${mode === 'simulation' ? 'is-simulation' : ''}`} onKeyDown={moveChoiceFocus}>
      <legend className="sr-only">{trial.title} 방향키로 이동하고 Enter로 선택합니다.</legend>
      {trial.choices.map((value, index) => <button type="button" disabled={locked} aria-disabled={settling} aria-label={trial.kind === 'bus' ? `${value}번` : value} onKeyDown={(event) => { if (event.repeat && event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault(); }} onClick={() => onChoose(value)} key={value}>{showNumberShortcuts && <small>{index + 1}</small>}{trial.kind === 'food' && <FoodStimulus value={value} />}{trial.kind === 'bus' && mode === 'practice' && <BusStimulus value={value} />}<b className={trial.kind === 'food' && mode === 'simulation' ? 'sr-only' : ''}>{trial.kind === 'bus' ? `${value}번` : value}</b></button>)}
    </fieldset>
  );
}

function AppointmentGame({ onFinish, onClose, config, preferences }: GameProps & { config: PracticeConfig; preferences: AppointmentPreferences }) {
  const { mode } = useContext(SessionModeContext);
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const [seed] = useState(newSessionSeed);
  const selectedRounds = mode === 'simulation' ? APPOINTMENT_KIND_ORDER : preferences.selectedRounds;
  const trials = useMemo(() => mode === 'simulation'
    ? buildAppointmentSimulationTrials(seed)
    : buildAppointmentTrials(config.quantity, seed, selectedRounds), [config.quantity, mode, seed, selectedRounds]);
  const [trialIndex, setTrialIndex] = useState(0);
  const [person, setPerson] = useState(0);
  const [phase, setPhase] = useState<'roundIntro' | 'stimulus' | 'answer'>('roundIntro');
  const [correct, setCorrect] = useState(0);
  const [errors, setErrors] = useState(0);
  const [rts, setRts] = useState<number[]>([]);
  const [feedback, setFeedback] = useState('');
  const [locked, setLocked] = useState(false);
  const [presentationAdvanceLocked, setPresentationAdvanceLocked] = useState(false);
  const responseClock = useActiveElapsedClock();
  const answerResolvedRef = useRef(false);
  const personAdvanceRef = useRef('');
  const presentationAdvanceLockRef = useRef(false);
  const outcomesRef = useRef<AppointmentOutcome[]>([]);
  const reviewAttemptsRef = useRef<GenericReviewAttempt[]>([]);
  const phaseContainerRef = useRef<HTMLDivElement>(null);
  const schedule = useManagedTimeout();
  const trial = trials[trialIndex];
  const presentationMs = mode === 'simulation' ? APPOINTMENT_SIMULATION_PERSON_MS : config.paceMs;
  const answerLimit = mode === 'simulation' ? APPOINTMENT_SIMULATION_ANSWER_MS : appointmentPracticeAnswerMs(config.paceMs);

  function lockAdvanceBriefly() {
    presentationAdvanceLockRef.current = true;
    setPresentationAdvanceLocked(true);
    schedule(() => {
      presentationAdvanceLockRef.current = false;
      setPresentationAdvanceLocked(false);
    }, PRESENTATION_ADVANCE_LOCK_MS);
  }

  function beginRound() {
    personAdvanceRef.current = '';
    setPerson(0);
    setFeedback('');
    setLocked(false);
    // 연습에서는 시작 버튼 자리에 바로 다음 버튼이 놓여, 두 번째 누름이 친구 1을 넘기지 않게 막는다.
    if (mode === 'practice') lockAdvanceBriefly();
    setPhase('stimulus');
  }

  function nextPerson() {
    if (phase !== 'stimulus' || locked || presentationAdvanceLockRef.current) return;
    const transitionKey = `${trialIndex}-${person}`;
    if (personAdvanceRef.current === transitionKey) return;
    personAdvanceRef.current = transitionKey;
    lockAdvanceBriefly();
    if (person < 2) setPerson((value) => value + 1);
    else {
      answerResolvedRef.current = false;
      responseClock.restart();
      setPhase('answer');
    }
  }

  usePausableTimeout(beginRound, 1600, phase === 'roundIntro' && mode === 'simulation', `round-${trialIndex}`);
  usePausableTimeout(nextPerson, presentationMs, phase === 'stimulus' && !locked && !guidedPacing, `person-${trialIndex}-${person}`);
  useEffect(() => {
    if (phase !== 'answer') return;
    answerResolvedRef.current = false;
  }, [phase, trialIndex]);
  usePausableTimeout(() => choose(null), answerLimit, phase === 'answer' && !locked && !guidedPacing, `answer-${trialIndex}`);

  useEffect(() => {
    if (isPaused) return;
    const frame = window.requestAnimationFrame(() => {
      resetWorkspaceScroll(phaseContainerRef.current);
      const workspace = phaseContainerRef.current?.closest('.game-workspace');
      const active = document.activeElement;
      if (active instanceof HTMLElement && workspace?.contains(active) && active.closest('.workspace-actions')) return;
      const selector = phase === 'answer'
        ? '.appointment-choice-grid button:not(:disabled)'
        : mode === 'practice'
          ? '.single-action'
          : 'section[tabindex="-1"]';
      phaseContainerRef.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isPaused, mode, person, phase, trialIndex]);

  // ‘질문 보기’를 두 번 누른 입력이 첫 보기로 새지 않게 한다. 숫자키와 방향키, 제한시간은 그대로다.
  // 실전형은 누르지 않아도 넘어가므로 잠그지 않는다.
  const choicesSettling = mode === 'practice' && presentationAdvanceLocked;
  function pressChoice(value: string) {
    if (mode === 'practice' && presentationAdvanceLockRef.current) return;
    choose(value);
  }

  function choose(value: string | null) {
    if (phase !== 'answer' || locked || answerResolvedRef.current) return;
    answerResolvedRef.current = true;
    setLocked(true);
    const ok = value === trial.answer;
    outcomesRef.current.push({ kind: trial.kind, result: ok ? 'correct' : value === null ? 'timeout' : 'wrong' });
    const itemLabel = (item: string) => appointmentItemLabel(trial.kind, item);
    // 요일·메뉴·버스 목록은 값만으로 읽히고, 위치만 칸 이름과 좌표가 필요하다.
    const factValues = (items: string[]) => trial.kind === 'location' ? items.map(itemLabel) : items;
    const rt = Math.round(responseClock.elapsed());
    const nextCorrect = correct + (ok ? 1 : 0);
    const nextErrors = errors + (ok ? 0 : 1);
    const nextRts = value === null ? rts : [...rts, rt];
    const errorCodes = ok ? [] : value === null ? ['timeout'] : trial.kind === 'bus' && trial.people.flat().includes(value) ? ['appointment-seen-bus'] : ['appointment-not-common'];
    reviewAttemptsRef.current.push(genericReviewAttempt({
      index: trialIndex,
      status: ok ? 'correct' : 'error',
      errorCodes,
      title: mode === 'simulation'
        ? `${trial.round}라운드 ${trial.questionInRound}번 · ${trial.kind === 'bus' ? '미탑승' : '공통 항목'}`
        : `${trial.round}유형 ${trial.questionInRound}번 · ${trial.kind === 'bus' ? '미탑승' : '공통 항목'}`,
      prompt: trial.title,
      expected: itemLabel(trial.answer),
      selected: value === null ? '응답 없음' : itemLabel(value),
      explanation: ok ? '세 사람의 조건을 정확히 적용했습니다.' : value === null ? '응답 제한시간이 끝났습니다.' : trial.kind === 'bus' ? `선택한 ${value}번은 제시 정보에 등장했습니다.` : `선택한 ${withTopicParticle(itemLabel(value))} 세 사람 모두에게 나온 항목이 아닙니다.`,
      rtMs: rt,
      facts: {
        라운드: `${trial.round} · ${trial.roundLabel}`,
        첫번째사람: factValues(trial.people[0]),
        두번째사람: factValues(trial.people[1]),
        세번째사람: factValues(trial.people[2]),
        // 규칙은 제목에 있고 요일 7개와 지도 16칸은 늘 같아서 남기지 않는다. 40문항이 모두 저장 한도 안에 들어가게 한다.
        ...(trial.kind === 'food' || trial.kind === 'bus' ? { 선택지: trial.choices } : {}),
      },
    }));
    setCorrect(nextCorrect);
    setErrors(nextErrors);
    setRts(nextRts);
    setFeedback(value === null ? '시간 초과' : ok ? '정답' : `정답은 ${itemLabel(trial.answer)}`);
    schedule(() => {
      if (trialIndex === trials.length - 1) {
        onFinish(resultFor('appointment', nextCorrect, trials.length, nextRts, nextErrors, { completedRounds: selectedRounds.length, ...appointmentOutcomeDetail(outcomesRef.current) }, compactReviewPayload('appointment', reviewAttemptsRef.current)));
        return;
      }
      const nextIndex = trialIndex + 1;
      const roundChanged = trials[nextIndex].kind !== trial.kind;
      answerResolvedRef.current = false;
      setTrialIndex(nextIndex);
      setPerson(0);
      setPhase(roundChanged ? 'roundIntro' : 'stimulus');
      setFeedback('');
      setLocked(false);
    }, mode === 'practice' ? 900 : 300);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isPaused || mode !== 'practice' || event.repeat || shouldIgnoreGameShortcut(event) || phase !== 'answer' || trial.kind === 'location') return;
      const choiceIndex = Number(event.key) - 1;
      if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= trial.choices.length) return;
      event.preventDefault();
      choose(trial.choices[choiceIndex]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const helper = mode === 'simulation'
    ? `${trial.round}라운드 · ${trial.roundLabel} · ${trial.questionInRound}/${trial.questionsInRound}`
    : `${trial.kind === 'bus' ? '본 번호를 누적해 선택지에서 제외하세요.' : '첫 두 사람의 교집합만 남겨 셋째와 비교하세요.'}${trial.kind === 'location' ? ' 방향키와 Enter로도 고를 수 있습니다.' : ' 숫자키나 방향키로도 고를 수 있습니다.'}`;
  const statusMessage = phase === 'roundIntro'
    ? `${trial.round}라운드 준비`
    : phase === 'stimulus'
      ? `${personNames[person]} 정보. ${trial.people[person].map((value) => appointmentItemLabel(trial.kind, value)).join(', ')}`
      : `정답 선택 중. ${trial.title}`;

  return (
    <GameFrame gameId="appointment" current={trialIndex + 1} total={trials.length} helper={helper} feedback={feedback} statusMessage={statusMessage} onClose={onClose}>
      <div className="appointment-shell" ref={phaseContainerRef}>
        {mode === 'practice' && <AppointmentRoundRail currentRound={trial.round} selectedRounds={selectedRounds} />}
        {mode === 'simulation' && <div className="appointment-question-progress" role="status" aria-label={`${trial.round}라운드 ${trial.roundLabel}, ${trial.questionInRound}번 문항, ${trial.questionsInRound - trial.questionInRound}문항 남음`}><span><small>{trial.round}라운드 · {trial.roundLabel}</small><b>{trial.questionInRound}</b></span><span><small>남은 문항</small><b>{trial.questionsInRound - trial.questionInRound}</b></span></div>}
        {phase === 'roundIntro' && <section className="appointment-round-intro" tabIndex={-1} aria-labelledby="appointment-round-title"><span>{selectedRounds.length === APPOINTMENT_ROUNDS.length ? `ROUND ${trial.round} / 4` : `ROUND ${trial.round} · 선택한 ${selectedRounds.length}개 중 ${selectedRounds.indexOf(trial.kind) + 1}번째`}</span><h3 id="appointment-round-title">{trial.roundLabel}</h3><p>{trial.title}</p><div><b>{trial.kind === 'bus' ? '제외 규칙' : '공통 규칙'}</b><small>{trial.kind === 'bus' ? '세 사람에게 한 번도 나오지 않은 번호' : '첫 사람 → 둘째 → 셋째의 교집합'}</small></div>{mode === 'practice' ? <button type="button" className="single-action" onClick={beginRound}>이 라운드 시작 <i>→</i></button> : <p className="auto-next">잠시 후 자동으로 시작합니다.</p>}</section>}
        {phase === 'stimulus' && <section className="appointment-stimulus" tabIndex={-1}>{guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중, 제시 제한시간 없음</p> : <DeadlineBar key={`${trialIndex}-${person}`} duration={presentationMs} label={`${personNames[person]} 정보 제시시간`} />}<div className="appointment-phase-meta"><span>{mode === 'simulation' ? `${trial.round}라운드 · ${personNames[person]}` : personNames[person]}</span><b>{person + 1} / 3</b><small>{trial.questionInRound} / {trial.questionsInRound}문항</small></div><h3>{trial.kind === 'bus' ? '이 친구가 이용한 버스를 기억하세요' : '이 친구가 고른 항목을 기억하세요'}</h3><PersonMemory trial={trial} person={person} />{mode === 'practice' ? <button type="button" className="single-action" aria-disabled={presentationAdvanceLocked} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={nextPerson}>{guidedPacing ? '내용을 들었어요 · ' : ''}{person < 2 ? '다음 친구' : '질문 보기'} <i>→</i></button> : <p className="auto-next">제시시간이 끝나면 자동으로 이동합니다.</p>}</section>}
        {phase === 'answer' && <section className="appointment-question" tabIndex={-1}>{guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중, 응답 제한시간 없음</p> : <DeadlineBar key={`${trialIndex}-answer`} duration={answerLimit} label="응답 제한시간" active={!locked} />}<div className="appointment-phase-meta"><span>{trial.kind === 'bus' ? '한 번도 안 나온 것' : '세 사람의 공통 항목'}</span><b>{mode === 'simulation' ? `${trial.round}R` : 'QUESTION'}</b><small>{trial.questionInRound} / {trial.questionsInRound}문항</small></div><h3>{trial.title}</h3><AppointmentChoices trial={trial} locked={locked} settling={choicesSettling} showNumberShortcuts={mode === 'practice'} onChoose={pressChoice} /></section>}
      </div>
    </GameFrame>
  );
}

// 마지막 확인에서 엉뚱한 곳으로 간 차량과 그 손님에 ✕ 표를 붙인다. 색이 아니라 모양으로 구분한다.
const missMarkStyle: CSSProperties = { position: 'absolute', left: -4, top: -5, width: 13, height: 13, display: 'grid', placeItems: 'center', borderRadius: 4, color: '#fff', background: '#8f2430', fontSize: 9, fontStyle: 'normal', fontWeight: 900, lineHeight: 1 };
function EdgeMarker({ side, index, vehicles, missedIds }: { side: Side; index: number; vehicles: Vehicle[]; missedIds: readonly string[] }) {
  const start = vehicles.find((vehicle) => vehicle.start.side === side && vehicle.start.index === index);
  const goal = vehicles.find((vehicle) => vehicle.goal.side === side && vehicle.goal.index === index);
  return <div className="edge-marker">{start && <span className="vehicle" style={{ '--marker': start.color } as CSSProperties}>{start.icon}<b>{start.id}</b>{missedIds.includes(start.id) && <i style={missMarkStyle} data-path-miss={start.id} aria-hidden="true">✕</i>}</span>}{goal && <span className="passenger" style={{ '--marker': goal.color } as CSSProperties}>●<b>{goal.id}</b>{missedIds.includes(goal.id) && <i style={missMarkStyle} data-path-miss={goal.id} aria-hidden="true">✕</i>}</span>}</div>;
}

function pathVehicleSummary(vehicle: Vehicle) {
  return `${vehicle.id} 차량은 ${edgeSideLabel[vehicle.start.side]} ${vehicle.start.index + 1}번에서 출발해 ${edgeSideLabel[vehicle.goal.side]} ${vehicle.goal.index + 1}번으로 이동`;
}

function PathGame({ onFinish, onClose, config }: GameProps & { config: PracticeConfig }) {
  const { mode } = useContext(SessionModeContext);
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const { path: focus } = useContext(FocusedPracticeContext);
  const [seed] = useState(newSessionSeed);
  const puzzles = useMemo(() => buildPathPuzzles(config.quantity, seed, focus), [config.quantity, focus, seed]);
  const [round, setRound] = useState(0);
  const [fences, setFences] = useState<Record<string, Fence>>({});
  const [clicks, setClicks] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [locked, setLocked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [missedIds, setMissedIds] = useState<readonly string[]>([]);
  const [pathGridFocus, setPathGridFocus] = useState<{ index: number; orientation: Fence }>({ index: 0, orientation: 'slash' });
  const responseClock = useActiveElapsedClock();
  const resolvedRef = useRef(false);
  const hadErrorRef = useRef(false);
  const functionalReachedRef = useRef(false);
  const functionalRtRef = useRef<number | null>(null);
  const interactionClicksRef = useRef(0);
  const fencesRef = useRef<Record<string, Fence>>({});
  const roundClicksRef = useRef(0);
  const cycledCellsRef = useRef(new Set<string>());
  const roundChecksRef = useRef(0);
  const scoreRef = useRef(createPathSessionScore());
  const reviewAttemptsRef = useRef<GenericReviewAttempt[]>([]);
  const pathGridRef = useRef<HTMLDivElement>(null);
  const pathGridFocusedButtonRef = useRef<HTMLButtonElement | null>(null);
  const schedule = useManagedTimeout();
  const puzzle = puzzles[round];
  const puzzleMeta = pathPuzzleMeta(puzzle);

  function recordPathReview(success: boolean, errorCode: string | null, selected: string, explanation: string) {
    const placedFences = Object.entries(fencesRef.current).sort(([left], [right]) => left.localeCompare(right)).map(([cell, fence]) => `${cell} ${fence === 'slash' ? '/' : '\\'}`);
    const answerExample = Object.entries(puzzle.correct).sort(([left], [right]) => left.localeCompare(right)).map(([cell, fence]) => `${cell} ${fence === 'slash' ? '/' : '\\'}`);
    reviewAttemptsRef.current.push(genericReviewAttempt({
      index: reviewAttemptsRef.current.length,
      status: success ? 'correct' : 'error',
      errorCodes: errorCode ? [errorCode] : [],
      title: `${round + 1}번 · ${reviewAttemptsRef.current.filter((attempt) => attempt.title.startsWith(`${round + 1}번`)).length + 1}차 확인`,
      prompt: `${puzzle.vehicles.map(pathVehicleSummary).join(' · ')} · 목표 울타리 ${puzzle.target}개`,
      expected: `모든 차량 목표 도착 · 울타리 ${puzzle.target}개`,
      selected,
      explanation,
      rtMs: Math.round(responseClock.elapsed()),
      facts: {
        울타리수: Object.keys(fencesRef.current).length,
        조작수: roundClicksRef.current,
        내배치: placedFences.length ? placedFences : ['배치 없음'],
        정답배치예시: answerExample,
        차량조건: puzzle.vehicles.map(pathVehicleSummary),
      },
    }));
  }

  function advanceRound(success: boolean, message: string, review?: { errorCode: string | null; selected: string; explanation: string }, connectedUnsubmitted = false) {
    if (locked || resolvedRef.current) return;
    resolvedRef.current = true;
    setLocked(true); setFeedback(message);
    if (review) recordPathReview(success, review.errorCode, review.selected, review.explanation);
    const responseTime = Math.round(responseClock.elapsed());
    scoreRef.current = finalizePathTrialScore(scoreRef.current, {
      success,
      hadError: hadErrorRef.current,
      functionalReached: functionalReachedRef.current || review?.errorCode === 'path-fence-count',
      functionalRtMs: functionalRtRef.current,
      responseTimeMs: responseTime,
      clicks: interactionClicksRef.current,
      extraClicks: roundClicksRef.current - pathMinimumClicks(fencesRef.current, cycledCellsRef.current),
      connectedUnsubmitted,
    });
    schedule(() => {
      if (round === puzzles.length - 1) {
        const score = scoreRef.current;
        onFinish(resultFor('path', score.correct, puzzles.length, score.rts, score.errors, { clicks: score.clicks, attemptErrors: score.attemptErrors, functionalCompleted: score.functionalCompleted, correctedAfterRetry: score.correctedAfterRetry, extraClicks: score.correct + score.correctedAfterRetry ? score.extraClicks : '—', connectedUnsubmitted: score.connectedUnsubmitted }, compactReviewPayload('path', reviewAttemptsRef.current)));
      } else { resolvedRef.current = false; hadErrorRef.current = false; functionalReachedRef.current = false; functionalRtRef.current = null; fencesRef.current = {}; roundClicksRef.current = 0; cycledCellsRef.current = new Set(); roundChecksRef.current = 0; setMissedIds([]); setRound((value) => value + 1); setFences({}); setClicks(0); setFeedback(''); setChecking(false); setLocked(false); }
    }, mode === 'practice' ? 1000 : 550);
  }

  useLayoutEffect(() => {
    resolvedRef.current = false;
    responseClock.restart();
  }, [responseClock, round]);
  useEffect(() => {
    if (locked || isPaused) return;
    const focusCurrentCell = () => {
      const choice = pathGridRef.current?.querySelector<HTMLButtonElement>(`[data-cell="${pathGridFocus.index}"][data-orientation="${pathGridFocus.orientation}"]`);
      const cycle = pathGridRef.current?.querySelector<HTMLButtonElement>(`[data-cycle-cell="${pathGridFocus.index}"]`);
      (choice && choice.offsetParent !== null ? choice : cycle)?.focus({ preventScroll: true });
    };
    const frame = window.requestAnimationFrame(focusCurrentCell);
    const compactLayout = window.matchMedia('(max-width: 900px), (pointer: coarse)');
    const restoreHiddenCellFocus = () => {
      const previous = pathGridFocusedButtonRef.current;
      const active = document.activeElement;
      // A hidden button loses native focus during the responsive control swap.
      // Do not move focus when the user is operating another visible control.
      if (previous && previous.offsetParent === null && (active === previous || active === document.body)) focusCurrentCell();
    };
    compactLayout.addEventListener('change', restoreHiddenCellFocus);
    return () => {
      window.cancelAnimationFrame(frame);
      compactLayout.removeEventListener('change', restoreHiddenCellFocus);
    };
  }, [isPaused, locked, pathGridFocus.index, pathGridFocus.orientation, round]);
  usePausableTimeout(() => {
    const connected = !functionalReachedRef.current && pathRouteResults(puzzle, fencesRef.current).every((route) => route.arrived);
    advanceRound(false, connected ? '시간 초과 · 길은 이어졌지만 경로 확인을 누르지 않았습니다.' : '시간 초과 · 다음 문제로 이동합니다.', { errorCode: 'timeout', selected: `울타리 ${Object.keys(fencesRef.current).length}개 배치`, explanation: connected ? '모든 차량이 도착하는 배치였지만 제한시간 안에 경로 확인을 누르지 않아 인정되지 않았습니다.' : '제한시간 안에 경로 확인을 완료하지 못했습니다.' }, connected);
  }, config.paceMs, !locked && !guidedPacing, round);

  function commitCellFence(row: number, col: number, value: Fence | null, cycled = false) {
    if (isPaused || locked) return;
    const key = `${row}-${col}`;
    if (cycled && value) cycledCellsRef.current.add(key); else cycledCellsRef.current.delete(key);
    const next = { ...fencesRef.current };
    if (value) next[key] = value; else delete next[key];
    fencesRef.current = next;
    setFences(next);
    const nextClicks = roundClicksRef.current + 1;
    setClicks(nextClicks);
    roundClicksRef.current = nextClicks;
    interactionClicksRef.current += 1;
  }

  function toggleCellFence(row: number, col: number, orientation: Fence) {
    const key = `${row}-${col}`;
    commitCellFence(row, col, nextFenceValue(fencesRef.current[key], orientation) ?? null);
  }

  function cycleCellFence(row: number, col: number) {
    const current = fencesRef.current[`${row}-${col}`];
    commitCellFence(row, col, current === 'slash' ? 'backslash' : current === 'backslash' ? null : 'slash', true);
  }
  function submit() {
    if (isPaused || locked || checking) return;
    setChecking(true);
    const currentFences = fencesRef.current;
    const count = Object.keys(currentFences).length;
    const routes = pathRouteResults(puzzle, currentFences);
    const routesOk = routes.every((route) => route.arrived);
    roundChecksRef.current += 1;
    const checkLabel = roundChecksRef.current > 1 ? `(${roundChecksRef.current}번째 확인)` : '';
    const routeSummary = routes.map(({ vehicle, exit }) => `${vehicle.id}→${exit ? `${edgeSideLabel[exit.side]} ${exit.index + 1}번` : '경로 반복·중단'}`).join(' · ');
    if (!routesOk) {
      const review = { errorCode: 'path-route', selected: `${routeSummary} · 울타리 ${count}개`, explanation: describePathMisses(routes) };
      if (mode === 'simulation') { advanceRound(false, '오답 · 목표 도착 위치 불일치', review); return; }
      hadErrorRef.current = true;
      scoreRef.current.attemptErrors += 1;
      recordPathReview(false, review.errorCode, review.selected, review.explanation);
      setMissedIds(routes.filter((route) => !route.arrived).map((route) => route.vehicle.id));
      setFeedback(`오답${checkLabel} · ${describePathMisses(routes)}`);
      schedule(() => setChecking(false), 180);
      return;
    }
    setMissedIds([]);
    if (!functionalReachedRef.current) {
      functionalReachedRef.current = true;
      functionalRtRef.current = Math.round(responseClock.elapsed());
    }
    const maximumScore = count === puzzle.target;
    const usesExtraFences = count > puzzle.target;
    const review = {
      errorCode: maximumScore ? null : 'path-fence-count',
      selected: `${routeSummary} · 울타리 ${count}개`,
      explanation: maximumScore ? '모든 차량의 도착 위치와 울타리 수 조건이 일치했습니다.' : usesExtraFences ? `경로 연결에는 성공했지만 목표 ${puzzle.target}개보다 ${count - puzzle.target}개 많아 공개 레거시 규칙의 감점 조건입니다.` : `경로는 연결됐지만 울타리 수가 목표 ${puzzle.target}개와 달랐습니다.`,
    };
    if (!maximumScore) {
      if (mode === 'simulation') { advanceRound(false, usesExtraFences ? '경로 성공 · 울타리 초과로 감점' : '경로 성공 · 목표 울타리 수 미달', review); return; }
      hadErrorRef.current = true;
      scoreRef.current.attemptErrors += 1;
      recordPathReview(false, review.errorCode, review.selected, review.explanation);
      setFeedback(usesExtraFences ? `경로는 맞지만 울타리 초과는 감점 조건입니다. ${puzzle.target}개로 줄여 최대득점을 완성하세요.` : `경로는 맞습니다. 울타리를 ${puzzle.target}개로 조정한 뒤 다시 확인하세요.`);
      schedule(() => setChecking(false), 180);
      return;
    }
    advanceRound(true, '경로 성공 · 정답 울타리 수 일치', review);
  }

  function resetPath() {
    if (locked) return;
    fencesRef.current = {};
    cycledCellsRef.current = new Set();
    setFences({});
    setMissedIds([]);
    const nextClicks = roundClicksRef.current + 1;
    roundClicksRef.current = nextClicks;
    interactionClicksRef.current += 1;
    setClicks(nextClicks);
    setFeedback('배치를 초기화했습니다. 누적 조작 기록은 유지됩니다.');
  }

  function navigatePathGrid(event: React.KeyboardEvent<HTMLButtonElement>, index: number, orientation: Fence) {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); return; }
    let nextIndex = index;
    let nextOrientation = orientation;
    if (event.key === '/' || event.code === 'Slash') nextOrientation = 'slash';
    else if (event.key === '\\' || event.code === 'Backslash') nextOrientation = 'backslash';
    else if (event.key === 'Home') nextIndex = event.ctrlKey ? 0 : index - (index % 5);
    else if (event.key === 'End') nextIndex = event.ctrlKey ? 24 : index + (4 - (index % 5));
    else {
      const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -5, ArrowDown: 5 };
      const move = moves[event.key];
      if (!move) return;
      event.preventDefault();
      nextIndex = index + move;
      if (nextIndex < 0 || nextIndex >= 25 || (event.key === 'ArrowLeft' && index % 5 === 0) || (event.key === 'ArrowRight' && index % 5 === 4)) return;
    }
    event.preventDefault();
    setPathGridFocus({ index: nextIndex, orientation: nextOrientation });
    const grid = event.currentTarget.closest('.path-grid');
    window.requestAnimationFrame(() => grid?.querySelector<HTMLButtonElement>(`[data-cell="${nextIndex}"][data-orientation="${nextOrientation}"]`)?.focus());
  }

  function navigatePathCycleGrid(event: React.KeyboardEvent<HTMLButtonElement>, index: number, row: number, col: number) {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); return; }
    if (event.altKey || event.metaKey || event.shiftKey || (event.ctrlKey && event.key !== 'Home' && event.key !== 'End')) return;
    if (event.repeat && (event.key === '/' || event.code === 'Slash' || event.key === '\\' || event.code === 'Backslash')) { event.preventDefault(); return; }
    if (event.key === '/' || event.code === 'Slash') {
      event.preventDefault();
      toggleCellFence(row, col, 'slash');
      return;
    }
    if (event.key === '\\' || event.code === 'Backslash') {
      event.preventDefault();
      toggleCellFence(row, col, 'backslash');
      return;
    }
    let nextIndex = index;
    if (event.key === 'Home') nextIndex = event.ctrlKey ? 0 : index - (index % 5);
    else if (event.key === 'End') nextIndex = event.ctrlKey ? 24 : index + (4 - (index % 5));
    else {
      const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -5, ArrowDown: 5 };
      const move = moves[event.key];
      if (!move) return;
      nextIndex = index + move;
      if (nextIndex < 0 || nextIndex >= 25 || (event.key === 'ArrowLeft' && index % 5 === 0) || (event.key === 'ArrowRight' && index % 5 === 4)) {
        event.preventDefault();
        return;
      }
    }
    event.preventDefault();
    setPathGridFocus({ index: nextIndex, orientation: 'slash' });
    const grid = event.currentTarget.closest('.path-grid');
    window.requestAnimationFrame(() => grid?.querySelector<HTMLButtonElement>(`[data-cycle-cell="${nextIndex}"]`)?.focus());
  }

  const interactionLabel = puzzleMeta.interaction === 'base' ? '기본형' : puzzleMeta.interaction === 'shared' ? '공유형' : '우회형';
  const comparison = puzzle.target === puzzleMeta.baseFenceCount
    ? `차량별로 센 ${puzzleMeta.baseFenceCount}개와 같아요`
    : puzzle.target < puzzleMeta.baseFenceCount
      ? `함께 쓰는 울타리로 ${puzzleMeta.baseFenceCount}개를 ${puzzle.target}개로 줄여요`
      : `돌아가는 길 때문에 ${puzzleMeta.baseFenceCount}개보다 많은 ${puzzle.target}개를 써요`;
  const pairLabel = [puzzleMeta.crossingCount ? `교차 ${puzzleMeta.crossingCount}쌍` : '', puzzleMeta.parallelCount ? `평행 ${puzzleMeta.parallelCount}쌍` : ''].filter(Boolean).join(' · ');
  const statusMessage = `${puzzle.vehicles.map(pathVehicleSummary).join('. ')}. 목표 울타리 ${puzzle.target}개.`;

  return (
    <GameFrame gameId="path" current={round + 1} total={puzzles.length} helper={'넓은 화면에서는 / 또는 \\ 방향을 직접 선택하고, 작은 화면에서는 칸 전체를 눌러 없음 → / → \\ 순서로 바꿉니다.'} feedback={feedback} statusMessage={statusMessage} onClose={onClose}>
      {guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중 · 경로를 완성한 뒤 직접 확인하세요</p> : <DeadlineBar key={round} duration={config.paceMs} label="문제 제한시간" active={!locked} note={`목표 울타리 ${puzzle.target}개`} />}
      <section className="path-control-panel" aria-label="길 만들기 풀이 상태와 제출">
        <header><span>PUZZLE CONTROL</span><b>울타리 계획</b><p>같은 색의 차량과 손님을 연결한 뒤, 목표 울타리 수에 맞춰 확인하세요.</p></header>
        <div className="path-toolbar"><span>현재 조작 기록 <b>{clicks}</b></span><span>정답 울타리 수 <b>{puzzle.target}</b></span>{mode === 'practice' && <span className={`path-type-chip ${puzzleMeta.interaction}`}><b>{interactionLabel}</b><small>{pairLabel}{puzzleMeta.orderHint === 'parallel-first' ? ' · 평행 먼저' : ''}</small><span className="path-type-why">{comparison}</span></span>}<button disabled={locked} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={resetPath}>전체 초기화</button></div>
        <button className="path-submit primary-submit" disabled={locked || checking} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; submit(); }}>{checking ? '경로 확인 중…' : '경로 확인'}</button>
      </section>
      <p className="sr-only">{puzzle.vehicles.map(pathVehicleSummary).join('. ')}</p>
      <p id="path-keyboard-help" className="sr-only">Tab 키로 격자에 한 번 진입한 뒤 방향키로 칸을 이동합니다. 한 칸이 /와 {'\\'} 버튼 둘로 나뉜 넓은 화면에서는 슬래시 키와 백슬래시 키로 방향을 바꾸고 Enter 또는 Space로 선택합니다. 한 칸이 버튼 하나인 좁은 화면이나 터치 화면에서는 슬래시 키나 백슬래시 키를 누르면 울타리가 바로 놓이고, 같은 키를 다시 누르면 지워집니다. Home과 End는 행의 처음과 끝, Control Home과 Control End는 격자의 처음과 끝으로 이동합니다.</p>
      <div className="path-shell">
        <div className="edge-row top">{Array.from({ length: 5 }, (_, index) => <EdgeMarker side="top" index={index} vehicles={puzzle.vehicles} missedIds={missedIds} key={index} />)}</div>
        <div className="edge-column left">{Array.from({ length: 5 }, (_, index) => <EdgeMarker side="left" index={index} vehicles={puzzle.vehicles} missedIds={missedIds} key={index} />)}</div>
        <div ref={pathGridRef} className="path-grid" role="group" aria-label="울타리 배치 격자" aria-describedby="path-keyboard-help" onFocusCapture={(event) => { if (event.target instanceof HTMLButtonElement) pathGridFocusedButtonRef.current = event.target; }}>{Array.from({ length: 25 }, (_, index) => {
          const row = Math.floor(index / 5);
          const col = index % 5;
          const fence = fences[`${row}-${col}`];
          const currentLabel = fence === 'slash' ? '/ 울타리' : fence === 'backslash' ? '\\ 울타리' : '울타리 없음';
          return <div className="path-cell" data-fence={fence ?? 'empty'} role="group" aria-label={`${row + 1}행 ${col + 1}열, 현재 ${currentLabel}`} key={index}>
            <button type="button" className="path-fence-choice is-slash" data-cell={index} data-orientation="slash" aria-label={`${row + 1}행 ${col + 1}열 / 울타리 ${fence === 'slash' ? '제거' : '선택'}`} aria-pressed={fence === 'slash'} tabIndex={pathGridFocus.index === index && pathGridFocus.orientation === 'slash' ? 0 : -1} disabled={locked} onFocus={() => setPathGridFocus({ index, orientation: 'slash' })} onKeyDown={(event) => navigatePathGrid(event, index, 'slash')} onClick={() => toggleCellFence(row, col, 'slash')}><span aria-hidden="true">/</span></button>
            <button type="button" className="path-fence-choice is-backslash" data-cell={index} data-orientation="backslash" aria-label={`${row + 1}행 ${col + 1}열 \\ 울타리 ${fence === 'backslash' ? '제거' : '선택'}`} aria-pressed={fence === 'backslash'} tabIndex={pathGridFocus.index === index && pathGridFocus.orientation === 'backslash' ? 0 : -1} disabled={locked} onFocus={() => setPathGridFocus({ index, orientation: 'backslash' })} onKeyDown={(event) => navigatePathGrid(event, index, 'backslash')} onClick={() => toggleCellFence(row, col, 'backslash')}><span aria-hidden="true">{'\\'}</span></button>
            <button type="button" className="path-fence-cycle" data-cycle-cell={index} aria-label={`${row + 1}행 ${col + 1}열, 현재 ${currentLabel}. 누르면 다음 상태로 변경`} tabIndex={pathGridFocus.index === index ? 0 : -1} disabled={locked} onFocus={() => setPathGridFocus({ index, orientation: 'slash' })} onKeyDown={(event) => navigatePathCycleGrid(event, index, row, col)} onClick={() => cycleCellFence(row, col)}><span aria-hidden="true">{fence === 'slash' ? '/' : fence === 'backslash' ? '\\' : '+'}</span></button>
            <i className={`path-fence-line ${fence ?? ''}`} aria-hidden="true" />
          </div>;
        })}</div>
        <div className="edge-column right">{Array.from({ length: 5 }, (_, index) => <EdgeMarker side="right" index={index} vehicles={puzzle.vehicles} missedIds={missedIds} key={index} />)}</div>
        <div className="edge-row bottom">{Array.from({ length: 5 }, (_, index) => <EdgeMarker side="bottom" index={index} vehicles={puzzle.vehicles} missedIds={missedIds} key={index} />)}</div>
      </div>
    </GameFrame>
  );
}

function PotionGame({ onFinish, onClose, config }: GameProps & { config: PracticeConfig }) {
  const { mode } = useContext(SessionModeContext);
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const { potion: preferences } = useContext(FocusedPracticeContext);
  const [seed] = useState(newSessionSeed);
  const comboSizes = useMemo<readonly PotionComboSize[]>(() => preferences.comboSize === 'all' ? [1, 2, 3] : [preferences.comboSize], [preferences.comboSize]);
  const recipeCount = POTION_RECIPE_COMBOS.filter((combo) => comboSizes.includes(combo.length as PotionComboSize)).length;
  const trials = useMemo(() => buildPotionTrials(config.quantity, seed, comboSizes), [comboSizes, config.quantity, seed]);
  const [round, setRound] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [errors, setErrors] = useState(0);
  const [rts, setRts] = useState<number[]>([]);
  const [history, setHistory] = useState<Record<string, { red: number; blue: number }>>({});
  const [feedback, setFeedback] = useState('');
  const [selectedPrediction, setSelectedPrediction] = useState<'red' | 'blue' | null>(null);
  const [locked, setLocked] = useState(false);
  const responseClock = useActiveElapsedClock();
  const resolvedRef = useRef(false);
  const evidenceScoreRef = useRef({ aligned: 0, total: 0, stochasticMisses: 0, timeouts: 0, evidenceTimeouts: 0 });
  const decisionsRef = useRef<PotionDecisionRecord[]>([]);
  const reviewAttemptsRef = useRef<GenericReviewAttempt[]>([]);
  const firstChoiceRef = useRef<HTMLButtonElement>(null);
  const schedule = useManagedTimeout();
  const trial = trials[round];
  const key = trial.combo.join('-');
  const observed = history[key] ?? { red: 0, blue: 0 };
  useLayoutEffect(() => {
    if (locked) return;
    resolvedRef.current = false;
    responseClock.restart();
  }, [locked, responseClock, round]);
  usePausableTimeout(() => choose(null), config.paceMs, !locked && !guidedPacing, round);

  useEffect(() => {
    if (locked || isPaused) return;
    const frame = window.requestAnimationFrame(() => firstChoiceRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [isPaused, locked, round]);

  function choose(prediction: 'red' | 'blue' | null) {
    if (locked || resolvedRef.current) return;
    resolvedRef.current = true;
    setLocked(true);
    setSelectedPrediction(prediction);
    const ok = prediction === trial.outcome;
    const evidenceDecision = evaluatePotionEvidenceDecision(observed, prediction, trial.outcome);
    const evidencePreferred = evidenceDecision.preferred;
    const evidenceAligned = evidenceDecision.aligned;
    const rt = Math.round(responseClock.elapsed());
    const nextCorrect = correct + (ok ? 1 : 0);
    const nextErrors = errors + (ok ? 0 : 1);
    const nextRts = prediction === null ? rts : [...rts, rt];
    // The learning signal is the manufactured colour itself. Reveal and record
    // it after every trial so a timeout cannot silently corrupt later evidence.
    const nextHistory = recordVisiblePotionOutcome(history, key, trial.outcome, true);
    if (evidenceDecision.opportunity) {
      evidenceScoreRef.current.total += 1;
      if (evidenceAligned === true) evidenceScoreRef.current.aligned += 1;
      if (evidenceDecision.stochasticMiss) evidenceScoreRef.current.stochasticMisses += 1;
      if (evidenceDecision.evidenceTimeout) evidenceScoreRef.current.evidenceTimeouts += 1;
    }
    if (prediction === null) evidenceScoreRef.current.timeouts += 1;
    decisionsRef.current.push({ strength: evidenceDecision.strength, aligned: evidenceAligned === true });
    const weakEvidence = evidenceDecision.strength === 'weak';
    const status = prediction === null ? 'error' : evidenceAligned === null ? 'neutral' : evidenceAligned ? 'correct' : 'error';
    const errorCodes = prediction === null ? ['timeout'] : evidenceAligned === false ? [weakEvidence ? 'potion-weak-opposed' : 'potion-evidence-opposed'] : [];
    const observedText = `파랑 ${observed.blue}회 · 빨강 ${observed.red}회`;
    const explanation = describePotionDecision(observed, prediction, trial.outcome);
    reviewAttemptsRef.current.push(genericReviewAttempt({
      ...(evidenceAligned === null && prediction !== null ? { scored: false as const } : {}),
      index: round,
      status,
      errorCodes,
      title: `${round + 1}번 · 레시피 ${trial.recipe + 1}`,
      prompt: `재료 ${trial.combo.map((index) => String.fromCharCode(65 + index)).join('+')} · 이전 관찰 ${observedText}`,
      expected: evidencePreferred === null ? '누적 근거 없음' : `${weakEvidence ? '약한 근거상' : '근거상'} ${evidencePreferred === 'blue' ? '파란 약' : '빨간 약'}`,
      selected: prediction === null ? '응답 없음' : prediction === 'blue' ? '파란 약' : '빨간 약',
      explanation,
      rtMs: rt,
      facts: { 실제결과: trial.outcome === 'blue' ? '파란 약' : '빨간 약', 결과적중: ok, 근거세기: evidenceDecision.strength === 'none' ? '없음' : weakEvidence ? '약함' : '뚜렷함', 근거정렬: evidenceDecision.evidenceTimeout ? '무응답(점수에서 0점)' : evidenceAligned === null ? '판정 보류' : evidenceAligned },
    }));
    setCorrect(nextCorrect); setErrors(nextErrors); setRts(nextRts); setHistory(nextHistory);
    setFeedback(`${prediction === null ? '시간 초과' : ok ? '예측 성공' : '예측 실패'} · 실제 결과: ${trial.outcome === 'blue' ? '파란 약' : '빨간 약'}`);
    schedule(() => {
      if (round === trials.length - 1) {
        const evidenceScore = evidenceScoreRef.current;
        const performance = summarizePotionPerformance({ evidenceAligned: evidenceScore.aligned, evidenceTotal: evidenceScore.total, outcomeHits: nextCorrect, trialCount: trials.length });
        onFinish(resultFor('potion', evidenceScore.aligned, evidenceScore.total, nextRts, performance.evidenceErrors + (evidenceScore.timeouts - evidenceScore.evidenceTimeouts), {
          scoringVersion: 'potion-evidence-v1',
          probabilityProfile: 'seeded-session-v2',
          totalTrials: trials.length,
          outcomeHits: nextCorrect,
          outcomeMisses: performance.outcomeMisses,
          outcomeAccuracy: `${performance.outcomeAccuracy}%`,
          recipes: Object.keys(nextHistory).length,
          evidenceDecisionRate: performance.evidenceAccuracy === null ? '—' : `${performance.evidenceAccuracy}%`,
          evidenceTrials: evidenceScore.total,
          timeouts: evidenceScore.timeouts,
          stochasticMisses: evidenceScore.stochasticMisses,
          ...summarizePotionDecisions(decisionsRef.current, evidenceScore.evidenceTimeouts),
        }, compactReviewPayload('potion', reviewAttemptsRef.current)));
      }
      else {
        schedule(() => {
          resolvedRef.current = false;
          setRound(round + 1);
          setFeedback('');
          setSelectedPrediction(null);
          setLocked(false);
        }, ROUND_INPUT_SETTLE_MS);
      }
    }, mode === 'practice' ? 1000 : 600);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
    if (isPaused || event.repeat || shouldIgnoreGameShortcut(event)) return;
      if (event.key === 'ArrowLeft' || event.key === '1') { event.preventDefault(); choose('blue'); }
      if (event.key === 'ArrowRight' || event.key === '2') { event.preventDefault(); choose('red'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ingredientSummary = trial.combo.map((index) => POTION_INGREDIENTS[index].label).join(', ');
  const statusMessage = `이번 재료는 ${ingredientSummary}. 결과 색을 예측하세요.`;

  return (
    <GameFrame gameId="potion" current={round + 1} total={trials.length} helper={`${recipeCount}개 독립 레시피의 결과를 갱신합니다. ←/1 파랑 · →/2 빨강`} simulationHelper="근거 해설 없이 진행 · 매 시행 성공·실패와 실제 제조색 공개" feedback={feedback} statusMessage={statusMessage} showFeedbackInSimulation onClose={onClose}>
      <div className="potion-layout">
        {guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중 · 같은 조합의 지난 결과를 떠올린 뒤 예측하세요</p> : <DeadlineBar key={round} duration={config.paceMs} label="응답 제한시간" active={!locked} />}
        <div className="potion-workbench">
          <section className="potion-recipe-board" aria-labelledby="potion-recipe-title">
            <header><span>이번 레시피</span><b id="potion-recipe-title">밝은 재료만 사용합니다</b></header>
            <div className="ingredient-cards" role="list">
              {POTION_INGREDIENTS.map((ingredient, index) => {
                const selected = trial.combo.includes(index);
                return (
                  <article className={selected ? 'is-selected' : ''} aria-label={`${ingredient.label} · ${selected ? '이번 조합에 사용' : '이번 조합에서 제외'}`} role="listitem" key={ingredient.id}>
                    <span className="potion-ingredient-code">{ingredient.code}</span>
                    <PotionIngredientGlyph ingredientIndex={index} />
                    <b>{ingredient.label}</b>
                  </article>
                );
              })}
            </div>
          </section>
          <span className="potion-workbench-arrow" aria-hidden="true">→</span>
          <section className={`potion-result-preview ${locked ? 'is-revealed' : ''}`} aria-label="가능한 마법약 결과">
            <header><span>결과 후보</span><b>{locked ? '실제 제조색 공개' : '둘 중 하나를 예측'}</b></header>
            <div>
              <article className={locked ? trial.outcome === 'blue' ? 'blue is-result' : 'blue is-muted' : 'blue'}><PotionFlask outcome="blue" /><b>파란 약</b></article>
              <article className={locked ? trial.outcome === 'red' ? 'red is-result' : 'red is-muted' : 'red'}><PotionFlask outcome="red" /><b>빨간 약</b></article>
            </div>
            <small>{locked
              ? `${selectedPrediction === null ? '응답 시간이 끝났습니다.' : selectedPrediction === trial.outcome ? '예측 성공입니다.' : '예측 실패입니다.'} 실제 결과는 ${trial.outcome === 'blue' ? '파란 약' : '빨간 약'}입니다.`
              : mode === 'practice' ? '선택하면 실제 색이 공개됩니다.' : '선택하면 성공·실패와 실제 제조색이 공개됩니다.'}</small>
          </section>
        </div>
        <div className="potion-block-progress"><span>레시피 학습 블록</span><b>{(round % recipeCount) + 1} / {recipeCount}</b></div>{mode === 'practice' && preferences.showEvidence && <div className="potion-observation"><span>{locked ? '이번까지 이 조합 결과' : '누적 횟수는 답한 뒤 표시'}</span><div aria-hidden="true"><b className="blue">파랑 {locked ? observed.blue : '?'}</b><b className="red">빨강 {locked ? observed.red : '?'}</b></div><span className="sr-only" role="status">{locked ? `이 조합은 지금까지 파랑 ${observed.blue}회, 빨강 ${observed.red}회입니다.` : ''}</span></div>}
        <h3>어떤 색의 약이 나올 가능성이 높을까요?</h3>
        <div className="potion-actions"><button ref={firstChoiceRef} className="blue" disabled={locked} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; choose('blue'); }}><PotionFlask outcome="blue" compact /><span><b>파란 약</b><small>← · 1</small></span></button><button className="red" disabled={locked} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; choose('red'); }}><PotionFlask outcome="red" compact /><span><b>빨간 약</b><small>→ · 2</small></span></button></div>
      </div>
    </GameFrame>
  );
}

type NBackScoreState = {
  correct: number;
  errors: number;
  misses: number;
  omissions: number;
  falseAlarms: number;
  wrongLag: number;
  streak: number;
  bestStreak: number;
  rts: number[];
  tasks: Record<NBackTask, { correct: number; total: number }>;
  decisions: Record<NBackDecision, { correct: number; total: number }>;
  outcomes: Record<NBackTrialOutcome, number>;
};

function newNBackScore(): NBackScoreState {
  return {
    correct: 0,
    errors: 0,
    misses: 0,
    omissions: 0,
    falseAlarms: 0,
    wrongLag: 0,
    streak: 0,
    bestStreak: 0,
    rts: [],
    tasks: { n2: { correct: 0, total: 0 }, n23: { correct: 0, total: 0 } },
    decisions: { second: { correct: 0, total: 0 }, third: { correct: 0, total: 0 }, neither: { correct: 0, total: 0 } },
    outcomes: { warmup: 0, hit: 0, 'correct-rejection': 0, miss: 0, 'false-alarm': 0, 'wrong-lag': 0, omission: 0 },
  };
}

function nbackAccuracy({ correct, total }: { correct: number; total: number }) {
  return total ? Math.round((correct / total) * 100) : '—';
}

function nbackDecisionLabel(decision: NBackDecision | null, task: NBackTask) {
  if (decision === null) return '응답 없음';
  if (decision === 'second') return '2번째 전과 같음';
  if (decision === 'third') return '3번째 전과 같음';
  return task === 'n2' ? '2번째 전과 다름' : '둘 다 다름';
}

function NBackGame({ onFinish, onClose, glyphMnemonics, config, preferences }: GameProps & { glyphMnemonics: string[]; config: PracticeConfig; preferences: NBackPreferences }) {
  const { mode, showGlyphNames } = useContext(SessionModeContext);
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const [seed] = useState(newSessionSeed);
  const [groups] = useState(() => selectNBackRoundGroups(seed, mode === 'simulation' ? null : preferences.group, false));
  const trials = useMemo(() => buildNBackSession({
    mode: mode === 'simulation' ? 'real' : preferences.task,
    group: groups[0],
    ...(mode === 'simulation' ? { round2Group: groups[1] } : {}),
    seed,
    ...(mode === 'practice' ? { problemCount: config.quantity } : {}),
  }), [config.quantity, groups, mode, preferences.task, seed]);
  const scoredTotal = useMemo(() => trials.filter((item) => !item.warmup).length, [trials]);
  const paceMs = mode === 'simulation' ? 3000 : config.paceMs;
  const progression = mode === 'practice' ? preferences.progression : 'fixed';
  const [countdown, setCountdown] = useState<number | null>(3);
  const [index, setIndex] = useState(0);
  const [showName, setShowName] = useState(mode === 'practice' && showGlyphNames);
  const nameLabelUsageRef = useRef({ shown: mode === 'practice' && showGlyphNames, hidden: mode !== 'practice' || !showGlyphNames });
  const [selected, setSelected] = useState<NBackDecision | null>(null);
  const [feedback, setFeedback] = useState('');
  const [earlyAdvancePending, setEarlyAdvancePending] = useState(false);
  const [inputSettling, setInputSettling] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const responseClock = useActiveElapsedClock();
  const answerRef = useRef<NBackDecision | null>(null);
  const responseRef = useRef<number | null>(null);
  const lastCompletedIndexRef = useRef(-1);
  const scoreRef = useRef<NBackScoreState>(newNBackScore());
  const reviewAttemptsRef = useRef<GenericReviewAttempt[]>([]);
  const trial = trials[index];
  const completedScored = trials.slice(0, index).filter((item) => !item.warmup).length;
  const scoredProgress = trials.slice(0, index + 1).filter((item) => !item.warmup).length;

  usePausableTimeout(() => setCountdown((value) => value === 1 ? null : (value ?? 1) - 1), 1000, countdown !== null, `nback-countdown-${index}-${countdown ?? 'done'}`);

  const scoreTrial = useCallback((currentTrial: NBackTrial) => {
    const score = scoreNBackResponse(currentTrial, answerRef.current, responseRef.current);
    if (!score.scored || currentTrial.answer === null) return scoreRef.current;
    const previous = scoreRef.current;
    const nextStreak = score.correct ? previous.streak + 1 : 0;
    const task = previous.tasks[currentTrial.task];
    const decision = previous.decisions[currentTrial.answer];
    const missedTarget = score.outcome === 'miss';
    const next: NBackScoreState = {
      ...previous,
      correct: previous.correct + (score.correct ? 1 : 0),
      errors: previous.errors + (score.correct ? 0 : 1),
      misses: previous.misses + (missedTarget ? 1 : 0),
      omissions: previous.omissions + (score.outcome === 'omission' ? 1 : 0),
      falseAlarms: previous.falseAlarms + (score.outcome === 'false-alarm' ? 1 : 0),
      wrongLag: previous.wrongLag + (score.outcome === 'wrong-lag' ? 1 : 0),
      streak: nextStreak,
      bestStreak: Math.max(previous.bestStreak, nextStreak),
      rts: score.responseTimeMs === null ? previous.rts : [...previous.rts, score.responseTimeMs],
      tasks: { ...previous.tasks, [currentTrial.task]: { correct: task.correct + (score.correct ? 1 : 0), total: task.total + 1 } },
      decisions: { ...previous.decisions, [currentTrial.answer]: { correct: decision.correct + (score.correct ? 1 : 0), total: decision.total + 1 } },
      outcomes: { ...previous.outcomes, [score.outcome]: previous.outcomes[score.outcome] + 1 },
    };
    scoreRef.current = next;
    const errorCode = score.outcome === 'miss' ? 'nback-miss'
      : score.outcome === 'false-alarm' ? 'nback-false-alarm'
      : score.outcome === 'wrong-lag' ? 'nback-wrong-lag'
      : score.outcome === 'omission' ? 'timeout'
      : null;
    const sequenceLength = currentTrial.task === 'n2' ? 3 : 4;
    const recentTrials = trials.slice(Math.max(0, index - (sequenceLength - 1)), index + 1)
      .filter((item) => item.round === currentTrial.round);
    const recentSequence = recentTrials.map((item) => glyphMnemonics[item.variant] || glyphShapeNames[item.variant]);
    const sequenceLabels = currentTrial.task === 'n2' ? ['N-2', 'N-1', 'N'] : ['N-3', 'N-2', 'N-1', 'N'];
    reviewAttemptsRef.current.push(genericReviewAttempt({
      index: reviewAttemptsRef.current.length,
      status: score.correct ? 'correct' : 'error',
      errorCodes: errorCode ? [errorCode] : [],
      title: `${reviewAttemptsRef.current.length + 1}번 · ${currentTrial.task === 'n2' ? '2-back' : '2·3-back'}`,
      prompt: `${sequenceLabels.slice(-recentSequence.length).join(' → ')} · ${recentSequence.join(' → ')}`,
       expected: nbackDecisionLabel(currentTrial.answer, currentTrial.task),
       selected: answerRef.current === null ? '응답 없음' : nbackDecisionLabel(answerRef.current, currentTrial.task),
      explanation: score.correct ? '지정된 기억 간격과 현재 도형을 정확히 비교했습니다.' : score.outcome === 'wrong-lag' ? '일치 여부는 찾았지만 2번째 전과 3번째 전 위치를 바꿔 선택했습니다.' : score.outcome === 'miss' ? `${currentTrial.answer === 'second' ? '2번째 전' : '3번째 전'} 도형과 같았는데 ‘${nbackDecisionLabel('neither', currentTrial.task)}’을 선택했습니다.` : score.outcome === 'false-alarm' ? '지정된 위치와 다르지만 일치 응답을 선택했습니다.' : '응답 제한시간 안에 선택하지 못했습니다.',
      ...(score.responseTimeMs === null ? {} : { rtMs: score.responseTimeMs }),
      facts: {
        현재도형: glyphMnemonics[currentTrial.variant] || glyphShapeNames[currentTrial.variant],
        최근도형ID: recentTrials.map((item) => item.variant),
        최근도형명: recentSequence,
        비교유형: currentTrial.task,
        결과코드: score.outcome,
      },
    }));
    return next;
  }, [glyphMnemonics, index, trials]);

  const finishCurrentTrial = useCallback(() => {
    // Keep completed trials closed even if an old timer fires after the next layout commits.
    if (index <= lastCompletedIndexRef.current) return;
    lastCompletedIndexRef.current = index;
    setEarlyAdvancePending(false);
    const omitted = !trial.warmup && answerRef.current === null;
    const score = scoreTrial(trial);
    if (index === trials.length - 1) {
      const nameLabelUsage = nameLabelUsageRef.current;
      const nameLabelMode = nameLabelUsage.shown && nameLabelUsage.hidden ? '일부 표시' : nameLabelUsage.shown ? '표시' : '숨김';
      onFinish(resultFor('nback', score.correct, scoredTotal, score.rts, score.errors, {
        nbackGroup: groups[0] === groups[1] ? `묶음 ${groups[0] + 1}` : `1R 묶음 ${groups[0] + 1} · 2R 묶음 ${groups[1] + 1}`,
        misses: score.misses,
        omissions: score.omissions,
        falseAlarms: score.falseAlarms,
        wrongLag: score.wrongLag,
        bestStreak: score.bestStreak,
        n2Accuracy: nbackAccuracy(score.tasks.n2),
        n23Accuracy: nbackAccuracy(score.tasks.n23),
        secondAccuracy: nbackAccuracy(score.decisions.second),
        thirdAccuracy: nbackAccuracy(score.decisions.third),
        neitherAccuracy: nbackAccuracy(score.decisions.neither),
        ...(mode === 'practice' ? {
          nbackNameLabels: nameLabelMode,
          nbackMnemonics: nameLabelUsage.shown ? glyphMnemonics.join('·') : '숨김',
        } : {}),
      }, compactReviewPayload('nback', reviewAttemptsRef.current)));
      return;
    }
    answerRef.current = null;
    responseRef.current = null;
    if (guidedPacing) {
      setInputSettling(true);
      return;
    }
    if (trials[index + 1]?.round !== trial.round) setCountdown(3);
    setIndex((value) => value + 1);
    setSelected(null);
    setFeedback((current) => {
      if (trial.warmup || trials[index + 1]?.round !== trial.round) return '';
      if (mode === 'practice') return omitted ? `이전 문항: 시간 초과, 정답은 ${nbackDecisionLabel(trial.answer, trial.task)}` : '';
      return omitted ? '이전 문항: 시간 초과' : current === '오답' ? '이전 문항: 오답' : '';
    });
  }, [glyphMnemonics, groups, guidedPacing, index, mode, onFinish, scoreTrial, scoredTotal, trial, trials]);

  function toggleNameLabels() {
    setShowName((current) => {
      const next = !current;
      if (next) nameLabelUsageRef.current.shown = true;
      else nameLabelUsageRef.current.hidden = true;
      return next;
    });
  }

  useLayoutEffect(() => {
    if (countdown !== null || inputSettling) return;
    answerRef.current = null;
    responseRef.current = null;
    responseClock.restart();
    const focusFrame = window.requestAnimationFrame(() => {
      resetWorkspaceScroll(stageRef.current);
      stageRef.current?.closest<HTMLElement>('.game-workspace')?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(focusFrame);
  }, [countdown, index, inputSettling, responseClock]);
  usePausableTimeout(finishCurrentTrial, paceMs, countdown === null && !inputSettling && !guidedPacing, `nback-deadline-${index}`);
  usePausableTimeout(finishCurrentTrial, 300, earlyAdvancePending && !guidedPacing, `nback-fast-${index}`);
  usePausableTimeout(() => {
    if (trials[index + 1]?.round !== trial.round) setCountdown(3);
    setIndex((value) => value + 1);
    setSelected(null);
    setFeedback('');
    setInputSettling(false);
  }, ROUND_INPUT_SETTLE_MS, inputSettling && countdown === null, `nback-input-settle-${index}`);

  function choose(answer: NBackDecision) {
    if (isPaused || inputSettling || countdown !== null || trial.warmup || index <= lastCompletedIndexRef.current || answerRef.current !== null) return;
    // 앞 문항에 늦게 누른 입력이다. 직접 넘기는 연습은 inputSettling이 같은 일을 한다.
    if (!guidedPacing && responseClock.elapsed() < NBACK_LATE_PRESS_GUARD_MS) return;
    answerRef.current = answer;
    responseRef.current = Math.round(responseClock.elapsed());
    setSelected(answer);
    const score = scoreNBackResponse(trial, answer, responseRef.current);
    if (mode === 'practice') setFeedback(score.correct ? '정답 · 응답 저장됨' : `오답 · 정답은 ${nbackDecisionLabel(trial.answer, trial.task)}입니다.`);
    else setFeedback(score.correct ? '정답' : '오답');
    if (!guidedPacing && progression === 'fast') {
      setEarlyAdvancePending(true);
    }
  }

  const onNBackKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (isPaused || !target || shouldIgnoreGameShortcut(event)) return;
    // 답 버튼을 누르면 버튼이 잠기면서 초점이 body로 갈 수 있어 Enter는 body에서도 받는다.
    if (guidedPacing && event.key === 'Enter' && !target.closest('button') && (target === document.body || target.closest('.game-workspace.game-nback'))) {
      event.preventDefault();
      if (!event.repeat && countdown === null && !inputSettling && (trial.warmup || answerRef.current !== null)) finishCurrentTrial();
      return;
    }
    if (!target.closest('.game-workspace.game-nback') || target.closest('button')) return;
    if (!['ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) return;
    event.preventDefault();
    if (event.repeat || countdown !== null || trial.warmup || answerRef.current !== null) return;
    if (event.code === 'ArrowLeft') choose('second');
    else if (event.code === 'ArrowRight' && trial.task === 'n23') choose('third');
    else if (event.code === 'Space') choose('neither');
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onNBackKey(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const taskLabel = trial.task === 'n2' ? '2-back' : '2·3-back';
  const roundLabel = mode === 'practice' ? 'PRACTICE' : `ROUND ${trial.round}`;
  const helper = trial.task === 'n2' ? '← 2번째 전과 같음 · Space 2번째 전과 다름' : '← 2번째 전과 같음 · → 3번째 전과 같음 · Space 둘 다 다름';
  const spokenGlyph = mode === 'practice' && showName ? `${glyphShapeNames[trial.variant]}, 암기명 ${glyphMnemonics[trial.variant]}` : glyphShapeNames[trial.variant];
  const roundTransition = countdown !== null && index > 0 && trials[index - 1]?.round !== trial.round;
  const countdownHeading = roundTransition ? `${trial.round}라운드 전환` : mode === 'simulation' ? `${trial.round}라운드 시작` : '연습 시작';
  const selectedStatus = guidedPacing ? '응답 저장됨. Enter나 다음 도형 버튼을 누르세요.' : progression === 'fast' ? '응답 저장됨. 곧 다음 도형으로 이동합니다.' : '응답 저장됨. 고정 간격이 끝나면 다음 도형으로 이동합니다.';
  const statusMessage = countdown !== null ? `${countdownHeading}. ${countdown}초 뒤 시작합니다.` : trial.warmup ? `현재 도형 ${spokenGlyph}. 입력 없이 기억하세요.${guidedPacing ? ' 기억한 뒤 Enter나 다음 도형 버튼을 누르세요.' : ''}` : selected ? `현재 도형 ${spokenGlyph}. ${selectedStatus}` : `현재 도형 ${spokenGlyph}. 지금 분류하세요.`;
  const previousError = mode === 'simulation' && (feedback === '이전 문항: 시간 초과' || feedback === '이전 문항: 오답');
  const frameFeedback = feedback && (mode === 'simulation' || feedback.startsWith('이전 문항')) ? `${feedback} · ${statusMessage}` : feedback;
  const answerClass = (decision: NBackDecision) => {
    const classes = selected === decision ? ['selected'] : [];
    if (mode === 'practice' && selected !== null) {
      if (trial.answer === decision) classes.push('correct');
      else if (selected === decision) classes.push('wrong');
    }
    return classes.join(' ');
  };

  return (
    <GameFrame gameId="nback" current={countdown !== null ? completedScored : scoredProgress} total={scoredTotal} zeroLabel="기억 구간" helper={helper} feedback={frameFeedback} showFeedbackInSimulation={mode === 'simulation'} statusMessage={statusMessage} onClose={onClose}>
      <div className="nback-stage" ref={stageRef}>
        {countdown !== null ? (
          <div className="nback-countdown" role="timer" aria-live="polite" aria-label={`${countdownHeading} · ${countdown}초 뒤 도형 순서 게임 시작`}><span>{roundLabel} · {taskLabel}</span><strong>{countdownHeading}</strong><b>{countdown}</b><small>{roundTransition ? `${taskLabel} 규칙으로 바뀝니다. ` : ''}{helper}</small></div>
        ) : (
          <>
            <div className="nback-status"><div><span>{roundLabel} · 묶음 {trial.group + 1}</span><b>{taskLabel}{trial.warmup ? ' · 기억 준비' : ' · 비교 판단'}</b></div>{previousError && <span className="answer-signal is-error" data-feedback-tone="error" aria-label={`이전 문항 결과: ${feedback === '이전 문항: 오답' ? '오답' : '시간 초과'}`}><i aria-hidden="true" />{feedback}</span>}{mode === 'practice' && <button type="button" onClick={(event) => { toggleNameLabels(); restoreGameShortcutFocus(event.currentTarget); }}>이름표 {showName ? '숨기기' : '보기'}</button>}</div>
            {guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중 · 기억하거나 답한 뒤 Enter 또는 버튼으로 넘어가세요</p> : <DeadlineBar key={`deadline-${trial.id}`} duration={paceMs} label="도형 제시시간" className="nback-time" active={!inputSettling} />}
            <NBackLagRail task={trial.task} warmup={trial.warmup} position={trial.position} />
            <div className="nback-stimulus" key={`stimulus-${trial.id}`}><span className="nback-now-chip">NOW · N</span><CognitiveGlyph variant={trial.variant} size={240} color="#237b76" label={glyphShapeNames[trial.variant]} /></div>
            {mode === 'practice' && showName && <p className="nback-name"><span>{glyphShapeNames[trial.variant]}</span><b>암기명 {glyphMnemonics[trial.variant]}</b></p>}
            {trial.warmup ? (
              guidedPacing
                ? <button type="button" className="single-action accessible-next-action" disabled={inputSettling} onClick={finishCurrentTrial}>기억했어요 · 다음 도형 <i>→</i></button>
                : <p className="auto-next nback-warmup"><b>입력하지 않습니다.</b><span>{taskLabel === '2-back' ? '2개' : '3개'}의 도형을 먼저 기억하면 비교가 시작됩니다.</span></p>
            ) : (
              <>
                <div className={`nback-actions ${trial.task === 'n23' ? 'three-options' : 'two-options'}`}><button type="button" aria-pressed={selected === 'second'} className={answerClass('second')} disabled={inputSettling || selected !== null} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; choose('second'); }}><b>{nbackDecisionLabel('second', trial.task)}</b><span>←</span></button>{trial.task === 'n23' && <button type="button" aria-pressed={selected === 'third'} className={answerClass('third')} disabled={inputSettling || selected !== null} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; choose('third'); }}><b>{nbackDecisionLabel('third', trial.task)}</b><span>→</span></button>}<button type="button" aria-pressed={selected === 'neither'} className={answerClass('neither')} disabled={inputSettling || selected !== null} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; choose('neither'); }}><b>{nbackDecisionLabel('neither', trial.task)}</b><span>Space</span></button></div>
                {guidedPacing && <button type="button" className="single-action accessible-next-action" disabled={selected === null || inputSettling} onClick={finishCurrentTrial}>응답 완료 · 다음 도형 <i>→</i></button>}
              </>
            )}
          </>
        )}
      </div>
    </GameFrame>
  );
}

function NumberGame({ onFinish, onClose, config }: GameProps & { config: PracticeConfig }) {
  const { mode } = useContext(SessionModeContext);
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const { number: focus } = useContext(FocusedPracticeContext);
  const [seed] = useState(newSessionSeed);
  const rounds = useMemo(() => buildNumberRounds(config.quantity, seed, focus), [config.quantity, focus, seed]);
  const [attemptIndex, setAttemptIndex] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [passed, setPassed] = useState(0);
  const [errors, setErrors] = useState(0);
  const [rts, setRts] = useState<number[]>([]);
  const [feedback, setFeedback] = useState('');
  const [locked, setLocked] = useState(false);
  const [phaseTransition, setPhaseTransition] = useState(false);
  const [transitionCountdown, setTransitionCountdown] = useState<number | null>(null);
  const responseClock = useActiveElapsedClock();
  const resolvedRef = useRef(false);
  const inputRef = useRef<number[]>([]);
  const inputSourcesRef = useRef(new Set<'button' | 'key'>());
  const timingRef = useRef<NumberTimingAttempt[]>([]);
  const reviewAttemptsRef = useRef<GenericReviewAttempt[]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const transitionRef = useRef<HTMLElement>(null);
  const schedule = useManagedTimeout();
  const roundConfig = rounds[attemptIndex];
  const roundPosition = numberRoundPosition(rounds, attemptIndex);
  const phaseName = roundConfig.mode === 'flash' ? '점등 숫자' : '예외 규칙';
  const expected = numberExpected(roundConfig);

  function finishRound(success: boolean, errorCode: NumberInputError | 'timeout' | null = null, errorPosition = inputRef.current.length) {
    if (locked || resolvedRef.current) return;
    resolvedRef.current = true;
    setLocked(true);
    const rt = Math.round(responseClock.elapsed());
    const nextPassed = passed + (success ? 1 : 0);
    const nextErrors = errors + (success ? 0 : 1);
    const nextRts = errorCode === 'timeout' ? rts : [...rts, rt];
    const explanation = success ? roundConfig.mode === 'flash' ? '불이 들어온 숫자 하나를 정확히 선택했습니다.' : '예외 규칙을 포함한 전체 순서를 정확히 입력했습니다.'
      : describeNumberError(roundConfig, expected, errorPosition, errorCode ?? 'timeout', inputRef.current[errorPosition]);
    const message = success ? '정답' : errorCode === 'timeout' ? `시간 초과 · ${explanation}` : `오답 · ${explanation} 이 문제는 여기서 끝납니다.`;
    timingRef.current.push({ mode: roundConfig.mode, success, rtMs: rt, presses: expected.length });
    reviewAttemptsRef.current.push(genericReviewAttempt({
      index: attemptIndex,
      status: success ? 'correct' : 'error',
      errorCodes: errorCode ? [errorCode] : [],
      title: `${roundPosition.round}R ${roundPosition.index}번 · ${phaseName}`,
      prompt: roundConfig.mode === 'flash' ? '불이 들어온 숫자 선택' : `건너뛰기 ${roundConfig.skip} · 두 번 ${roundConfig.double.join(', ')}`,
      expected: expected.join(' → '),
      selected: inputRef.current.length ? inputRef.current.join(' → ') : '응답 없음',
      explanation,
      rtMs: rt,
      facts: success ? { 전체입력수: expected.length } : { 맞게누른횟수: Math.min(errorPosition, expected.length), 전체입력수: expected.length },
    }));
    setPassed(nextPassed); setErrors(nextErrors); setRts(nextRts); setFeedback(message);
    schedule(() => {
      if (attemptIndex === rounds.length - 1) {
        const { flash, rules } = summarizeNumberRounds(timingRef.current);
        const sources = inputSourcesRef.current;
        // medianRt·stability는 이전 기록과 같은 계산을 유지하고, 라운드별 값은 새 항목으로만 더한다.
        onFinish(resultFor('number', nextPassed, rounds.length, nextRts, nextErrors, {
          flashTotal: flash.total, flashCorrect: flash.correct, flashMedianMs: flash.medianMs ?? '—', flashStability: flash.stability ?? '—',
          rulesTotal: rules.total, rulesCorrect: rules.correct, rulesMedianMs: rules.medianMs ?? '—', rulesStability: rules.stability ?? '—', rulesPerPressMs: rules.perPressMs ?? '—',
          numberInput: sources.size === 2 ? '숫자 버튼과 숫자키' : sources.has('key') ? '숫자키(보조 입력)' : sources.has('button') ? '숫자 버튼' : '—',
        }, compactReviewPayload('number', reviewAttemptsRef.current)));
      }
      else {
        const nextIndex = attemptIndex + 1;
        const changesRound = rounds[nextIndex].mode !== roundConfig.mode;
        resolvedRef.current = false;
        inputRef.current = [];
        setAttemptIndex(nextIndex);
        setCursor(0);
        setFeedback('');
        if (changesRound) {
          setPhaseTransition(true);
          setTransitionCountdown(mode === 'simulation' ? 3 : null);
        } else setLocked(false);
      }
    }, mode === 'practice' ? success ? 750 : NUMBER_PRACTICE_ERROR_HOLD_MS : 360);
  }

  function beginNextRound() {
    setPhaseTransition(false);
    setTransitionCountdown(null);
    setLocked(false);
    resolvedRef.current = false;
  }

  useLayoutEffect(() => {
    if (locked || phaseTransition) return;
    resolvedRef.current = false;
    responseClock.restart();
  }, [attemptIndex, locked, phaseTransition, responseClock]);
  usePausableTimeout(() => finishRound(false, 'timeout'), config.paceMs, !locked && !guidedPacing && !phaseTransition, attemptIndex);
  usePausableTimeout(beginNextRound, 3000, phaseTransition && mode === 'simulation', `number-round-transition-${attemptIndex}`);
  usePausableTimeout(() => {
    setTransitionCountdown((value) => value === null ? null : Math.max(1, value - 1));
  }, 1000, phaseTransition && transitionCountdown !== null && transitionCountdown > 1, `number-round-countdown-${attemptIndex}-${transitionCountdown ?? 'manual'}`);

  useEffect(() => {
    if (locked || isPaused || phaseTransition) return;
    const frame = window.requestAnimationFrame(() => boardRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [attemptIndex, isPaused, locked, phaseTransition]);

  useEffect(() => {
    if (!phaseTransition || isPaused) return;
    const frame = window.requestAnimationFrame(() => {
      const target = mode === 'practice'
        ? transitionRef.current?.querySelector<HTMLButtonElement>('button')
        : transitionRef.current;
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isPaused, mode, phaseTransition]);

  function choose(value: number, source: 'button' | 'key') {
    if (isPaused || locked) return;
    inputSourcesRef.current.add(source);
    const position = inputRef.current.length;
    inputRef.current = [...inputRef.current, value];
    if (value !== expected[position]) {
      const errorCode = classifyNumberInputError(roundConfig, expected, position, value);
      finishRound(false, errorCode, position); return;
    }
    const next = position + 1;
    if (next === expected.length) finishRound(true);
    else setCursor(next);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isPaused || event.repeat || shouldIgnoreGameShortcut(event) || !/^[1-9]$/.test(event.key)) return;
      event.preventDefault();
      choose(Number(event.key), 'key');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const displayedInputCount = locked && gameFeedbackSignal(feedback)?.tone === 'success' ? expected.length : cursor;
  const statusMessage = roundConfig.mode === 'flash'
    ? `${roundPosition.round}라운드 ${roundPosition.index}번째 문제. 현재 목표 숫자는 ${expected[cursor]}입니다.`
    : `${roundPosition.round}라운드 ${roundPosition.index}번째 문제. ${numberRuleSentence(roundConfig)} 현재 ${displayedInputCount}/${expected.length}개 입력했습니다.`;
  const phaseHelper = roundConfig.mode === 'flash'
    ? '배열이 바뀌면 불이 들어온 숫자 하나를 누릅니다.'
    : `건너뛰기 ${roundConfig.skip} · 두 번 누르기 ${roundConfig.double.join('·')}`;
  const roundBadge = focus === 'full' ? `ROUND ${roundPosition.round} / 2` : `ROUND ${roundPosition.round} 유형 집중`;

  return (
    <GameFrame gameId="number" current={phaseTransition ? 0 : roundPosition.index} total={roundPosition.total} progressLabel={`${roundPosition.round}라운드 · ${phaseName}`} zeroLabel="전환 준비" helper={`ROUND ${roundPosition.round} · ${phaseHelper} 숫자키 1~9는 보조 입력(공개 안내는 마우스 기준)`} feedback={feedback} statusMessage={phaseTransition ? `2라운드 전환 준비. ${phaseHelper}` : statusMessage} onClose={onClose}>
      {phaseTransition ? (
        <section ref={transitionRef} className="number-round-transition" role="region" tabIndex={-1} aria-labelledby="number-round-transition-title">
          <span>ROUND 2 / 2</span>
          <h3 id="number-round-transition-title">이제 예외 규칙을 적용합니다</h3>
          <p><b>{roundConfig.skip}</b>{numberParticle(roundConfig.skip ?? 0, '은', '는')} 건너뛰고, <b>{roundConfig.double.join(' · ')}</b>{numberParticle(roundConfig.double.at(-1) ?? 0, '은', '는')} 두 번 누르세요.</p>
          {mode === 'practice'
            ? <button type="button" className="single-action" onClick={beginNextRound}>2라운드 시작 <i>→</i></button>
            : <div className="number-transition-countdown" role="timer" aria-label={`${transitionCountdown ?? 0}초 뒤 2라운드 시작`}><b>{transitionCountdown}</b><small>초 뒤 자동 시작</small></div>}
        </section>
      ) : (
        <div className="number-layout">
          <div className="number-round-banner" aria-label={`${roundPosition.round}라운드 ${focus === 'full' ? '' : '유형 집중 연습, '}${phaseName}, ${roundPosition.total}문제 중 ${roundPosition.index}번째`}><span>{roundBadge}</span><b>{phaseName}</b><em>{roundPosition.index} / {roundPosition.total} 문제</em></div>
          {guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중 · 규칙을 확인한 뒤 순서대로 누르세요</p> : <DeadlineBar key={attemptIndex} duration={config.paceMs} label="문제 제한시간" active={!locked} />}
          <div className="number-rule">{roundConfig.mode === 'flash' ? <span className="basic">불이 들어온 숫자를 누르세요</span> : <><span>건너뛰기 <b>{roundConfig.skip}</b></span><span>두 번 누르기 <b>{roundConfig.double.join(' · ')}</b></span></>}<em>입력 {displayedInputCount} / {expected.length}</em></div>
          {roundConfig.mode === 'flash' && <p className="sr-only" aria-live="polite" aria-atomic="true">현재 목표 숫자 {expected[cursor]}</p>}
          <div ref={boardRef} className="number-board-pro" tabIndex={-1} aria-label="1부터 9까지의 숫자 입력판">{roundConfig.board.map((value) => { const currentTarget = roundConfig.mode === 'flash' && value === expected[cursor]; return <button className={currentTarget ? 'target' : ''} aria-current={currentTarget ? 'step' : undefined} aria-label={currentTarget ? `${value}, 현재 목표` : String(value)} disabled={locked} key={value} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={() => choose(value, 'button')}>{value}</button>; })}</div>
        </div>
      )}
    </GameFrame>
  );
}

const COUNT_BLANK_MS = 350;
// 화면 크기를 아직 못 쟀을 때만 쓰는 단어판 한쪽 크기.
const COUNT_CLOUD_FALLBACK = { width: 300, height: 300 };
function CountCloud({ word, tokens, hidden }: { word: string; tokens: CountToken[]; hidden: boolean }) {
  return <div className="word-cloud" style={hidden ? { visibility: 'hidden' } : undefined}>{tokens.map((token, index) => <span key={index} style={{ left: `clamp(1em, ${token.x.toFixed(2)}%, calc(100% - 1em))`, top: `clamp(.75em, ${token.y.toFixed(2)}%, calc(100% - .75em))`, fontSize: `${token.fontSize.toFixed(1)}px`, fontWeight: token.fontWeight }}>{word}</span>)}</div>;
}

function CountGame({ onFinish, onClose, config }: GameProps & { config: PracticeConfig }) {
  const { mode } = useContext(SessionModeContext);
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const { count: focus } = useContext(FocusedPracticeContext);
  const [seed] = useState(newSessionSeed);
  const specs = useMemo(() => buildCountTrials(config.quantity, seed, focus), [config.quantity, focus, seed]);
  const [round, setRound] = useState(0);
  const [phase, setPhase] = useState<'blank' | 'show' | 'answer'>('blank');
  const [correct, setCorrect] = useState(0);
  const [errors, setErrors] = useState(0);
  const [rts, setRts] = useState<number[]>([]);
  const [locked, setLocked] = useState(false);
  const [feedback, setFeedback] = useState('');
  const responseClock = useActiveElapsedClock();
  const answerResolvedRef = useRef(false);
  const reviewAttemptsRef = useRef<GenericReviewAttempt[]>([]);
  const countStageRef = useRef<HTMLDivElement>(null);
  const schedule = useManagedTimeout();
  const [cloudSize, setCloudSize] = useState(COUNT_CLOUD_FALLBACK);
  const spec = specs[round]; const pair = [spec.leftStyle.word, spec.rightStyle.word];
  const layout = useMemo(() => layoutCountTrial(spec, cloudSize.width, cloudSize.height), [cloudSize, spec]);
  // 단어가 보이기 전에 단어판 크기를 재서 겹치지 않는 자리와 글자 크기를 정한다.
  useLayoutEffect(() => {
    if (phase !== 'show') return;
    const cloud = countStageRef.current?.querySelector<HTMLElement>('.word-cloud');
    if (!cloud || cloud.clientWidth === 0 || cloud.clientHeight === 0) return;
    const next = { width: cloud.clientWidth, height: cloud.clientHeight };
    setCloudSize((current) => current.width === next.width && current.height === next.height ? current : next);
  }, [phase, round]);
  const answerLimit = Math.max(2500, config.paceMs * 3);

  function beginCountAnswer() {
    answerResolvedRef.current = false;
    setPhase('answer');
    responseClock.restart();
  }

  usePausableTimeout(() => setPhase('show'), COUNT_BLANK_MS, phase === 'blank', `count-blank-${round}`);
  usePausableTimeout(beginCountAnswer, config.paceMs, phase === 'show' && !guidedPacing, `count-show-${round}`);
  useEffect(() => {
    if (isPaused) return;
    const selector = guidedPacing && phase === 'show'
      ? '.accessible-next-action'
      : phase === 'answer'
        ? '.count-board button:not(:disabled)'
        : '';
    if (!selector) return;
    const frame = window.requestAnimationFrame(() => {
      resetWorkspaceScroll(countStageRef.current);
      const target = countStageRef.current?.querySelector<HTMLButtonElement>(selector);
      if (!target) return;
      if (guidedPacing && phase === 'show') {
        target.focus();
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else target.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [guidedPacing, isPaused, phase, round]);
  useEffect(() => {
    if (phase !== 'answer') return;
    answerResolvedRef.current = false;
  }, [phase, round]);

  function choose(side: 'left' | 'right' | null) {
    if (locked || phase !== 'answer' || answerResolvedRef.current) return;
    answerResolvedRef.current = true;
    setLocked(true);
    const target = spec.left > spec.right ? 'left' : 'right';
    const ok = side === target;
    const targetLabel = `${target === 'left' ? '왼쪽' : '오른쪽'} ${Math.max(spec.left, spec.right)}개`;
    const rt = Math.round(responseClock.elapsed());
    const nextCorrect = correct + (ok ? 1 : 0); const nextErrors = errors + (ok ? 0 : 1); const nextRts = side === null ? rts : [...rts, rt];
    reviewAttemptsRef.current.push(genericReviewAttempt({
      index: round,
      status: ok ? 'correct' : 'error',
      errorCodes: ok ? [] : [side === null ? 'timeout' : 'count-side'],
      title: `${round + 1}번 · 개수 차이 ${Math.abs(spec.left - spec.right)}`,
      prompt: `왼쪽 ${pair[0]} · 오른쪽 ${pair[1]}`,
      expected: `${target === 'left' ? '왼쪽' : '오른쪽'} (${Math.max(spec.left, spec.right)}개)`,
      selected: side === null ? '응답 없음' : side === 'left' ? '왼쪽' : '오른쪽',
      explanation: ok ? `왼쪽 ${spec.left}개, 오른쪽 ${spec.right}개를 정확히 비교했습니다.` : side === null ? '응답 제한시간 안에 선택하지 못했습니다.' : `실제 개수는 왼쪽 ${spec.left}개, 오른쪽 ${spec.right}개였습니다.${spec.sizeMisleads ? ' 적은 쪽 글자가 더 크게 나온 문항입니다.' : spec.densityMisleads ? ' 적은 쪽이 더 빽빽하게 모인 문항입니다.' : ''}`,
      rtMs: rt,
      facts: { 왼쪽개수: spec.left, 오른쪽개수: spec.right, 차이: Math.abs(spec.left - spec.right) },
    }));
    setCorrect(nextCorrect); setErrors(nextErrors); setRts(nextRts);
    setFeedback(side === null ? `시간 초과 · 정답은 ${targetLabel}` : ok ? `정답 · ${targetLabel}` : `오답 · 정답은 ${targetLabel}`);
    schedule(() => { if (round === specs.length - 1) onFinish(resultFor('count', nextCorrect, specs.length, nextRts, nextErrors, undefined, compactReviewPayload('count', reviewAttemptsRef.current))); else { answerResolvedRef.current = false; setFeedback(''); setPhase('blank'); setLocked(false); setRound(round + 1); } }, mode === 'practice' ? PRACTICE_FEEDBACK_DWELL_MS : 150);
  }
  usePausableTimeout(() => choose(null), answerLimit, phase === 'answer' && !locked && !guidedPacing, `count-answer-${round}`);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (isPaused || event.repeat || shouldIgnoreGameShortcut(event)) return; if (['ArrowLeft','ArrowRight'].includes(event.key)) event.preventDefault(); if (event.key === 'ArrowLeft') choose('left'); if (event.key === 'ArrowRight') choose('right'); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });
  const phaseMessage = phase === 'blank'
    ? '시선을 가운데에 둡니다.'
    : phase === 'show'
      ? guidedPacing ? '양쪽 내용을 다 들은 뒤 응답으로 이동하세요.' : `${formatPace(config.paceMs)} 동안 양쪽의 개수만 비교합니다.`
      : '단어가 사라졌습니다. 더 많았던 쪽을 선택하세요.';
  const leftTokens = Array.from({ length: spec.left }, () => pair[0]).join(' ');
  const rightTokens = Array.from({ length: spec.right }, () => pair[1]).join(' ');
  const accessiblePhaseMessage = phase === 'show' ? `왼쪽 자극: ${leftTokens}. 오른쪽 자극: ${rightTokens}.` : phaseMessage;
  return <GameFrame gameId="count" current={round + 1} total={specs.length} helper={phaseMessage} feedback={feedback} statusMessage={accessiblePhaseMessage} bodyFocusable onClose={onClose}>
    <div className="count-stage-shell" ref={countStageRef}><div className="stage-sequence" aria-label={`현재 ${phaseMessage}`}><span className={phase === 'blank' ? 'active' : 'done'}>준비</span><span className={phase === 'show' ? 'active' : phase === 'answer' ? 'done' : ''}>제시</span><span className={phase === 'answer' ? 'active' : ''}>응답</span></div>{phase === 'blank' ? <div className="count-fixation" aria-label="다음 문제 준비">＋</div> : <div className={`count-wrap phase-${phase}`}>{guidedPacing && (phase === 'show' || phase === 'answer') ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중, {phase === 'show' ? '제시' : '응답'} 제한시간 없음</p> : (phase === 'show' || phase === 'answer') && <DeadlineBar key={`${round}-${phase}`} duration={phase === 'show' ? config.paceMs : answerLimit} label={phase === 'show' ? '단어 제시시간' : '응답 제한시간'} active={!locked} />}<div className="count-board"><button disabled={phase !== 'answer' || locked} aria-label={phase === 'show' ? `왼쪽 자극: ${leftTokens}` : '왼쪽 선택'} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={() => choose('left')}>{phase === 'show' ? <CountCloud word={pair[0]} tokens={layout.left} hidden={isPaused} /> : <div className="count-hidden">?</div>}<span>{phase === 'answer' ? '← 왼쪽' : ' '}</span></button><i /><button disabled={phase !== 'answer' || locked} aria-label={phase === 'show' ? `오른쪽 자극: ${rightTokens}` : '오른쪽 선택'} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={() => choose('right')}>{phase === 'show' ? <CountCloud word={pair[1]} tokens={layout.right} hidden={isPaused} /> : <div className="count-hidden">?</div>}<span>{phase === 'answer' ? '오른쪽 →' : ' '}</span></button></div>{phase === 'show' && guidedPacing && <button type="button" className="single-action accessible-next-action" onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={beginCountAnswer}>내용을 들었어요 · 응답으로 이동 <i>→</i></button>}</div>}</div>
  </GameFrame>;
}

const MOUSE_BLANK_MS = 450;
const MOUSE_CATS_MS = 1200;
const MOUSE_HIGHLIGHT_MS = 850;
function MouseGame({ onFinish, onClose, config }: GameProps & { config: PracticeConfig }) {
  const { mode } = useContext(SessionModeContext);
  const isPaused = useContext(GamePauseContext);
  const guidedPacing = useContext(GuidedPacingContext);
  const { mouse: load } = useContext(FocusedPracticeContext);
  const [seed] = useState(newSessionSeed);
  const trials = useMemo(() => buildMouseTrials(config.quantity, seed, load), [config.quantity, load, seed]);
  const decisionMs = Math.max(4000, config.paceMs * 4);
  const [round, setRound] = useState(0);
  const [stage, setStage] = useState<'memory' | 'blank' | 'cats' | 'highlight' | 'red' | 'blue'>('memory');
  const [redAnswer, setRedAnswer] = useState<boolean | null>(null);
  const [redConfidence, setRedConfidence] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [errors, setErrors] = useState(0);
  const [rts, setRts] = useState<number[]>([]);
  const [locked, setLocked] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [presentationAdvanceLocked, setPresentationAdvanceLocked] = useState(false);
  const responseClock = useActiveElapsedClock();
  const redRt = useRef(0);
  const decisionsRef = useRef<MouseDecisionRecord[]>([]);
  const decisionResolvedRef = useRef(false);
  const presentationAdvanceLockRef = useRef(false);
  const reviewAttemptsRef = useRef<GenericReviewAttempt[]>([]);
  const presentationRef = useRef<HTMLDivElement>(null);
  const decisionRef = useRef<HTMLDivElement>(null);
  const schedule = useManagedTimeout();
  const trial = trials[round];
  // 칸 번호 순으로 읽어야 색을 보여 주기 전에 빨강·파랑 위치가 드러나지 않는다.
  const catCells = [trial.red, trial.blue, ...trial.cats].sort((left, right) => left - right);

  function advanceMousePresentation() {
    if (presentationAdvanceLockRef.current) return;
    presentationAdvanceLockRef.current = true;
    setPresentationAdvanceLocked(true);
    schedule(() => {
      presentationAdvanceLockRef.current = false;
      setPresentationAdvanceLocked(false);
    }, PRESENTATION_ADVANCE_LOCK_MS);
    if (stage === 'memory') setStage('blank');
    else if (stage === 'blank') setStage('cats');
    else if (stage === 'cats') setStage('highlight');
    else if (stage === 'highlight') {
      decisionResolvedRef.current = false;
      setStage('red');
      responseClock.restart();
    }
  }

  usePausableTimeout(() => setStage('blank'), config.paceMs, stage === 'memory' && !guidedPacing, `mouse-memory-${round}`);
  usePausableTimeout(() => setStage('cats'), MOUSE_BLANK_MS, stage === 'blank' && !guidedPacing, `mouse-blank-${round}`);
  usePausableTimeout(() => setStage('highlight'), MOUSE_CATS_MS, stage === 'cats' && !guidedPacing, `mouse-cats-${round}`);
  usePausableTimeout(() => {
    decisionResolvedRef.current = false;
    setStage('red');
    responseClock.restart();
  }, MOUSE_HIGHLIGHT_MS, stage === 'highlight' && !guidedPacing, `mouse-highlight-${round}`);
  useEffect(() => {
    if (!guidedPacing || (stage !== 'memory' && stage !== 'blank' && stage !== 'cats' && stage !== 'highlight')) return;
    const frame = window.requestAnimationFrame(() => presentationRef.current?.querySelector<HTMLButtonElement>('.accessible-next-action')?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [guidedPacing, round, stage]);
  useEffect(() => {
    if (isPaused || (stage !== 'red' && stage !== 'blue')) return;
    const frame = window.requestAnimationFrame(() => decisionRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [isPaused, round, stage]);

  function finishDecision(caught: boolean | null, confidence: number) {
    if (isPaused || locked || decisionResolvedRef.current || (stage !== 'red' && stage !== 'blue')) return;
    decisionResolvedRef.current = true;
    if (stage === 'red') {
      setLocked(true);
      const redOk = caught !== null && caught === trial.redCaught;
      const redExpected = trial.redCaught ? '찾았다' : '놓쳤다';
      setFeedback(caught === null ? `시간 초과 · 빨간 고양이는 ${redExpected}` : redOk ? `정답 · 빨간 고양이는 ${redExpected}` : `오답 · 빨간 고양이는 ${redExpected}`);
      setRedAnswer(caught); setRedConfidence(confidence); redRt.current = Math.round(responseClock.elapsed());
      schedule(() => {
        decisionResolvedRef.current = false;
        setFeedback(''); setStage('blue'); setLocked(false); responseClock.restart();
      }, mode === 'practice' ? PRACTICE_FEEDBACK_DWELL_MS : MOUSE_DECISION_TRANSITION_MS);
      return;
    }
    if (stage !== 'blue') return;
    setLocked(true);
    const redCorrect = redAnswer !== null && redAnswer === trial.redCaught; const blueCorrect = caught !== null && caught === trial.blueCaught;
    const blueExpected = trial.blueCaught ? '찾았다' : '놓쳤다';
    setFeedback(caught === null ? `시간 초과 · 파란 고양이는 ${blueExpected}` : blueCorrect ? `정답 · 파란 고양이는 ${blueExpected}` : `오답 · 파란 고양이는 ${blueExpected}`);
    const points = (redCorrect ? 1 : 0) + (blueCorrect ? 1 : 0);
    const blueRt = Math.round(responseClock.elapsed());
    const nextCorrect = correct + points; const nextErrors = errors + (2 - points); const nextRts = [...rts, ...(redAnswer === null ? [] : [redRt.current]), ...(caught === null ? [] : [blueRt])];
    decisionsRef.current.push({ expected: trial.redCaught, answer: redAnswer, confidence: redConfidence }, { expected: trial.blueCaught, answer: caught, confidence });
    const pushColorReview = (color: 'red' | 'blue', answer: boolean | null, expected: boolean, answerConfidence: number, rtMs: number, cell: number) => {
      const answerCorrect = answer !== null && answer === expected;
      const errorCodes: string[] = [];
      if (answer === null) errorCodes.push('timeout');
      if (answer !== null && !answerCorrect) errorCodes.push(expected ? 'mouse-miss' : 'mouse-false-alarm');
      if (!answerCorrect && answerConfidence >= 3) errorCodes.push('mouse-overconfidence');
      reviewAttemptsRef.current.push(genericReviewAttempt({
        index: reviewAttemptsRef.current.length,
        status: answerCorrect ? 'correct' : 'error',
        errorCodes,
        title: `${round + 1}라운드 · ${color === 'red' ? '빨간' : '파란'} 고양이`,
        prompt: `${Math.floor(cell / 6) + 1}행 ${(cell % 6) + 1}열 고양이가 생쥐를 찾았는지 판단`,
        expected: expected ? '찾았다' : '놓쳤다',
        selected: answer === null ? '판단 응답 없음' : `${answer ? '찾았다' : '놓쳤다'} · 확신 ${answerConfidence || '미응답'}`,
        explanation: answer === null ? '찾았다·놓쳤다와 확신도를 제한시간 안에 선택하지 못했습니다.' : answerCorrect ? '생쥐 기억 위치와 고양이 위치를 정확히 대조했습니다.' : expected ? '생쥐가 있던 칸의 고양이를 놓쳤다고 판단했습니다.' : '생쥐가 없던 칸의 고양이가 찾았다고 판단했습니다.',
        rtMs,
        facts: { 고양이칸: cell, 고양이색: color, 생쥐위치: trial.mice, 확신도: answerConfidence },
      }));
    };
    pushColorReview('red', redAnswer, trial.redCaught, redConfidence, redRt.current || decisionMs, trial.red);
    pushColorReview('blue', caught, trial.blueCaught, confidence, blueRt, trial.blue);
    setCorrect(nextCorrect); setErrors(nextErrors); setRts(nextRts);
    schedule(() => {
      if (round === trials.length - 1) onFinish(resultFor('mouse', nextCorrect, trials.length * 2, nextRts, nextErrors, summarizeMouseDecisions(decisionsRef.current), compactReviewPayload('mouse', reviewAttemptsRef.current)));
      else { decisionResolvedRef.current = false; presentationAdvanceLockRef.current = false; setPresentationAdvanceLocked(false); setFeedback(''); setStage('memory'); setRedAnswer(null); setRedConfidence(0); setLocked(false); redRt.current = 0; setRound((value) => value + 1); }
    }, mode === 'practice' ? PRACTICE_FEEDBACK_DWELL_MS : MOUSE_DECISION_TRANSITION_MS);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isPaused || event.repeat || shouldIgnoreGameShortcut(event) || (stage !== 'red' && stage !== 'blue')) return;
      const option = MOUSE_DECISION_OPTIONS.find((item) => item.key === event.key);
      if (!option) return;
      event.preventDefault();
      finishDecision(option.caught, option.confidence);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  usePausableTimeout(() => finishDecision(null, 0), decisionMs, (stage === 'red' || stage === 'blue') && !locked && !guidedPacing, `mouse-decision-${round}-${stage}`);

  const stageMessage = stage === 'memory' ? '생쥐 위치를 기억하세요.' : stage === 'blank' ? '빈 격자에서도 위치를 유지하세요.' : stage === 'cats' ? '고양이 위치를 확인하세요.' : stage === 'highlight' ? '빨강과 파랑 고양이 위치를 대조하세요.' : `${stage === 'red' ? '빨간' : '파란'} 고양이의 찾았다·놓쳤다와 확신도를 선택하세요.`;
  const presentationStep = stage === 'memory' ? 1 : stage === 'blank' ? 2 : stage === 'cats' ? 3 : 4;
  const presentationDuration = stage === 'memory' ? config.paceMs : stage === 'blank' ? MOUSE_BLANK_MS : stage === 'cats' ? MOUSE_CATS_MS : MOUSE_HIGHLIGHT_MS;
  const coordinates = (cells: readonly number[]) => cells.map((cell) => `${Math.floor(cell / 6) + 1}행 ${(cell % 6) + 1}열`).join(', ');
  const boardLabel = stage === 'memory'
    ? `6×6 생쥐 위치 기억 격자. 생쥐 위치: ${coordinates(trial.mice)}`
    : stage === 'blank'
      ? '6×6 빈 기억 격자'
      : stage === 'highlight'
      ? `6×6 고양이 격자. 빨간 고양이 ${coordinates([trial.red])}, 파란 고양이 ${coordinates([trial.blue])}`
        : `6×6 고양이 위치 확인 격자. 고양이 위치: ${coordinates(catCells)}`;
  const accessibleStageMessage = stage === 'memory' || stage === 'blank' || stage === 'cats' || stage === 'highlight'
    ? `${stageMessage} ${boardLabel}`
    : stageMessage;

  return (
    <GameFrame gameId="mouse" current={round + 1} total={trials.length} helper={mode === 'practice' ? '생쥐 → 빈 격자 → 고양이 → 색 표식 · 응답은 1~8' : '위치를 빠르게 기억하고 빨강부터 판단하세요.'} feedback={feedback} statusMessage={accessibleStageMessage} onClose={onClose}>
      {stage === 'memory' || stage === 'blank' || stage === 'cats' || stage === 'highlight' ? <div className="mouse-layout" ref={presentationRef}>
        {mode === 'practice' && <div className="stage-sequence" aria-label={`위치 확인 단계 ${presentationStep} / 4`}><span className={presentationStep === 1 ? 'active' : presentationStep > 1 ? 'done' : ''}>생쥐</span><span className={presentationStep === 2 ? 'active' : presentationStep > 2 ? 'done' : ''}>기억</span><span className={presentationStep === 3 ? 'active' : presentationStep > 3 ? 'done' : ''}>고양이</span><span className={presentationStep === 4 ? 'active' : ''}>색 표식</span></div>}
        {guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중, 제시 제한시간 없음</p> : <DeadlineBar key={`${round}-${stage}`} duration={presentationDuration} label={`${stageMessage} 제시시간`} active={!locked} />}
        <div className="mouse-board-pro" role="img" aria-label={boardLabel}>{Array.from({ length: 36 }, (_, cell) => {
          const mouse = stage === 'memory' && !isPaused && trial.mice.includes(cell);
          const cat = (stage === 'cats' || stage === 'highlight') && catCells.includes(cell);
          const red = stage === 'highlight' && cell === trial.red;
          const blue = stage === 'highlight' && cell === trial.blue;
          return <div aria-hidden="true" className={`${mouse ? 'mouse' : ''} ${red ? 'red' : ''} ${blue ? 'blue' : ''} ${cat && !red && !blue ? 'cat' : ''}`} key={cell}>{mouse ? <MouseMarker /> : cat ? <CatMarker tone={red ? 'red' : blue ? 'blue' : 'neutral'} /> : null}</div>;
        })}</div>
        {mode === 'practice' && <div className="mouse-actions">
          <div className={`mouse-stage-actor is-${stage}`}>
            {stage === 'memory' ? <MouseMarker size="hero" /> : stage === 'blank' ? <span className="memory-hold-mark">●<i /><i /><i /></span> : stage === 'cats' ? <span className="cat-pair"><CatMarker size="hero" /><CatMarker size="hero" /></span> : <span className="cat-pair"><CatMarker tone="red" size="hero" /><CatMarker tone="blue" size="hero" /></span>}
          </div>
          <span>{stage === 'memory' ? '위치 기억' : stage === 'blank' ? '기억 유지' : stage === 'cats' ? '고양이 확인' : '색 표식 확인'}</span>
          <h3>{stage === 'memory' ? '생쥐가 있던 칸을 기억하세요.' : stage === 'blank' ? '빈 격자에서도 위치를 유지하세요.' : stage === 'cats' ? '같은 수의 고양이 위치를 확인하세요.' : '빨강·파랑 고양이 위치를 대조하세요.'}</h3>
          {guidedPacing ? <button type="button" className="single-action accessible-next-action" aria-disabled={presentationAdvanceLocked} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; advanceMousePresentation(); }}>내용을 들었어요 · 다음 단계 <i>→</i></button> : <p className="auto-next">잠시 후 자동으로 다음 단계로 이동합니다.</p>}
          <div className="mouse-actor-key" aria-label="등장 캐릭터 안내"><span><MouseMarker size="compact" />생쥐</span><span><CatMarker tone="red" size="compact" />빨강</span><span><CatMarker tone="blue" size="compact" />파랑</span></div>
        </div>}
      </div> : <div className={`cat-decision ${stage}`} ref={decisionRef}>
        {guidedPacing ? <p className="guided-pacing-note" role="status">시간 제한 없이 연습 중, 응답 제한시간 없음</p> : <DeadlineBar key={`${round}-${stage}`} duration={decisionMs} label={`${stage === 'red' ? '빨간' : '파란'} 고양이 판단 제한시간`} className="decision-time" active={!locked} />}
        <div className="target-cat"><span>{stage === 'red' ? '빨간 고양이' : '파란 고양이'}</span><div><CatMarker tone={stage} size="hero" /></div><h3>생쥐를 찾았나요? 확신도까지 선택하세요.</h3></div>
        <div className="decision-groups" role="group" aria-label={`${stage === 'red' ? '빨간' : '파란'} 고양이의 찾았다·놓쳤다와 확신도`}>
          <section><b>놓쳤다</b><div>{MOUSE_DECISION_OPTIONS.filter((option) => !option.caught).map((option) => <button className="missed" disabled={locked} aria-label={`놓쳤다, ${option.label}, 단축키 ${option.key}`} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; finishDecision(false, option.confidence); }} key={option.key}><b>{option.label}</b><span>{option.key}</span></button>)}</div></section>
          <section><b>찾았다</b><div>{MOUSE_DECISION_OPTIONS.filter((option) => option.caught).map((option) => <button className="caught" disabled={locked} aria-label={`찾았다, ${option.label}, 단축키 ${option.key}`} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={(event) => { if (event.detail > 1) return; finishDecision(true, option.confidence); }} key={option.key}><b>{option.label}</b><span>{option.key}</span></button>)}</div></section>
        </div>
      </div>}
    </GameFrame>
  );
}
