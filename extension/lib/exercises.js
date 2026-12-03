// Exercise library, routines, and the animation loader.
//
// Animations: a few moves ship inside the extension so they work offline;
// the rest are downloaded from the server the first time they are needed and
// kept in Cache Storage. File names carry a version (name.vN.webp), so a
// changed animation gets a new URL and a fresh download.

import { DEFAULT_SERVER_URL } from '../config.js';

// kind 'time': `seconds` per set (split in two halves when perSide).
// kind 'reps': `reps` per set at `secPerRep` seconds each.
export const MOVES = {
  'chin-tuck': { name: 'چانه به داخل', part: 'گردن', kind: 'reps', reps: 8, secPerRep: 4, guide: 'سر رو صاف و افقی عقب ببر، نگاه روبه‌رو. انگار غبغب می‌سازی.' },
  'neck-nod': { name: 'خم کردن گردن به جلو و بالا', part: 'گردن', kind: 'reps', reps: 6, secPerRep: 5, guide: 'چونه آروم سمت سینه، بعد کمی بالا رو نگاه کن. سر رو زیاد عقب نبر.' },
  'neck-tilt': { name: 'کشش جانبی گردن', part: 'گردن', kind: 'time', seconds: 40, perSide: true, guide: 'گوش رو آروم به شونه نزدیک کن، شونه‌ها پایین بمونه.' },
  'shoulder-rolls': { name: 'چرخش شانه', part: 'شانه', kind: 'reps', reps: 10, secPerRep: 3, guide: 'شونه‌ها بالا، عقب، پایین؛ آروم و دایره‌ای.' },
  'shoulder-blade-squeeze': { name: 'جمع کردن کتف', part: 'پشت', kind: 'reps', reps: 10, secPerRep: 3, guide: 'کتف‌ها رو به هم نزدیک کن و ۲ ثانیه نگه دار.' },
  'side-stretch': { name: 'کشش پهلو', part: 'پهلو', kind: 'time', seconds: 40, perSide: true, guide: 'دست بالای سر، آروم به طرف مقابل خم شو. لگن ثابت.' },
  'chest-stretch': { name: 'کشش سینه', part: 'سینه', kind: 'time', seconds: 20, guide: 'دست‌ها پشت سر، آرنج‌ها رو باز کن و سینه رو جلو بده.' },
  'seated-twist': { name: 'چرخش نشسته', part: 'کمر', kind: 'time', seconds: 40, perSide: true, guide: 'روی صندلی بچرخ و دسته یا پشتی صندلی رو بگیر.' },
  'figure-four': { name: 'کشش لگن (عدد ۴)', part: 'لگن', kind: 'time', seconds: 40, perSide: true, guide: 'مچ پا روی زانوی دیگه، کمر صاف، کمی جلو خم شو.' },
  'wrist-stretch': { name: 'کشش مچ و ساعد', part: 'مچ', kind: 'time', seconds: 40, perSide: true, guide: 'کف دست رو به جلو، انگشت‌ها رو آروم به عقب بکش.' },
  'finger-fists': { name: 'باز و بسته کردن انگشت‌ها', part: 'دست', kind: 'reps', reps: 10, secPerRep: 2, guide: 'مشت محکم، بعد انگشت‌ها کاملاً باز.' },
  'desk-push-up': { name: 'شنا روی لبه‌ی میز', part: 'بازو و سینه', kind: 'reps', reps: 8, secPerRep: 4, guide: 'دست‌ها روی لبه‌ی میز، بدن صاف، آروم پایین برو.' },
  'calf-raises': { name: 'بلند شدن روی پنجه', part: 'ساق پا', kind: 'reps', reps: 12, secPerRep: 2.5, guide: 'آروم روی پنجه برو و آروم پایین بیا، دست روی میز.' },
  'chair-sit-stand': { name: 'نشستن و بلند شدن از صندلی', part: 'ران و باسن', kind: 'reps', reps: 10, secPerRep: 4, guide: 'بدون کمک دست، آروم بشین و بلند شو.' },
  'hamstring-stretch': { name: 'کشش پشت ران', part: 'پشت ران', kind: 'time', seconds: 40, perSide: true, guide: 'پاشنه جلو، از لگن خم شو، کمر صاف.' },
  'quad-stretch': { name: 'کشش جلوی ران', part: 'جلوی ران', kind: 'time', seconds: 40, perSide: true, guide: 'یک دست روی میز، مچ پا رو بگیر، زانوها کنار هم.' },
  'ankle-circles': { name: 'چرخش مچ پا', part: 'مچ پا', kind: 'time', seconds: 40, perSide: true, guide: 'پا رو کمی بلند کن و دایره‌های آروم بزن.' },
  'slow-march': { name: 'قدم آرام درجا', part: 'گردش خون', kind: 'time', seconds: 30, sets: 1, guide: 'آهسته و بدون پرش؛ فقط خون پاها راه بیفته.' },
  'eye-rest-20-20-20': { name: 'استراحت چشم ۲۰-۲۰-۲۰', part: 'چشم', kind: 'time', seconds: 30, sets: 1, guide: 'به دورترین نقطه نگاه کن، بعد چشم‌ها رو آروم دایره‌ای بچرخون.' },
};

export const ROUTINES = [
  { title: 'گردن و شانه', moves: ['chin-tuck', 'neck-tilt', 'shoulder-rolls', 'side-stretch'] },
  { title: 'ستون فقرات', moves: ['shoulder-blade-squeeze', 'seated-twist', 'chest-stretch', 'figure-four'] },
  { title: 'پا و گردش خون', moves: ['calf-raises', 'chair-sit-stand', 'ankle-circles', 'hamstring-stretch'] },
  { title: 'دست و مچ برای تایپ زیاد', moves: ['wrist-stretch', 'finger-fists', 'desk-push-up', 'shoulder-rolls'] },
  { title: 'ایستاده کامل', moves: ['side-stretch', 'quad-stretch', 'calf-raises', 'chest-stretch'] },
  { title: 'چشم و ذهن', moves: ['eye-rest-20-20-20', 'chin-tuck', 'seated-twist', 'slow-march'] },
];

export const SET_REST = 10; // seconds between sets
export const DEFAULT_SETS = 2;

export function setsOf(id) {
  return MOVES[id].sets || DEFAULT_SETS;
}

export function setSeconds(id) {
  const m = MOVES[id];
  return m.kind === 'time' ? m.seconds : Math.round(m.reps * m.secPerRep);
}

export function doseLabel(id, fa) {
  const m = MOVES[id];
  if (m.kind === 'reps') return `${fa(m.reps)} تکرار`;
  return m.perSide ? `${fa(m.seconds / 2)} ثانیه هر طرف` : `${fa(m.seconds)} ثانیه`;
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// The whole group gets the same routine for a given break: it depends only
// on the group, the run and the cycle. Chin tuck and neck nod take turns.
// Exercises may use about this share of the break; the rest stays free.
export const BREAK_SHARE = 0.55;

export function moveSeconds(id) {
  return setsOf(id) * setSeconds(id) + (setsOf(id) - 1) * SET_REST;
}

// Shorter breaks get fewer moves: moves are taken in order while they fit in
// BREAK_SHARE of the break (always at least one). A 5-minute break gets 1–2
// moves, a long break gets the whole routine.
export function routineFor(groupId, startedAt, cycle, breakMs) {
  const idx = (hash(`${groupId}:${startedAt}`) + cycle) % ROUTINES.length;
  const r = ROUTINES[idx];
  const all = r.moves.map((id) => (id === 'chin-tuck' && cycle % 2 === 0 ? 'neck-nod' : id));
  const budget = breakMs ? (breakMs / 1000) * BREAK_SHARE : Infinity;
  const moves = [];
  let seconds = 0;
  for (const id of all) {
    const add = moveSeconds(id) + (moves.length ? SET_REST : 0);
    if (moves.length && seconds + add > budget) break;
    moves.push(id);
    seconds += add;
  }
  return { title: r.title, moves, seconds };
}

// Length of the break that belongs to `cycle` for a model from models.js.
export function breakMsFor(model, cycle) {
  const long = model.longEvery && cycle % model.longEvery === 0;
  return (long ? model.longBreak : model.shortBreak) * 60000;
}

// ---- animations ---------------------------------------------------------

const CACHE = 'nafas-exercises-v1';
const BUNDLED = {
  'calf-raises': 'calf-raises.v1.webp',
  'chin-tuck': 'chin-tuck.v1.webp',
  'neck-tilt': 'neck-tilt.v1.webp',
  'shoulder-rolls': 'shoulder-rolls.v1.webp',
  'side-stretch': 'side-stretch.v1.webp',
};
const base = () => `${DEFAULT_SERVER_URL.replace(/\/+$/, '')}/exercises`;

let manifest = null;
async function getManifest() {
  if (manifest) return manifest;
  try {
    const res = await fetch(`${base()}/manifest.json`, { cache: 'no-cache' });
    if (res.ok) manifest = await res.json();
  } catch {
    // offline: only bundled moves are available
  }
  return manifest;
}

const bundledUrl = (id) => (BUNDLED[id] ? chrome.runtime.getURL(`exercises/${BUNDLED[id]}`) : null);

// Returns a URL usable in <img src>, or null if the move is unavailable.
export async function exerciseUrl(id) {
  const m = await getManifest();
  const remote = m && m.exercises && m.exercises[id];
  if (!remote || remote.file === BUNDLED[id]) return bundledUrl(id);
  const url = `${base()}/${remote.file}`;
  try {
    const cache = await caches.open(CACHE);
    let res = await cache.match(url);
    if (!res) {
      res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      await cache.put(url, res.clone());
    }
    return URL.createObjectURL(await res.blob());
  } catch {
    return bundledUrl(id);
  }
}

// Download the given moves ahead of time so the break window does not wait.
export async function prefetch(ids) {
  await Promise.all(ids.map((id) => exerciseUrl(id).then((u) => {
    if (u && u.startsWith('blob:')) URL.revokeObjectURL(u);
  })));
}
