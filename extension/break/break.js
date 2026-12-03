import { cachedState, serverNow } from '../lib/api.js';
import { currentPhase, formatClock, formatDuration, fa, MODELS } from '../lib/models.js';
import { nextMessage, MESSAGES } from '../lib/messages.js';
import {
  MOVES, SET_REST, routineFor, setsOf, setSeconds, doseLabel, exerciseUrl, prefetch,
} from '../lib/exercises.js';

const mode = new URLSearchParams(location.search).get('mode') || 'break';
const $ = (id) => document.getElementById(id);
const CIRC = 2 * Math.PI * 52;
const MINI = 2 * Math.PI * 36;

document.body.classList.add(mode);
$('ring').style.strokeDasharray = String(CIRC);
$('moveRing').style.strokeDasharray = String(MINI);

let state = null;
let offset = 0;

async function load() {
  ({ state, offset } = await cachedState());
}

function show(id) {
  for (const s of ['exIntro', 'exMove', 'exRest', 'exDone']) $(s).hidden = s !== id;
}

async function init() {
  await load();
  const { exercisesOn } = await chrome.storage.local.get('exercisesOn');
  const group = state && state.group;
  const ph = group ? currentPhase(group.schedule, serverNow(offset)) : null;
  if (mode === 'break' && exercisesOn !== false && ph && ph.phase && ph.phase.type === 'break') {
    await initExercises(group, ph);
  } else {
    await initClassic();
  }
  tick();
  setInterval(tick, 500);
}

// ---- classic view ---------------------------------------------------------

async function initClassic() {
  $('card').hidden = false;
  if (mode === 'break') {
    const msg = await nextMessage('break');
    $('emoji').textContent = msg.emoji;
    $('message').textContent = msg.text;
    $('skip').hidden = false;
  } else if (mode === 'back') {
    const msg = await nextMessage('back');
    $('emoji').textContent = msg.emoji;
    $('title').textContent = 'برگرد سر کار!';
    $('message').textContent = msg.text;
    $('primary').textContent = 'بزن بریم 💪';
    $('primary').hidden = false;
    // The back-to-work window goes away on its own after two minutes.
    setTimeout(() => window.close(), 2 * 60 * 1000);
  } else {
    const msg = await nextMessage('finished');
    $('emoji').textContent = msg.emoji;
    $('title').textContent = 'تموم شد!';
    $('message').textContent = msg.text;
    $('primary').textContent = 'بستن';
    $('primary').hidden = false;
    $('timerBox').hidden = true;
  }
}

function tick() {
  const group = state && state.group;
  if (!group) return;
  const ph = currentPhase(group.schedule, serverNow(offset));
  const model = MODELS[group.schedule.modelId];

  if (!$('ex').hidden) {
    if (ph.phase && ph.phase.type === 'break' && (ph.state === 'running' || ph.state === 'paused')) {
      $('doneLeft').textContent = formatClock(ph.remaining);
      $('introLeft').textContent = `${formatClock(ph.remaining)} مانده`;
    } else {
      $('doneLeft').textContent = formatClock(0);
    }
    return;
  }

  if (mode === 'finished') {
    $('sub').textContent = model ? `${model.title} · ${fa(group.schedule.cycles)} حلقه` : '';
    return;
  }

  if ((ph.state === 'running' || ph.state === 'paused') && ph.phase) {
    const inMode = (mode === 'break') === (ph.phase.type === 'break');
    if (inMode) {
      $('clock').textContent = formatClock(ph.remaining);
      const done = 1 - ph.remaining / ph.phase.duration;
      $('ring').style.strokeDashoffset = String(CIRC * done);
      const what = ph.phase.type === 'break'
        ? (ph.phase.long ? 'استراحت بلند' : 'استراحت')
        : 'زمان کار';
      $('sub').textContent = ph.state === 'paused'
        ? 'تایمر گروه موقتاً متوقف شده ⏸'
        : `${what} · دور ${fa(ph.phase.cycle)} از ${fa(ph.cycles)} · ${formatDuration(ph.phase.duration)}`;
    } else if (mode === 'break') {
      // Break is over; the background is about to show "back to work".
      $('clock').textContent = formatClock(0);
      $('ring').style.strokeDashoffset = String(CIRC);
      $('sub').textContent = 'استراحت تموم شد!';
      $('skip').hidden = true;
    }
  }
}

$('primary').addEventListener('click', () => window.close());

function askSkip(box, text, button) {
  const list = MESSAGES.skip;
  $(text).textContent = list[Math.floor(Math.random() * list.length)];
  $(box).hidden = false;
  $(button).hidden = true;
}
const closeMine = () => chrome.runtime.sendMessage({ type: 'closeBreakWindow' }).catch(() => window.close());

$('skip').addEventListener('click', () => askSkip('confirm', 'confirmText', 'skip'));
$('confirmNo').addEventListener('click', () => { $('confirm').hidden = true; $('skip').hidden = false; });
// Only this person's window closes; the group timer keeps going.
$('confirmYes').addEventListener('click', closeMine);

// ---- exercise flow --------------------------------------------------------

let routine = null;
let steps = [];
let stepIndex = 0;
let stepLeft = 0; // seconds
let paused = false;
let timer = null;
const urls = {};

async function initExercises(group, ph) {
  $('ex').hidden = false;
  routine = routineFor(group.id, group.schedule.startedAt, ph.phase.cycle, ph.phase.duration);
  prefetch(routine.moves).catch(() => {});

  $('introKind').textContent = `${ph.phase.long ? 'استراحت بلند' : 'استراحت کوتاه'} · ${formatDuration(ph.phase.duration)}`;
  $('introSub').textContent = `برنامه‌ی این استراحت: ${routine.title} · ${fa(routine.moves.length)} حرکت، حدود ${formatDuration(routine.seconds * 1000)}`;
  $('introList').replaceChildren(...routine.moves.map((id, i) => {
    const li = document.createElement('li');
    const n = document.createElement('span');
    n.className = 'num';
    n.textContent = fa(i + 1);
    const name = document.createElement('span');
    name.className = 'grow name';
    name.textContent = MOVES[id].name;
    const dose = document.createElement('span');
    dose.className = 'muted small';
    dose.textContent = `${doseLabel(id, fa)} · ${fa(setsOf(id))} ست`;
    li.append(n, name, dose);
    return li;
  }));

  const { healthNoticeSeen } = await chrome.storage.local.get('healthNoticeSeen');
  if (!healthNoticeSeen) {
    const p = document.createElement('p');
    p.className = 'health';
    p.textContent = 'اگه درد، آسیب یا شرایط پزشکی خاص داری، حرکتی رو که اذیتت می‌کنه انجام نده.';
    $('introList').after(p);
    chrome.storage.local.set({ healthNoticeSeen: true });
  }

  steps = [];
  routine.moves.forEach((id, m) => {
    const sets = setsOf(id);
    for (let s = 1; s <= sets; s++) {
      steps.push({ type: 'move', id, move: m, set: s, sets, seconds: setSeconds(id) });
      const last = m === routine.moves.length - 1 && s === sets;
      if (!last) {
        const nextId = s < sets ? id : routine.moves[m + 1];
        steps.push({ type: 'rest', move: m, set: s, sets, seconds: SET_REST, nextId, nextSet: s < sets ? s + 1 : 1 });
      }
    }
  });
  show('exIntro');
}

async function urlFor(id) {
  if (!(id in urls)) urls[id] = await exerciseUrl(id);
  return urls[id];
}

function bars(el, current) {
  el.replaceChildren(...routine.moves.map((_, i) => {
    const b = document.createElement('span');
    if (i <= current) b.className = 'on';
    return b;
  }));
}

async function enterStep(i) {
  stepIndex = i;
  if (i >= steps.length) {
    clearInterval(timer);
    timer = null;
    $('doneTitle').textContent = routine.moves.length > 1 ? `هر ${fa(routine.moves.length)} حرکت تموم شد` : 'حرکت تموم شد';
    const msg = await nextMessage('back');
    $('doneMsg').textContent = msg.text;
    show('exDone');
    return;
  }
  const st = steps[i];
  stepLeft = st.seconds;
  paused = false;
  $('movePause').textContent = 'مکث';
  if (st.type === 'move') {
    const m = MOVES[st.id];
    bars($('moveBars'), st.move);
    $('moveCount').textContent = `حرکت ${fa(st.move + 1)} از ${fa(routine.moves.length)}`;
    $('moveSet').textContent = `ست ${fa(st.set)} از ${fa(st.sets)}`;
    $('moveName').textContent = m.name;
    $('moveGuide').textContent = m.guide;
    $('moveImg').alt = `انیمیشن ${m.name}`;
    { const u = await urlFor(st.id); $('moveImg').hidden = !u; if (u) $('moveImg').src = u; }
    $('movePrev').disabled = st.move === 0 && st.set === 1;
    show('exMove');
  } else {
    bars($('restBars'), st.move);
    $('restCount').textContent = `حرکت ${fa(st.move + 1)} از ${fa(routine.moves.length)}`;
    $('restDone').textContent = st.set < st.sets ? `ست ${fa(st.set)} تموم شد` : 'این حرکت تموم شد';
    $('restNext').textContent = `${MOVES[st.nextId].name} · ست ${fa(st.nextSet)}`;
    { const u = await urlFor(st.nextId); $('restImg').hidden = !u; if (u) $('restImg').src = u; }
    show('exRest');
  }
  paint();
  if (!timer) timer = setInterval(stepTick, 1000);
}

function paint() {
  const st = steps[stepIndex];
  if (!st) return;
  if (st.type === 'move') {
    $('moveSec').textContent = fa(stepLeft);
    $('moveRing').style.strokeDashoffset = String(MINI * (1 - stepLeft / st.seconds));
    const m = MOVES[st.id];
    if (m.perSide) {
      const firstHalf = stepLeft > st.seconds / 2;
      $('moveSide').hidden = false;
      $('moveSide').textContent = firstHalf ? 'سمت چپ · بعدش سمت راست' : 'حالا سمت راست';
    } else {
      $('moveSide').hidden = true;
    }
  } else {
    $('restSec').textContent = fa(stepLeft);
  }
}

function stepTick() {
  if (paused) return;
  stepLeft -= 1;
  if (stepLeft <= 0) {
    enterStep(stepIndex + 1);
    return;
  }
  paint();
}

$('exStart').addEventListener('click', () => enterStep(0));
$('exFree').addEventListener('click', async () => {
  $('ex').hidden = true;
  await initClassic();
  tick();
});
$('exSkip').addEventListener('click', () => askSkip('exConfirm', 'exConfirmText', 'exSkip'));
$('exConfirmNo').addEventListener('click', () => { $('exConfirm').hidden = true; $('exSkip').hidden = false; });
$('exConfirmYes').addEventListener('click', closeMine);

$('movePause').addEventListener('click', () => {
  paused = !paused;
  $('movePause').textContent = paused ? 'ادامه' : 'مکث';
});
$('moveNext').addEventListener('click', () => {
  // Skip the rest of this move: jump to the first step of the next move.
  const cur = steps[stepIndex].move;
  let i = stepIndex + 1;
  while (i < steps.length && (steps[i].move === cur)) i++;
  enterStep(i);
});
$('movePrev').addEventListener('click', () => {
  // Back to the first set of the previous move (or the start of this one).
  const st = steps[stepIndex];
  const target = st.set > 1 ? st.move : Math.max(0, st.move - 1);
  enterStep(steps.findIndex((s) => s.type === 'move' && s.move === target));
});
$('restGo').addEventListener('click', () => enterStep(stepIndex + 1));
$('doneClose').addEventListener('click', () => window.close());
$('doneAgain').addEventListener('click', () => enterStep(0));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.state || changes.offset)) load().then(tick);
});

init();
