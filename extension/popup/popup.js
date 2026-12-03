import { api, register, getSettings, cachedState, serverNow } from '../lib/api.js';
import {
  MODELS,
  MIN_CYCLES,
  MAX_CYCLES,
  currentPhase,
  totalDuration,
  formatClock,
  formatDuration,
  fa,
} from '../lib/models.js';
import {
  toJalali, toGregorian, monthLength, jWeekday, tehranParts, isoDate, parseIso,
  MONTHS, WEEKDAYS, WEEKDAYS_SHORT,
} from '../lib/jalali.js';
import { routineFor, breakMsFor, MOVES, exerciseUrl } from '../lib/exercises.js';

const app = document.getElementById('app');
const errorBox = document.getElementById('error');

// UI-only state (not sent anywhere until the owner confirms).
const ui = {
  picking: false,
  modelId: 'pomodoro',
  cycles: 4,
  armed: null, // id of a destructive button waiting for a second click
  adv: null, // advanced (automatic start) form, see advFrom()
  editingAuto: false,
};
let exercisesOn = true;

let state = null;
let offset = 0;
let shownPhase = null;

// ---- tiny DOM helper (textContent only, never innerHTML) ----------------

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'hidden') el.hidden = true;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function showError(message) {
  errorBox.textContent = message || '';
  errorBox.hidden = !message;
}

async function run(fn) {
  showError('');
  try {
    await fn();
  } catch (err) {
    showError(err.message);
  }
  ({ state, offset } = await cachedState());
  chrome.runtime.sendMessage({ type: 'evaluate' }).catch(() => {});
  render();
}

// Two-click confirmation for destructive actions.
function confirmButton(id, label, armedLabel, action, cls = 'btn danger') {
  const armed = ui.armed === id;
  return h('button', {
    class: cls,
    onclick: () => {
      if (!armed) {
        ui.armed = id;
        render();
        setTimeout(() => {
          if (ui.armed === id) {
            ui.armed = null;
            render();
          }
        }, 4000);
        return;
      }
      ui.armed = null;
      run(action);
    },
  }, armed ? armedLabel : label);
}

// ---- views --------------------------------------------------------------

async function render() {
  shownPhase = null;
  const settings = await getSettings();
  app.replaceChildren();

  if (!settings.token) {
    app.append(registerView());
    return;
  }
  if (!state) {
    app.append(h('p', { class: 'muted center' }, 'در حال اتصال به سرور…'));
    app.append(h('button', { class: 'link', onclick: () => run(() => api.state()) }, 'تلاش دوباره'));
    return;
  }
  if (!state.group) {
    app.append(...noGroupView());
  } else {
    app.append(...groupView(state.group));
  }
  app.append(footerLinks());
  tick();
}

function registerView() {
  const input = h('input', { class: 'input', placeholder: 'مثلاً: علیرضا', maxlength: '40' });
  const submit = () => run(() => register(input.value));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  setTimeout(() => input.focus(), 0);
  return h('section', { class: 'panel' },
    h('h2', {}, 'سلام! 👋'),
    h('p', { class: 'muted' }, 'اسمت رو بنویس تا هم‌تیمی‌هات ببیننت.'),
    h('div', { class: 'field' }, input),
    h('button', { class: 'btn primary block', onclick: submit }, 'شروع'),
  );
}

function noGroupView() {
  const groupName = h('input', { class: 'input', placeholder: 'مثلاً: تیم بک‌اند', maxlength: '40' });
  const code = h('input', { class: 'input code', placeholder: 'ABC123', maxlength: '8' });
  const join = () => run(() => api.joinGroup(code.value));
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  return [
    h('p', { class: 'muted' }, `${state.user.name} عزیز، هنوز عضو هیچ گروهی نیستی.`),
    h('section', { class: 'panel' },
      h('h2', {}, 'عضویت با کد'),
      h('p', { class: 'muted small' }, 'کد ۶ حرفی را از سازنده‌ی گروه بگیر.'),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, code),
        h('button', { class: 'btn primary', onclick: join }, 'عضویت')),
    ),
    h('div', { class: 'or' }, 'یا'),
    h('section', { class: 'panel' },
      h('h2', {}, 'ساخت گروه جدید'),
      h('p', { class: 'muted small' }, 'تو سازنده می‌شوی و مدل استراحت تیم را انتخاب می‌کنی.'),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, groupName),
        h('button', { class: 'btn primary', onclick: () => run(() => api.createGroup(groupName.value)) }, 'ساخت')),
    ),
  ];
}

function groupView(group) {
  const ph = currentPhase(group.schedule, serverNow(offset));
  const out = [];

  out.push(h('div', { class: 'row between' },
    h('strong', { style: 'font-size:15px' }, group.name),
    h('span', { class: 'chip' + (group.isOwner ? '' : ' gray') }, group.isOwner ? 'سازنده' : 'عضو'),
  ));

  if (group.isOwner) {
    out.push(h('section', { class: 'panel' },
      h('h2', {}, 'کد دعوت'),
      h('div', { class: 'code-box' },
        h('span', { class: 'code' }, group.code),
        h('div', { class: 'actions' },
          h('button', {
            class: 'btn ghost',
            onclick: async (e) => {
              await navigator.clipboard.writeText(group.code);
              e.target.textContent = 'کپی شد ✓';
            },
          }, 'کپی'),
          confirmButton('regen', 'کد جدید', 'مطمئنی؟', () => api.regenerateCode(), 'btn ghost'),
        ),
      ),
      h('p', { class: 'muted small', style: 'margin:6px 0 0' },
        'هم‌تیمی‌ها با این کد عضو می‌شوند. اگر کد لو رفت، کد جدید بساز.'),
    ));
  }

  out.push(statusPanel(group, ph));

  const canPick = group.isOwner && (ph.state === 'idle' || ph.state === 'ready' || ph.state === 'finished');
  if (canPick && (ui.picking || ph.state === 'idle')) {
    out.push(modelPicker(group));
  } else if (group.schedule.modelId) {
    out.push(modelInfo(group.schedule.modelId, group.schedule.cycles));
  }

  if (ui.editingAuto && group.isOwner) out.push(autoEditorPanel(group));
  else if (group.auto) out.push(autoPanel(group));
  out.push(exercisePanel(group, ph));
  out.push(membersPanel(group));

  out.push(h('div', { class: 'actions' },
    group.isOwner
      ? confirmButton('delete', 'حذف گروه', 'مطمئنی؟ دوباره بزن', () => api.deleteGroup())
      : confirmButton('leave', 'خروج از گروه', 'مطمئنی؟ دوباره بزن', () => api.leaveGroup()),
  ));
  return out;
}

function statusPanel(group, ph) {
  const owner = group.isOwner;
  const model = MODELS[group.schedule.modelId];

  if (ph.state === 'idle') {
    return h('section', { class: 'panel status' },
      h('p', { class: 'muted' }, owner
        ? 'یک مدل انتخاب کن، تأیید کن، و وقتی هم‌تیمی‌ها عضو شدند تایمر را شروع کن.'
        : 'منتظر انتخاب مدل توسط سازنده‌ی گروه…'),
    );
  }

  const auto = group.schedule && group.auto;
  if (auto && auto.nextRunAt && (ph.state === 'ready' || ph.state === 'finished')) {
    return h('section', { class: 'panel status' },
      h('span', { class: 'chip gray' }, 'منتظر شروع خودکار'),
      h('div', { class: 'clock', style: 'font-size:30px' }, whenLabel(auto.nextRunAt)),
      h('p', { class: 'muted small', style: 'margin:0' },
        `${model.title} · ${fa(group.schedule.cycles)} حلقه · همه‌ی اعضا با هم شروع می‌کنن`),
      owner && h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => run(() => api.start()) }, 'الان شروع کن'),
        auto.skipDate
          ? h('button', { class: 'btn ghost', onclick: () => run(() => api.skipNext(false)) }, `لغو رد شدن ${dayName(auto.skipDate)}`)
          : h('button', { class: 'btn ghost', onclick: () => run(() => api.skipNext(true)) }, `${whenDay(auto.nextRunAt)} رد شه`),
        !ui.picking && h('button', { class: 'btn ghost', onclick: () => { ui.picking = true; render(); } }, 'تغییر مدل'),
      ),
      auto.skipDate && h('p', { class: 'muted small', style: 'margin:6px 0 0' }, `${dayName(auto.skipDate)} اجرا نمی‌شه.`),
    );
  }

  if (ph.state === 'ready' || ph.state === 'finished') {
    const finished = ph.state === 'finished';
    return h('section', { class: 'panel status' },
      h('p', {}, finished ? '🎉 همه‌ی حلقه‌ها تموم شد.' : 'مدل انتخاب شد و آماده‌ی شروع است.'),
      h('p', { class: 'muted small' },
        `${model.title} · ${fa(group.schedule.cycles)} حلقه · ${formatDuration(totalDuration(model.id, group.schedule.cycles))}`),
      owner
        ? h('div', { class: 'actions' },
          h('button', { class: 'btn primary', onclick: () => run(() => api.start()) },
            finished ? 'شروع دوباره' : 'شروع تایمر برای همه'),
          !ui.picking && h('button', { class: 'btn ghost', onclick: () => { ui.picking = true; render(); } }, 'تغییر مدل'),
        )
        : h('p', { class: 'muted small' }, finished ? '' : 'منتظر شروع توسط سازنده…'),
    );
  }

  // running or paused
  const isBreak = ph.phase.type === 'break';
  const label = isBreak ? (ph.phase.long ? 'استراحت بلند' : 'استراحت') : 'زمان کار';
  return h('section', { class: `panel status ${isBreak ? 'break' : 'work'}` },
    h('span', { class: 'chip' + (isBreak ? ' break' : '') }, ph.state === 'paused' ? `${label} · متوقف ⏸` : label),
    h('div', { class: 'clock', 'data-clock': '' }, formatClock(ph.remaining)),
    h('p', { class: 'muted small', style: 'margin:0' },
      `${model.title} · دور ${fa(ph.phase.cycle)} از ${fa(ph.cycles)}`),
    owner && h('div', { class: 'actions' },
      ph.state === 'running'
        ? h('button', { class: 'btn ghost', onclick: () => run(() => api.pause()) }, 'مکث')
        : h('button', { class: 'btn primary', onclick: () => run(() => api.resume()) }, 'ادامه'),
      confirmButton('stop', 'توقف کامل', 'مطمئنی؟', () => api.stop()),
    ),
  );
}

function modelDetails(m) {
  return h('details', {},
    h('summary', {}, 'اطلاعات بیشتر'),
    h('dl', {},
      h('dt', {}, 'ترتیب اجرا'),
      h('dd', {}, h('ol', {}, m.steps.map((s) => h('li', {}, s)))),
      h('dt', {}, 'مناسب برای'),
      h('dd', {}, m.goodFor),
      h('dt', {}, 'نقطه‌ی قوت'),
      h('dd', {}, m.pros),
      h('dt', {}, 'نقطه‌ی ضعف'),
      h('dd', {}, m.cons),
    ),
  );
}

function fixedLine(m) {
  const parts = [`کار ${fa(m.work)} دقیقه`, `استراحت ${fa(m.shortBreak)} دقیقه`];
  if (m.longEvery) parts.push(`استراحت بلند ${fa(m.longBreak)} دقیقه بعد از هر ${fa(m.longEvery)} دور`);
  return h('div', { class: 'fixed' }, '🔒 ', parts.join(' · '), ' (اعداد استاندارد و ثابت)');
}

function modelPicker(group) {
  const cards = Object.values(MODELS).map((m) =>
    h('div', {
      class: 'model' + (ui.modelId === m.id ? ' selected' : ''),
      role: 'radio',
      'aria-checked': ui.modelId === m.id ? 'true' : 'false',
      tabindex: '0',
      onclick: (e) => {
        if (e.target.closest('details')) return;
        ui.modelId = m.id;
        render();
      },
    },
    h('div', { class: 'head' }, h('strong', {}, m.title), h('span', { class: 'badge' }, m.badge)),
    h('p', {}, m.summary),
    fixedLine(m),
    modelDetails(m)),
  );

  const total = formatDuration(totalDuration(ui.modelId, ui.cycles));
  return h('section', { class: 'panel' },
    h('h2', {}, 'انتخاب مدل'),
    h('div', { class: 'models', role: 'radiogroup' }, cards),
    h('div', { class: 'row between', style: 'margin-top:12px' },
      h('span', {}, 'تعداد حلقه'),
      h('div', { class: 'stepper' },
        h('button', { onclick: () => { ui.cycles = Math.min(MAX_CYCLES, ui.cycles + 1); render(); }, 'aria-label': 'بیشتر' }, '+'),
        h('span', { class: 'value' }, fa(ui.cycles)),
        h('button', { onclick: () => { ui.cycles = Math.max(MIN_CYCLES, ui.cycles - 1); render(); }, 'aria-label': 'کمتر' }, '−'),
      ),
    ),
    h('p', { class: 'muted small', style: 'margin:4px 0 10px' },
      `هر حلقه = یک دور کار + یک استراحت. مدت کل: ${total}`),
    advancedSection(group),
    h('div', { class: 'actions' },
      h('button', {
        class: 'btn primary',
        onclick: () => run(async () => {
          await api.selectModel(ui.modelId, ui.cycles);
          await saveAuto(group);
          ui.picking = false;
        }),
      }, 'تأیید مدل'),
      group.schedule.modelId && h('button', { class: 'btn ghost', onclick: () => { ui.picking = false; render(); } }, 'انصراف'),
    ),
  );
}

function modelInfo(modelId, cycles) {
  const m = MODELS[modelId];
  return h('section', { class: 'panel' },
    h('div', { class: 'model', style: 'cursor:default;border:0;padding:0' },
      h('div', { class: 'head' }, h('strong', {}, m.title), h('span', { class: 'badge' }, m.badge)),
      h('p', {}, m.summary),
      fixedLine(m),
      h('div', { class: 'fixed' }, `🔁 ${fa(cycles)} حلقه · مدت کل ${formatDuration(totalDuration(m.id, cycles))}`),
      modelDetails(m)),
  );
}

function membersPanel(group) {
  const online = group.members.filter((m) => m.online).length;
  return h('section', { class: 'panel' },
    h('h2', {}, `اعضا (${fa(group.members.length)} نفر، ${fa(online)} آنلاین)`),
    h('ul', { class: 'members' },
      group.members.map((m) => h('li', {},
        h('span', { class: 'dot' + (m.online ? ' on' : ''), title: m.online ? 'آنلاین' : 'آفلاین' }),
        h('span', { class: 'name' }, m.name, m.id === state.user.id ? ' (تو)' : ''),
        m.isOwner && h('span', { class: 'chip' }, 'سازنده'),
        group.isOwner && !m.isOwner && confirmButton(`kick:${m.id}`, '✕', 'حذف؟', () => api.kick(m.id), 'icon-btn'),
      )),
    ),
  );
}

// ---- automatic daily start ----------------------------------------------

const DAY = 86400000;

function todayParts() {
  return tehranParts(serverNow(offset));
}

function hm(ms) {
  const p = tehranParts(ms);
  return fa(`${p.hh}:${String(p.mi).padStart(2, '0')}`);
}

function jLabel(gy, gm, gd) {
  const j = toJalali(gy, gm, gd);
  return `${fa(j.jd)} ${MONTHS[j.jm - 1]} ${fa(j.jy)}`;
}

function dayName(iso) {
  const p = parseIso(iso);
  const t = todayParts();
  const days = Math.round((Date.UTC(p.gy, p.gm - 1, p.gd) - Date.UTC(t.gy, t.gm - 1, t.gd)) / DAY);
  if (days === 0) return 'امروز';
  if (days === 1) return 'فردا';
  const j = toJalali(p.gy, p.gm, p.gd);
  return `${WEEKDAYS[jWeekday(j.jy, j.jm, j.jd)]} ${fa(j.jd)} ${MONTHS[j.jm - 1]}`;
}

function whenDay(ms) {
  const p = tehranParts(ms);
  return dayName(isoDate(p.gy, p.gm, p.gd));
}

function whenLabel(ms) {
  return `${whenDay(ms)} ${hm(ms)}`;
}

function daysLabel(days) {
  const k = days.join(',');
  if (k === '0,1,2,3,4,5,6') return 'همه‌ی روزها';
  if (k === '0,1,2,3,4') return 'شنبه تا چهارشنبه';
  if (k === '0,1,2,3,4,5') return 'شنبه تا پنج‌شنبه';
  return days.map((d) => WEEKDAYS[d]).join('، ');
}

// Form state, seeded from the saved settings (or sensible defaults).
function advFrom(group) {
  const a = group.auto;
  const t = todayParts();
  const until = a && a.until ? parseIso(a.until) : null;
  const j = until ? toJalali(until.gy, until.gm, until.gd) : toJalali(t.gy, t.gm, t.gd);
  return {
    enabled: Boolean(a),
    time: a ? a.time : '09:00',
    days: new Set(a ? a.days : [0, 1, 2, 3, 4]),
    endMode: a && a.until ? 'date' : 'none',
    until: until ? { jy: j.jy, jm: j.jm, jd: j.jd } : null,
    calY: j.jy,
    calM: j.jm,
    open: Boolean(a),
  };
}

function advPayload(adv) {
  if (!adv.enabled) return { enabled: false };
  let until = null;
  if (adv.endMode === 'date') {
    if (!adv.until) throw new Error('تاریخ پایان رو از تقویم انتخاب کن.');
    const g = toGregorian(adv.until.jy, adv.until.jm, adv.until.jd);
    until = isoDate(g.gy, g.gm, g.gd);
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(adv.time)) throw new Error('ساعت شروع رو کامل وارد کن.');
  if (!adv.days.size) throw new Error('حداقل یک روز رو انتخاب کن.');
  return { enabled: true, time: adv.time, days: [...adv.days].sort(), until };
}

async function saveAuto(group) {
  const adv = ui.adv || advFrom(group);
  const payload = advPayload(adv);
  if (!payload.enabled && !group.auto) return;
  await api.setAuto(payload);
}

function advSummary(adv) {
  if (!adv.enabled) return 'بدون این گزینه، حلقه‌ها فقط امروز و با دکمه‌ی شروع اجرا می‌شن.';
  const end = adv.endMode === 'date' && adv.until
    ? `تا ${fa(adv.until.jd)} ${MONTHS[adv.until.jm - 1]} ${fa(adv.until.jy)}`
    : 'بدون تاریخ پایان';
  return `${daysLabel([...adv.days].sort())} ساعت ${fa(adv.time)} خودکار شروع می‌شه، ${end}.`;
}

function advancedForm(adv) {
  const set = (fn) => { fn(); render(); };
  const time = h('input', { class: 'input', type: 'time', value: adv.time, step: '60', style: 'text-align:center;font-weight:700' });
  time.addEventListener('change', () => { adv.time = time.value; render(); });

  const dayBtns = WEEKDAYS_SHORT.map((l, d) => h('button', {
    class: 'day' + (adv.days.has(d) ? ' on' : ''),
    'aria-pressed': adv.days.has(d) ? 'true' : 'false',
    title: WEEKDAYS[d],
    onclick: () => set(() => (adv.days.has(d) ? adv.days.delete(d) : adv.days.add(d))),
  }, l));

  const len = monthLength(adv.calY, adv.calM);
  const lead = jWeekday(adv.calY, adv.calM, 1);
  const t = todayParts();
  const tj = toJalali(t.gy, t.gm, t.gd);
  const todayKey = tj.jy * 10000 + tj.jm * 100 + tj.jd;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(h('span', {}));
  for (let d = 1; d <= len; d++) {
    const key = adv.calY * 10000 + adv.calM * 100 + d;
    const sel = adv.until && adv.until.jy === adv.calY && adv.until.jm === adv.calM && adv.until.jd === d;
    const past = key < todayKey;
    cells.push(h('button', {
      class: 'cal-day' + (sel ? ' sel' : '') + (adv.days.has((lead + d - 1) % 7) ? '' : ' off'),
      disabled: past,
      onclick: () => set(() => { adv.until = { jy: adv.calY, jm: adv.calM, jd: d }; adv.endMode = 'date'; }),
    }, fa(d)));
  }
  const move = (delta) => set(() => {
    let m = adv.calM + delta;
    let y = adv.calY;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    adv.calM = m;
    adv.calY = y;
  });

  const radio = (value, label) => {
    const r = h('input', { type: 'radio', name: 'endMode', checked: adv.endMode === value });
    r.addEventListener('change', () => set(() => { adv.endMode = value; }));
    return h('label', { class: 'radio' }, r, label);
  };

  return h('div', { class: 'adv-body' },
    h('label', { class: 'row between switch' },
      h('strong', {}, 'شروع خودکار هر روز'),
      (() => {
        const c = h('input', { type: 'checkbox', checked: adv.enabled });
        c.addEventListener('change', () => set(() => { adv.enabled = c.checked; }));
        return c;
      })(),
    ),
    adv.enabled && h('div', { class: 'adv-fields' },
      h('div', { class: 'field' }, h('label', {}, 'ساعت شروع (به وقت تهران)'), time),
      h('div', { class: 'field' },
        h('label', {}, 'روزهای اجرا'),
        h('div', { class: 'days' }, dayBtns),
        h('div', { class: 'actions', style: 'margin-top:6px' },
          h('button', { class: 'chip-btn', onclick: () => set(() => { adv.days = new Set([0, 1, 2, 3, 4]); }) }, 'شنبه تا چهارشنبه'),
          h('button', { class: 'chip-btn', onclick: () => set(() => { adv.days = new Set([0, 1, 2, 3, 4, 5, 6]); }) }, 'همه‌ی روزها'),
        ),
      ),
      h('div', { class: 'field' },
        h('label', {}, 'تا کی؟'),
        radio('none', 'نامحدود'),
        radio('date', 'تا تاریخ'),
        adv.endMode === 'date' && h('div', { class: 'cal' },
          h('div', { class: 'row between' },
            h('button', { class: 'cal-nav', 'aria-label': 'ماه قبل', onclick: () => move(-1) }, '›'),
            h('strong', { class: 'small' }, `${MONTHS[adv.calM - 1]} ${fa(adv.calY)}`),
            h('button', { class: 'cal-nav', 'aria-label': 'ماه بعد', onclick: () => move(1) }, '‹'),
          ),
          h('div', { class: 'cal-grid' },
            WEEKDAYS_SHORT.map((w) => h('span', { class: 'cal-w' }, w)),
            cells,
          ),
        ),
      ),
    ),
    h('p', { class: 'adv-summary' + (adv.enabled ? ' on' : '') }, advSummary(adv)),
  );
}

function advancedSection(group) {
  if (!ui.adv) ui.adv = advFrom(group);
  const adv = ui.adv;
  return h('div', { class: 'adv' },
    h('button', {
      class: 'adv-head',
      'aria-expanded': adv.open ? 'true' : 'false',
      onclick: () => { adv.open = !adv.open; render(); },
    }, h('span', {}, 'تنظیمات پیشرفته'), h('span', { class: 'muted small' }, adv.open ? '▲' : (adv.enabled ? 'شروع خودکار روشن ▼' : '▼'))),
    adv.open && advancedForm(adv),
  );
}

function autoEditorPanel(group) {
  if (!ui.adv) ui.adv = advFrom(group);
  ui.adv.open = true;
  return h('section', { class: 'panel' },
    h('h2', {}, 'برنامه‌ی خودکار'),
    advancedForm(ui.adv),
    h('div', { class: 'actions' },
      h('button', {
        class: 'btn primary',
        onclick: () => run(async () => {
          await api.setAuto(advPayload(ui.adv));
          ui.editingAuto = false;
          ui.adv = null;
        }),
      }, 'ذخیره'),
      h('button', { class: 'btn ghost', onclick: () => { ui.editingAuto = false; ui.adv = null; render(); } }, 'انصراف'),
    ),
  );
}

function autoPanel(group) {
  const a = group.auto;
  const until = a.until
    ? (() => {
      const p = parseIso(a.until);
      const t = todayParts();
      const left = Math.round((Date.UTC(p.gy, p.gm - 1, p.gd) - Date.UTC(t.gy, t.gm - 1, t.gd)) / DAY);
      return `${jLabel(p.gy, p.gm, p.gd)} (${fa(left)} روز مانده)`;
    })()
    : 'نامحدود';
  return h('section', { class: 'panel' },
    h('div', { class: 'row between' },
      h('h2', { style: 'margin:0' }, 'برنامه‌ی خودکار'),
      group.isOwner && h('button', { class: 'link', onclick: () => { ui.editingAuto = true; ui.adv = null; render(); } }, 'ویرایش'),
    ),
    h('dl', { class: 'kv' },
      h('dt', {}, 'ساعت'), h('dd', {}, `${fa(a.time)} به وقت تهران`),
      h('dt', {}, 'روزها'), h('dd', {}, daysLabel(a.days)),
      h('dt', {}, 'تا'), h('dd', {}, until),
      h('dt', {}, 'اجرای بعدی'), h('dd', {}, a.nextRunAt ? whenLabel(a.nextRunAt) : 'اجرایی نمانده'),
    ),
    group.isOwner && confirmButton('autoOff', 'توقف برنامه‌ی خودکار', 'مطمئنی؟ دوباره بزن',
      () => api.setAuto({ enabled: false }), 'btn danger block'),
  );
}

// ---- exercises -----------------------------------------------------------

function exercisePanel(group, ph) {
  const toggle = h('input', { type: 'checkbox', checked: exercisesOn });
  toggle.addEventListener('change', async () => {
    exercisesOn = toggle.checked;
    await chrome.storage.local.set({ exercisesOn });
    render();
  });
  const head = h('div', { class: 'row between' },
    h('h2', { style: 'margin:0' }, 'ورزش در استراحت'),
    h('label', { class: 'row small muted' }, toggle, exercisesOn ? 'روشن' : 'خاموش'),
  );
  if (!exercisesOn) {
    return h('section', { class: 'panel' }, head,
      h('p', { class: 'muted small', style: 'margin:6px 0 0' }, 'خاموشه؛ پنجره‌ی استراحت فقط تایمر و پیام رو نشون می‌ده.'));
  }
  const running = ph.state === 'running' || ph.state === 'paused';
  if (!running || !group.schedule.startedAt) {
    return h('section', { class: 'panel' }, head,
      h('p', { class: 'muted small', style: 'margin:6px 0 0' },
        'توی استراحت‌های کوتاه ۱ یا ۲ حرکت و توی استراحت بلند تا ۴ حرکت سبک پیشنهاد می‌شه. همه‌ی اعضای گروه همون برنامه رو با هم انجام می‌دن.'));
  }
  const model = MODELS[group.schedule.modelId];
  const breakMs = ph.phase.type === 'break' ? ph.phase.duration : (model ? breakMsFor(model, ph.phase.cycle) : 0);
  const r = routineFor(group.id, group.schedule.startedAt, ph.phase.cycle, breakMs);
  const thumbs = h('div', { class: 'thumbs' }, r.moves.map((id) => {
    const img = h('img', { alt: MOVES[id].name, title: MOVES[id].name });
    exerciseUrl(id).then((u) => { if (u) img.src = u; });
    return img;
  }));
  return h('section', { class: 'panel' }, head,
    h('p', { class: 'muted small', style: 'margin:6px 0' },
      `${ph.phase.type === 'break' ? 'همین استراحت' : 'استراحت بعدی'}: ${r.title} · ${fa(r.moves.length)} حرکت`),
    thumbs,
    h('p', { class: 'health small' }, 'اگه درد یا شرایط پزشکی خاص داری، حرکتی رو که اذیتت می‌کنه انجام نده.'),
  );
}

function footerLinks() {
  return h('div', { class: 'footer small' },
    h('button', {
      class: 'link',
      onclick: () => {
        const name = prompt('نام جدید:', state.user.name);
        if (name !== null) run(() => api.rename(name));
      },
    }, `تغییر نام (${state.user.name})`),
  );
}

// ---- live clock ---------------------------------------------------------

function tick() {
  const el = app.querySelector('[data-clock]');
  if (!el || !state || !state.group) return;
  const ph = currentPhase(state.group.schedule, serverNow(offset));
  const key = `${ph.state}:${ph.index}`;
  if (shownPhase !== null && key !== shownPhase) {
    shownPhase = null;
    render();
    return;
  }
  shownPhase = key;
  if (ph.state !== 'running' && ph.state !== 'paused') return;
  el.textContent = formatClock(ph.remaining);
}

setInterval(tick, 500);

// Owner edits in another window, or a background poll: refresh the view
// unless the user is typing.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.state) return;
  ({ state, offset } = await cachedState());
  const active = document.activeElement;
  if (active && active.tagName === 'INPUT') return;
  render();
});

(async () => {
  ({ state, offset } = await cachedState());
  exercisesOn = (await chrome.storage.local.get('exercisesOn')).exercisesOn !== false;
  if (state && state.group && state.group.schedule.modelId) {
    ui.modelId = state.group.schedule.modelId;
    ui.cycles = state.group.schedule.cycles;
  }
  render();
  const { token } = await getSettings();
  if (token) run(() => api.state());
})();
