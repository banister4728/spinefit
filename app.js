/* SpineFit PWA Logic — Vanilla JS, Offline-First, Drift-Corrected Timers */
(() => {
  'use strict';

  const DATA = window.SPINEFIT_DATA;
  const MK_DB = (window.MOVEKIT_DB && Array.isArray(window.MOVEKIT_DB.exercises)) ? window.MOVEKIT_DB.exercises : [];
  const MK_MAP = Object.create(null);
  MK_DB.forEach(e => { MK_MAP[String(e.id)] = e; });
  const FEDB = window.FEDB_DATA || { cdnBase: '', sf: {}, mk: {} };
  const APP_VERSION = 'v1.25.0';
  const STORE_KEY = 'spinefit_state_v1';
  const RING_CIRCUM = 2 * Math.PI * 96; // 603.19
  function getNative() {
    return (typeof window.SpineFitNative === 'object' && window.SpineFitNative) ? window.SpineFitNative : null;
  }
  const CAUTION_RE = /(crunch|sit[\s-]?up|russian twist|torso rotation|behind[\s-]the[\s-]neck|behind neck|upright row|barbell shrug|back squat|good morning|standing calf|conventional deadlift)/i;

  function isSpineCaution(mk) {
    if (!mk) return false;
    return CAUTION_RE.test(mk.n) || (mk.a || []).some(a => CAUTION_RE.test(a));
  }

  function mkDemoUrl(mk) {
    return mk && mk.s ? `https://movekit.com/exercises/${encodeURIComponent(mk.s)}` : '';
  }

  function getFedbFor(ex, mk) {
    if (ex && FEDB.sf && FEDB.sf[ex.id]) {
      const s = FEDB.sf[ex.id];
      return { imgs: s.imgs || [], inst: s.inst || [], isLocal: true };
    }
    const mid = (mk && mk.id) || (ex && ex.movekitId);
    if (mid && FEDB.mk && FEDB.mk[String(mid)]) {
      const m = FEDB.mk[String(mid)];
      if (m.localImgs && m.localImgs.length) {
        return { imgs: m.localImgs, inst: m.inst || [], isLocal: true };
      }
      const remote = (m.imgs || []).map(p => `${FEDB.cdnBase}${p}`);
      return { imgs: remote, inst: m.inst || [], isLocal: false };
    }
    return null;
  }

  function renderMkMetaHtml(movekitId, exObj) {
    const mk = movekitId ? MK_MAP[String(movekitId)] : null;
    const fedb = getFedbFor(exObj, mk);
    if (!mk && !fedb) return '';
    const pm = mk ? (mk.pm || []).map(m => `<span class="badge teal">${esc(m)}</span>`).join('') : '';
    const sm = mk ? (mk.sm || []).slice(0, 3).map(m => `<span class="badge sky">${esc(m)}</span>`).join('') : '';
    const eq = mk ? (mk.eq || []).join(', ') : '';
    const metaBits = mk ? [eq, mk.df, mk.m].filter(Boolean).join(' · ') : '';
    const infoBtnId = `info-${esc((exObj && exObj.id) || (mk && mk.id) || '')}`;
    return `
      <div class="mk-meta-box">
        ${(pm || sm) ? `<div class="mk-tags">${pm}${sm}</div>` : ''}
        ${metaBits ? `<div class="small muted">${esc(metaBits)}</div>` : ''}
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-top:2px;">
          <button class="cue-toggle" data-open-info="${infoBtnId}" data-info-ex="${esc((exObj && exObj.id) || '')}" data-info-mk="${esc((mk && mk.id) || '')}" style="color:var(--accent);padding:2px 0;">ⓘ Photos &amp; full details</button>
          ${mk ? `<a class="mk-link" style="margin-top:0;" href="${mkDemoUrl(mk)}" target="_blank" rel="noopener noreferrer">3D Demo ↗</a>` : ''}
        </div>
      </div>
    `;
  }

  /* ---------------- State & Persistence ---------------- */
  const defaultState = () => ({
    settings: {
      voice: true,
      sound: true,
      wakeLock: true,
      hrVoiceAlerts: true,
      gpsTracking: true,
      kmVoiceSummary: true,
      autoPause: true,
      reminders: {
        mobEnabled: false,
        mobTime: '08:00',
        deskEnabled: false,
        deskTime: '15:00'
      },
      lastHrDevice: null,
      restingHR: DATA.profile.defaultRestingHR,
      age: DATA.profile.defaultAge
    },
    lastBackupAt: 0,
    activeTab: 'today',
    guideMode: 'safety',   // 'safety' | 'library'
    mobilityMode: 'daily', // 'daily' | 'desk' | 'warmup'
    gymDay: 'A',
    cardioPlanId: 'w1_2',
    cardioWeekId: 'w1_2',
    customGymExercises: {
      A: [], B: []   // user-added exercises from MoveKit library
    },
    expandedCues: {},      // exerciseId -> boolean
    expandedNotes: {},     // exerciseId -> boolean
    lastWeights: {},       // exerciseId -> last weight string
    lastReps: {},          // exerciseId -> last array of reps
    progressionReady: {},  // exerciseId -> boolean (all sets hit repMax cleanly + green check-in)
    exerciseNotes: {},     // exerciseId -> persistent note string (seat height, pin, grip, etc.)
    activeGymSessionNotes: {
      A: {}, B: {}  // exerciseId -> current workout comment string
    },
    exerciseHistory: {},   // exerciseId -> [{ id, dateISO, day, traffic, sets: [{w, r}], note }]
    activeGymSession: {
      A: {}, B: {}  // exerciseId -> [{ w, r, done }]
    },
    history: []            // [{ id, dateISO, type, ref, title, traffic, note, summary }]
  });

  // Gym days alternate: suggest the one after the last session logged (A if none, or after an old Day C)
  function nextGymDay(history) {
    const last = (history || []).find(h => h.type === 'gym');
    return last && last.ref === 'A' ? 'B' : 'A';
  }

  let state = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      // Day C was retired in v1.25.0: move any exercises the user added there to Day A
      const customOf = (d) => (parsed.customGymExercises && Array.isArray(parsed.customGymExercises[d])) ? parsed.customGymExercises[d] : [];
      const customA = customOf('A');
      const movedFromC = customOf('C').filter(e => e && !customA.some(x => x.id === e.id));
      return {
        ...base,
        ...parsed,
        gymDay: ['A', 'B'].includes(parsed.gymDay) ? parsed.gymDay : nextGymDay(parsed.history),
        settings: {
          ...base.settings,
          ...(parsed.settings || {}),
          reminders: {
            ...base.settings.reminders,
            ...((parsed.settings && parsed.settings.reminders) || {})
          }
        },
        cardioWeekId: parsed.cardioWeekId || ((parsed.cardioPlanId && parsed.cardioPlanId !== 'yellow') ? parsed.cardioPlanId : 'w1_2'),
        lastBackupAt: parsed.lastBackupAt || 0,
        expandedNotes: parsed.expandedNotes || {},
        exerciseNotes: parsed.exerciseNotes || {},
        exerciseHistory: parsed.exerciseHistory || {},
        customGymExercises: {
          A: [...customA, ...movedFromC],
          B: customOf('B')
        },
        activeGymSessionNotes: {
          A: (parsed.activeGymSessionNotes && parsed.activeGymSessionNotes.A) || {},
          B: (parsed.activeGymSessionNotes && parsed.activeGymSessionNotes.B) || {}
        },
        activeGymSession: {
          A: (parsed.activeGymSession && parsed.activeGymSession.A) || {},
          B: (parsed.activeGymSession && parsed.activeGymSession.B) || {}
        }
      };
    } catch {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Could not save state', e);
    }
  }

  /* ---------------- Audio, Haptics, Voice, WakeLock ---------------- */
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function beep(freq = 880, dur = 0.12, gainVal = 0.18, delay = 0) {
    if (!state.settings.sound) return;
    try {
      ensureAudio();
      if (!audioCtx) return;
      const now = audioCtx.currentTime + delay;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    } catch {}
  }

  function isNativeBg() {
    return !!(getNative() && document.hidden);
  }

  function playCue(kind) {
    if (!state.settings.sound) return;
    const n = getNative();
    const useNativeTone = !!(n && typeof n.playCue === 'function');
    if (useNativeTone) {
      try { n.playCue(kind); } catch {}
    }
    if (kind === 'tick') {
      if (!useNativeTone) beep(660, 0.08, 0.12);
      vibrate([40]);
    } else if (kind === 'switch') {
      if (!useNativeTone) { beep(784, 0.11, 0.18, 0); beep(1046, 0.16, 0.18, 0.14); }
      vibrate([90, 60, 90]);
    } else if (kind === 'jog') {
      if (!useNativeTone) { beep(880, 0.13, 0.22, 0); beep(1174, 0.18, 0.22, 0.16); }
      vibrate([140, 70, 140]);
    } else if (kind === 'walk') {
      if (!useNativeTone) { beep(659, 0.14, 0.18, 0); beep(523, 0.18, 0.18, 0.16); }
      vibrate([100, 60, 100, 60, 100]);
    } else if (kind === 'done') {
      if (!useNativeTone) {
        beep(523, 0.12, 0.18, 0);
        beep(659, 0.12, 0.18, 0.13);
        beep(784, 0.12, 0.18, 0.26);
        beep(1046, 0.28, 0.22, 0.39);
      }
      vibrate([150, 80, 150, 80, 220]);
    } else if (kind === 'rest_done') {
      if (!useNativeTone) { beep(932, 0.14, 0.22, 0); beep(1174, 0.22, 0.22, 0.17); }
      vibrate([160, 80, 160]);
    }
  }

  function vibrate(pattern) {
    if (!state.settings.sound) return;
    try {
      const n = getNative();
      if (n && typeof n.vibrate === 'function') {
        n.vibrate(JSON.stringify(Array.isArray(pattern) ? pattern : [pattern]));
        return;
      }
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {}
  }

  function cancelSpeech() {
    try {
      const n = getNative();
      if (n && typeof n.stopSpeech === 'function') n.stopSpeech();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    } catch {}
  }

  function speak(text, opts = {}) {
    const onEnd = typeof opts.onEnd === 'function' ? opts.onEnd : null;
    if (!state.settings.voice || !text) {
      if (onEnd) onEnd();
      return;
    }
    const n = getNative();
    if (n && typeof n.speak === 'function') {
      try {
        n.speak(String(text), Number(opts.rate || 0.98));
        if (onEnd) {
          const estMs = Math.max(900, Math.round((text.length * 72) / (opts.rate || 0.98) + 450));
          setTimeout(onEnd, estMs);
        }
        return;
      } catch {}
    }
    try {
      if (!('speechSynthesis' in window)) {
        if (onEnd) onEnd();
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = opts.rate || 0.98;
      u.pitch = 1.0;
      u.volume = 1.0;
      if (onEnd) {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(fallbackTimer);
          onEnd();
        };
        const fallbackMs = Math.max(1200, Math.round(text.length * 90 + 600));
        const fallbackTimer = setTimeout(finish, fallbackMs);
        u.onend = finish;
        u.onerror = finish;
      }
      window.speechSynthesis.speak(u);
    } catch {
      if (onEnd) onEnd();
    }
  }

  let wakeLockSentinel = null;
  async function updateWakeLock() {
    const n = getNative();
    if (n && typeof n.setKeepScreenOn === 'function') {
      try { n.setKeepScreenOn(!!state.settings.wakeLock); } catch {}
    }
    if (!('wakeLock' in navigator)) return;
    if (state.settings.wakeLock) {
      if (wakeLockSentinel) return;
      try {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
      } catch {}
    } else if (wakeLockSentinel) {
      try { await wakeLockSentinel.release(); } catch {}
      wakeLockSentinel = null;
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.settings.wakeLock) updateWakeLock();
  });

  /* ---------------- Utility Helpers ---------------- */
  function fmtTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function todayKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // Timestamps are stored in UTC; convert to the local calendar day before comparing
  function localDateKey(iso) {
    return todayKey(new Date(iso));
  }

  // Returns true only for data shaped like a SpineFit backup, so a wrong file can't replace saved logs
  function isValidBackup(b) {
    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(b) || !isObj(b.settings) || !Array.isArray(b.history)) return false;
    if (!b.history.every(h => isObj(h) && typeof h.type === 'string' &&
      typeof h.dateISO === 'string' && Number.isFinite(Date.parse(h.dateISO)))) return false;
    const maps = ['expandedCues', 'expandedNotes', 'lastWeights', 'lastReps', 'progressionReady',
      'exerciseNotes', 'exerciseHistory', 'customGymExercises', 'activeGymSession', 'activeGymSessionNotes'];
    if (!maps.every(k => b[k] === undefined || isObj(b[k]))) return false;
    if (!Object.values(b.exerciseHistory || {}).every(Array.isArray)) return false;
    // 'C' still appears in backups from before v1.25.0; loadState converts it
    if (b.gymDay !== undefined && !['A', 'B', 'C'].includes(b.gymDay)) return false;
    if (b.mobilityMode !== undefined && !DATA.mobilityRoutines[b.mobilityMode]) return false;
    return b.activeTab === undefined || ['today', 'mobility', 'gym', 'cardio', 'guide'].includes(b.activeTab);
  }

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function calcZone2() {
    const age = Number(state.settings.age) || DATA.profile.defaultAge;
    const rhr = Number(state.settings.restingHR) || 0;
    const maxHR = Math.round(208 - 0.7 * age); // Tanaka formula
    if (rhr >= 35 && rhr <= 110) {
      const hrr = maxHR - rhr;
      return {
        low: Math.round(rhr + hrr * 0.60),
        high: Math.round(rhr + hrr * 0.70),
        maxHR,
        method: 'Karvonen 60–70% HRR'
      };
    }
    return {
      low: Math.round(maxHR * 0.60),
      high: Math.round(maxHR * 0.72),
      maxHR,
      method: '60–72% est. max HR'
    };
  }

  /* ---------------- Topbar Controls & Navigation ---------------- */
  function syncTopbarIcons() {
    const vt = document.getElementById('voiceToggle');
    const st = document.getElementById('soundToggle');
    const wt = document.getElementById('wakeToggle');
    vt.classList.toggle('on', state.settings.voice);
    vt.classList.toggle('off', !state.settings.voice);
    document.getElementById('voiceIcon').textContent = state.settings.voice ? '🗣️' : '🤐';

    st.classList.toggle('on', state.settings.sound);
    st.classList.toggle('off', !state.settings.sound);
    document.getElementById('soundIcon').textContent = state.settings.sound ? '🔔' : '🔕';

    wt.classList.toggle('on', state.settings.wakeLock);
    wt.classList.toggle('off', !state.settings.wakeLock);
    document.getElementById('wakeIcon').textContent = state.settings.wakeLock ? '☀️' : '🌙';
  }

  document.getElementById('voiceToggle').addEventListener('click', () => {
    state.settings.voice = !state.settings.voice;
    saveState();
    syncTopbarIcons();
    syncNativeCardioRunner();
    toast(state.settings.voice ? 'Voice cues ON' : 'Voice cues OFF');
    if (state.settings.voice) speak('Voice cues enabled');
  });
  document.getElementById('soundToggle').addEventListener('click', () => {
    state.settings.sound = !state.settings.sound;
    saveState();
    syncTopbarIcons();
    syncNativeCardioRunner();
    if (state.settings.sound) playCue('tick');
    toast(state.settings.sound ? 'Beeps & vibrate ON' : 'Beeps & vibrate OFF');
  });
  document.getElementById('wakeToggle').addEventListener('click', () => {
    state.settings.wakeLock = !state.settings.wakeLock;
    saveState();
    syncTopbarIcons();
    updateWakeLock();
    toast(state.settings.wakeLock ? 'Screen stays awake' : 'Screen sleep allowed');
  });

  function switchTab(tab) {
    state.activeTab = tab;
    saveState();
    document.querySelectorAll('.tab-view').forEach(v => v.classList.remove('active'));
    document.getElementById(`view-${tab}`).classList.add('active');
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    renderTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  function renderTab(tab) {
    if (tab === 'today') renderToday();
    else if (tab === 'mobility') renderMobility();
    else if (tab === 'gym') renderGym();
    else if (tab === 'cardio') renderCardio();
    else if (tab === 'guide') renderGuide();
  }

  /* ---------------- 1. TODAY VIEW ---------------- */
  const LONG_RUN_IDS = new Set(['w10', 'w11', 'w12', 'w13', 'w14', 'w15', 'w16']);
  function isLongRunPlanId(id) {
    return LONG_RUN_IDS.has(id);
  }

  function getWeekStats() {
    const now = new Date();
    const dayOfWeek = (now.getDay() + 6) % 7; // Mon = 0
    const monday = new Date(now);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(now.getDate() - dayOfWeek);

    const thisWeek = state.history.filter(h => new Date(h.dateISO) >= monday);
    const gymCount = thisWeek.filter(h => h.type === 'gym').length;
    const cardioCount = thisWeek.filter(h => h.type === 'cardio').length;
    const mobDays = new Set(thisWeek.filter(h => h.type === 'mobility').map(h => localDateKey(h.dateISO))).size;
    const longRunDoneThisWeek = thisWeek.some(h =>
      h.type === 'cardio' && (
        isLongRunPlanId(h.ref) ||
        (h.runData && h.runData.actualSec >= 33 * 60)
      )
    );

    const doneDates = new Set(state.history.map(h => localDateKey(h.dateISO)));
    return { gymCount, cardioCount, mobDays, longRunDoneThisWeek, doneDates };
  }

  function renderToday() {
    const el = document.getElementById('view-today');
    const dow = new Date().getDay();
    const todaySched = DATA.weeklySchedule.find(s => s.day === dow) || DATA.weeklySchedule[0];
    const stats = getWeekStats();
    const todayStr = todayKey();
    const todayMobDone = state.history.some(h => h.type === 'mobility' && localDateKey(h.dateISO) === todayStr);
    const z2 = calcZone2();
    const weekPlan = DATA.cardioPlans.find(p => p.id === state.cardioWeekId) || DATA.cardioPlans[0];
    const inLongRunPhase = isLongRunPlanId(weekPlan.id);

    let heroLabel = todaySched.label;
    let heroMins = todaySched.mins;
    let heroNote = todaySched.note;
    let heroBadge = '';
    // Gym: show today's logged session if there is one, otherwise whichever day is next
    const upNext = nextGymDay(state.history);
    const gymLogOn = (key) => state.history.find(h => h.type === 'gym' && localDateKey(h.dateISO) === key);
    const gymToday = gymLogOn(todayStr);
    if (todaySched.type === 'gym') {
      heroLabel = gymToday ? gymToday.title : `Gym — Full Body ${upNext}`;
      if (gymToday) heroNote = `Done today ✓ · Next time: Day ${upNext}`;
    }
    let chipGym = upNext;
    let heroCardioTargetId = weekPlan.id;

    if (inLongRunPhase) {
      if (dow === 2 || dow === 4) {
        heroLabel = 'Midweek Easy Run (30m)';
        heroMins = '40 min total (30m jog)';
        heroNote = `Easy Zone 2 · Save ${weekPlan.label} Long Run for Sat`;
        heroCardioTargetId = 'continuous';
      } else if (dow === 6) {
        if (!stats.longRunDoneThisWeek) {
          heroLabel = `Long Run — ${weekPlan.label}`;
          heroMins = weekPlan.summary;
          heroNote = 'Weekly Long Zone 2 Run · Rest tomorrow (Sun)';
          heroBadge = `<span class="badge yellow">🏆 LONG RUN</span>`;
          heroCardioTargetId = weekPlan.id;
        } else {
          heroLabel = 'Optional Easy 30m / Walk';
          heroMins = '30–40 min';
          heroNote = 'Long Run already done this week ✓';
          heroCardioTargetId = 'continuous';
        }
      }
    } else if (dow === 6) {
      heroLabel = `Zone 2 — ${weekPlan.label}`;
      heroMins = weekPlan.summary;
      heroNote = 'Optional extra run only if feeling fresh';
      heroCardioTargetId = weekPlan.id;
    } else if (dow === 2 || dow === 4) {
      heroLabel = `Zone 2 — ${weekPlan.label}`;
      heroMins = weekPlan.summary;
      heroNote = 'Keep conversational Zone 2 pace';
      heroCardioTargetId = weekPlan.id;
    }

    const dayChips = DATA.weeklySchedule.map(s => {
      const target = new Date();
      const currIdx = (target.getDay() + 6) % 7;
      const itemIdx = (s.day + 6) % 7;
      target.setDate(target.getDate() + (itemIdx - currIdx));
      const dKey = todayKey(target);
      const isToday = s.day === dow;
      const isDone = stats.doneDates.has(dKey);
      let icon = s.type === 'gym' ? '🏋️' : s.type === 'cardio' ? '🏃' : '🧘';
      let chipRef = s.ref;
      if (s.type === 'gym') {
        const logged = gymLogOn(dKey);
        chipRef = logged && DATA.gymDays[logged.ref] ? logged.ref : chipGym;
        if (!logged && dKey >= todayStr) chipGym = chipGym === 'A' ? 'B' : 'A'; // upcoming days alternate
      }
      if (s.type === 'cardio') {
        if (inLongRunPhase) {
          if (s.day === 6) {
            icon = stats.longRunDoneThisWeek ? '✓' : '🏆';
            chipRef = weekPlan.id;
          } else {
            chipRef = 'continuous';
          }
        } else {
          chipRef = weekPlan.id;
        }
      }
      return `<button class="day-chip ${isToday ? 'is-today' : ''} ${isDone ? 'done' : ''}" data-day-type="${s.type}" data-day-ref="${chipRef}">
        <div class="d-short">${s.short}</div>
        <div class="d-icon">${icon}</div>
        <div class="d-dot"></div>
      </button>`;
    }).join('');

    const primaryActionLabel = todaySched.type === 'gym'
      ? (gymToday ? `Open Gym ${upNext}` : `Start Gym ${upNext}`)
      : todaySched.type === 'cardio'
        ? (inLongRunPhase && dow === 6 && !stats.longRunDoneThisWeek ? `Start Long Run` : `Open Zone 2 Timer`)
        : `Start Daily Mobility`;

    const lastLog = state.history[0];
    const pendingMorning = state.history.find(h => {
      if (h.type !== 'gym' && h.type !== 'cardio') return false;
      if (h.nextDayCheckIn || h.nextDayDismissed) return false;
      if (localDateKey(h.dateISO) === todayStr) return false;
      const ageHrs = (Date.now() - new Date(h.dateISO).getTime()) / 3600000;
      return ageHrs >= 6 && ageHrs <= 40;
    });

    const morningHtml = pendingMorning ? `
      <div class="morning-card" id="morningCheckCard">
        <div class="morning-head">
          <div>
            <div class="hero-eyebrow" style="color:var(--yellow);margin-bottom:2px;">24-Hour Spine Check-In</div>
            <div style="font-size:13.5px;font-weight:700;">How did your back &amp; legs wake up after ${esc(pendingMorning.title)}?</div>
          </div>
          <button class="ex-hist-del" id="morningDismiss" aria-label="Dismiss check-in">✕</button>
        </div>
        <div class="morning-btns">
          <button class="green" data-mlevel="green">🟢 Calm</button>
          <button class="yellow" data-mlevel="yellow">🟡 Stiff</button>
          <button class="red" data-mlevel="red">🔴 Tingly</button>
        </div>
      </div>
    ` : '';

    el.innerHTML = `
      ${morningHtml}
      <div class="card hero-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
          <div class="hero-eyebrow" style="margin:0;">${new Date().toLocaleDateString('en-SG', { weekday: 'long', day: 'numeric', month: 'short' })} · Today's Plan</div>
          ${heroBadge}
        </div>
        <h2 class="hero-title">${esc(heroLabel)}</h2>
        <p class="hero-sub">${esc(heroMins)} · ${esc(heroNote)}</p>
        <div class="btn-row">
          <button class="btn primary" id="todayPrimaryBtn">${primaryActionLabel}</button>
          <button class="btn secondary" id="todayDeskBtn">2-Min Desk Reset</button>
        </div>
      </div>

      <div class="stats-row">
        <div class="stat-pill">
          <div class="stat-val">${stats.gymCount}<span class="muted">/3</span></div>
          <div class="stat-lbl">Gym this wk</div>
        </div>
        <div class="stat-pill">
          <div class="stat-val">${stats.cardioCount}<span class="muted">/3</span></div>
          <div class="stat-lbl">Zone 2 wk</div>
        </div>
        <div class="stat-pill">
          <div class="stat-val">${stats.mobDays}<span class="muted">/7</span></div>
          <div class="stat-lbl">Mobility days</div>
        </div>
      </div>

      <div class="section-head">
        <h3 class="section-title">This Week</h3>
        <span class="section-meta">Tap any day</span>
      </div>
      <div class="card" style="padding:10px;">
        <div class="week-strip">${dayChips}</div>
      </div>

      <div class="section-head">
        <h3 class="section-title">Quick Launch</h3>
      </div>
      <button class="action-row" data-launch="mobility:daily">
        <div>
          <div class="ar-title">Daily Mobility &amp; Relief</div>
          <div class="ar-sub">${DATA.mobilityRoutines.daily.exercises.length} voice-paced moves · ~${routineMinutes('daily')} min · neck, thoracic, hips</div>
        </div>
        <span class="badge ${todayMobDone ? 'green' : 'teal'}">${todayMobDone ? 'Done ✓' : 'Start'}</span>
      </button>
      <button class="action-row" data-launch="mobility:warmup">
        <div>
          <div class="ar-title">Home Warm-Up + Jog to Gym</div>
          <div class="ar-sub">4 moves at home · then easy 5-min jog to the gym</div>
        </div>
        <span class="badge sky">${routineMinutes('warmup')} min</span>
      </button>
      <button class="action-row" data-launch="gym:${state.gymDay}">
        <div>
          <div class="ar-title">Strength — Full Body ${state.gymDay}</div>
          <div class="ar-sub">${esc(DATA.gymDays[state.gymDay].subtitle)}</div>
        </div>
        <span class="badge teal">RPE 6–7</span>
      </button>
      ${inLongRunPhase ? `
        <button class="action-row" data-launch="cardio:${weekPlan.id}">
          <div>
            <div class="ar-title">🏆 Weekly Long Run — ${esc(weekPlan.label)}</div>
            <div class="ar-sub">${esc(weekPlan.title)} · ${stats.longRunDoneThisWeek ? 'Done this wk ✓' : (dow === 0 ? 'Missed Sat? Shift to today' : 'Best on Sat (shift anytime)')}</div>
          </div>
          <span class="badge ${stats.longRunDoneThisWeek ? 'green' : 'yellow'}">${stats.longRunDoneThisWeek ? 'Done ✓' : 'Long Run'}</span>
        </button>
        <button class="action-row" data-launch="cardio:continuous">
          <div>
            <div class="ar-title">Zone 2 Midweek Easy (30 min)</div>
            <div class="ar-sub">Week 9 · HR ${z2.low}–${z2.high} bpm · 1–2× midweek</div>
          </div>
          <span class="badge sky">Easy</span>
        </button>
      ` : `
        <button class="action-row" data-launch="cardio:${weekPlan.id}">
          <div>
            <div class="ar-title">Zone 2 — ${esc(weekPlan.label)}</div>
            <div class="ar-sub">${esc(weekPlan.title)} · HR ${z2.low}–${z2.high} bpm</div>
          </div>
          <span class="badge sky">Timer</span>
        </button>
      `}

      ${lastLog ? `
        <div class="section-head">
          <h3 class="section-title">Last Check-In</h3>
          <div style="display:flex;align-items:center;gap:10px;">
            <button class="cue-toggle" id="todayCopyWeekBtn" style="color:var(--sky);">📋 Weekly Report</button>
            <button class="cue-toggle" id="goHistoryBtn">View all</button>
          </div>
        </div>
        <div class="card" style="padding:12px 14px;">
          <div class="hist-item" style="background:none;border:0;padding:0;margin:0;">
            <div>
              <div class="hist-title">${esc(lastLog.title)}</div>
              <div class="hist-meta">${new Date(lastLog.dateISO).toLocaleString('en-SG', { dateStyle: 'medium', timeStyle: 'short' })}</div>
              ${lastLog.note ? `<div class="hist-note">${esc(lastLog.note)}</div>` : ''}
            </div>
            <span class="badge ${lastLog.traffic}">${lastLog.traffic.toUpperCase()}</span>
          </div>
        </div>
      ` : ''}
    `;

    if (pendingMorning) {
      el.querySelectorAll('[data-mlevel]').forEach(btn => {
        btn.addEventListener('click', () => {
          const lvl = btn.dataset.mlevel;
          pendingMorning.nextDayCheckIn = { traffic: lvl, dateISO: new Date().toISOString() };
          saveState();
          toast(lvl === 'green' ? '24h check-in: Green ✓' : lvl === 'yellow' ? '24h check-in: Yellow — consider repeating/easing off' : '24h check-in: Red — take it easy today');
          renderToday();
        });
      });
      const dm = el.querySelector('#morningDismiss');
      if (dm) dm.addEventListener('click', () => {
        pendingMorning.nextDayDismissed = true;
        saveState();
        renderToday();
      });
    }
    const twb = el.querySelector('#todayCopyWeekBtn');
    if (twb) twb.addEventListener('click', async () => {
      const ok = await copyToClipboard(formatWeeklyReport());
      toast(ok ? 'Weekly report copied — paste into chat!' : 'Could not copy report');
    });

    el.querySelector('#todayPrimaryBtn').addEventListener('click', () => {
      if (todaySched.type === 'gym') {
        state.gymDay = upNext;
        switchTab('gym');
      } else if (todaySched.type === 'cardio') {
        state.cardioPlanId = heroCardioTargetId;
        saveState();
        switchTab('cardio');
      } else {
        state.mobilityMode = 'daily';
        switchTab('mobility');
      }
    });
    el.querySelector('#todayDeskBtn').addEventListener('click', () => {
      state.mobilityMode = 'desk';
      switchTab('mobility');
    });
    el.querySelectorAll('.day-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.dayType;
        const r = btn.dataset.dayRef;
        if (t === 'gym') { state.gymDay = r; switchTab('gym'); }
        else if (t === 'cardio') { if (r && r !== 'current') state.cardioPlanId = r; switchTab('cardio'); }
        else { state.mobilityMode = 'daily'; switchTab('mobility'); }
      });
    });
    el.querySelectorAll('.action-row').forEach(btn => {
      btn.addEventListener('click', () => {
        const [tab, ref] = btn.dataset.launch.split(':');
        if (tab === 'mobility') state.mobilityMode = ref;
        if (tab === 'gym') state.gymDay = ref;
        if (tab === 'cardio') state.cardioPlanId = ref;
        switchTab(tab);
      });
    });
    const gh = el.querySelector('#goHistoryBtn');
    if (gh) gh.addEventListener('click', () => switchTab('guide'));
  }

  /* ---------------- 2. MOBILITY RUNNER ---------------- */
  const mob = {
    mode: null,
    steps: [],      // flattened [{ exIdx, setIdx, side, kind: 'prep'|'work'|'rest', duration, label, ex, introText }]
    idx: 0,
    remaining: 0,
    running: false,
    endAt: 0,
    lastSecSpoken: -1,
    lastPaceKey: '',
    paceLabel: '',
    paceTone: 'idle',
    speechBusy: false,
    speechGen: 0,
    fullCountdownActive: false,
    rafId: null
  };

  function isMobFullCountdownEligible(step) {
    if (!step || !state.settings.voice) return false;
    if (step.kind === 'rest') return step.duration > 5;
    if (step.kind === 'work') {
      const isHold = !step.ex.pacing || step.ex.pacing.type !== 'reps';
      return isHold && !step.ex.manual && step.duration > 5;
    }
    return false;
  }

  // Manual steps (the jog to the gym) are announced once and wait for the user to tap Finish
  function isManualMobStep(step) {
    return !!step && step.kind === 'work' && !!step.ex.manual;
  }

  function finishManualMob() {
    cancelSpeech();
    const mode = mob.mode;
    const routine = DATA.mobilityRoutines[mode];
    openFinishModal({
      type: 'mobility',
      ref: mode,
      title: routine.title,
      summary: `${routine.exercises.length} moves completed`,
      onSaved: () => {
        if (mob.mode !== mode) return;
        mob.mode = null; // reload from the first move next time
        ensureMobLoaded(mode);
        updateMobDOM();
      }
    });
  }

  function speakMobBlocking(text) {
    const gen = ++mob.speechGen;
    mob.speechBusy = true;
    speak(text, {
      onEnd: () => {
        if (gen !== mob.speechGen) return;
        setTimeout(() => {
          if (gen !== mob.speechGen) return;
          mob.speechBusy = false;
          const step = mob.steps[mob.idx];
          if (!mob.running || !step) return;
          const left = (mob.endAt - Date.now()) / 1000;
          if (isMobFullCountdownEligible(step) && left > 5) {
            mob.fullCountdownActive = true;
          }
        }, 500);
      }
    });
  }

  function routineMinutes(mode) {
    const steps = buildMobSteps(mode);
    const total = steps.reduce((a, s) => a + s.duration, 0);
    return Math.max(1, Math.round(total / 60));
  }

  function buildMobSteps(mode) {
    const routine = DATA.mobilityRoutines[mode];
    const steps = [];
    routine.exercises.forEach((ex, exIdx) => {
      for (let s = 1; s <= ex.sets; s++) {
        if (exIdx === 0 && s === 1) {
          const intro = ex.sides === 'both' ? `${ex.voiceStart || ex.name} Left side.` : (ex.voiceStart || ex.name);
          steps.push({ exIdx, setIdx: s, side: ex.sides === 'both' ? 'Get ready · Left side' : 'Get ready', kind: 'prep', duration: 4, label: 'Get Ready', ex, introText: intro });
        }
        if (ex.sides === 'both') {
          steps.push({ exIdx, setIdx: s, side: 'Left side', kind: 'work', duration: ex.duration, label: `${ex.name} · Left`, ex });
          steps.push({ exIdx, setIdx: s, side: 'Switch sides', kind: 'prep', duration: 5, label: 'Switch to Right side', ex, introText: 'Switch to right side.' });
          steps.push({ exIdx, setIdx: s, side: 'Right side', kind: 'work', duration: ex.duration, label: `${ex.name} · Right`, ex });
        } else {
          steps.push({ exIdx, setIdx: s, side: ex.sets > 1 ? `Set ${s}/${ex.sets}` : 'Single set', kind: 'work', duration: ex.duration, label: ex.name, ex });
        }
        const isLast = (exIdx === routine.exercises.length - 1 && s === ex.sets);
        const nextIsManual = s === ex.sets && !isLast && routine.exercises[exIdx + 1].manual;
        if (nextIsManual) continue; // go straight to the announcement, no rest countdown
        if (!isLast && ex.rest > 0) {
          const nextEx = s < ex.sets ? ex : routine.exercises[exIdx + 1];
          const nextName = s < ex.sets ? `Next: ${ex.name} (Set ${s + 1})` : `Next: ${nextEx.name}`;
          const restIntro = s < ex.sets
            ? `Rest. Set ${s + 1} next${nextEx.sides === 'both' ? ', left side' : ''}.`
            : `Rest. Next: ${nextEx.voiceStart || nextEx.name}`;
          steps.push({ exIdx, setIdx: s, side: nextName, kind: 'rest', duration: ex.rest, label: 'Rest / Reset', ex, introText: restIntro });
        } else if (!isLast && s < ex.sets && ex.sides === 'both') {
          steps.push({ exIdx, setIdx: s, side: `Switch to Left side (Set ${s + 1})`, kind: 'prep', duration: 5, label: 'Switch to Left side', ex, introText: 'Switch to left side.' });
        }
      }
    });
    return steps;
  }

  function ensureMobLoaded(mode) {
    if (mob.mode === mode && mob.steps.length) return;
    stopMobTimer();
    mob.mode = mode;
    mob.steps = buildMobSteps(mode);
    mob.idx = 0;
    mob.remaining = mob.steps[0] ? mob.steps[0].duration : 0;
    mob.lastSecSpoken = -1;
    mob.lastPaceKey = '';
    mob.paceLabel = '';
    mob.paceTone = 'idle';
  }

  function stopMobTimer() {
    mob.running = false;
    mob.speechBusy = false;
    mob.speechGen++;
    clearInterval(mob.rafId);
    mob.rafId = null;
    maybeStopNativeWorkoutService();
  }

  function getActivePace(step, elapsed) {
    if (!step || step.kind !== 'work' || !step.ex || !step.ex.pacing) return null;
    const p = step.ex.pacing;
    if (p.type === 'reps') {
      const repIdx = Math.min(p.count - 1, Math.max(0, Math.floor(elapsed / p.cycleSec)));
      const inRep = elapsed - repIdx * p.cycleSec;
      let cueIdx = 0;
      for (let i = 0; i < p.cues.length; i++) {
        if (inRep >= p.cues[i].at) cueIdx = i;
      }
      const cue = p.cues[cueIdx];
      const unit = p.unit || 'Rep';
      const spoken = cueIdx === 0
        ? `${repIdx + 1}, ${cue.text}`
        : cue.text;
      return {
        key: `${mob.idx}-r${repIdx}-c${cueIdx}`,
        spoken,
        label: `${cue.label} · ${unit} ${repIdx + 1}/${p.count}`,
        tone: cueIdx === 0 ? 'work' : 'relax',
        isPrimary: cueIdx === 0
      };
    }
    if (p.type === 'hold') {
      const half = step.duration / 2;
      if (elapsed >= half && p.midText) {
        return {
          key: `${mob.idx}-mid`,
          spoken: p.midText,
          label: `HALFWAY · ${step.side.toUpperCase()}`,
          tone: 'relax',
          isPrimary: false,
          soft: true
        };
      }
      return {
        key: `${mob.idx}-hold-start`,
        spoken: '',
        label: `HOLD · ${step.side.toUpperCase()}`,
        tone: 'work',
        isPrimary: false,
        silent: true
      };
    }
    return null;
  }

  function fireMobPaceCue(step, elapsed) {
    const pace = getActivePace(step, elapsed);
    if (!pace) {
      mob.paceLabel = step.kind === 'prep' ? step.side.toUpperCase() : step.kind === 'rest' ? 'BREATHE & RESET' : '';
      mob.paceTone = step.kind === 'prep' ? 'prep' : 'idle';
      return;
    }
    mob.paceLabel = pace.label;
    mob.paceTone = pace.tone;
    if (pace.key !== mob.lastPaceKey) {
      mob.lastPaceKey = pace.key;
      if (pace.silent || !pace.spoken) return;
      if (pace.isPrimary) {
        beep(740, 0.06, 0.09);
        speak(pace.spoken);
      } else if (pace.soft) {
        beep(587, 0.08, 0.08);
        speakMobBlocking(pace.spoken);
      } else {
        speak(pace.spoken);
      }
    }
  }

  function startMobStep(announce = true) {
    const step = mob.steps[mob.idx];
    if (!step) return;
    mob.remaining = step.duration;
    mob.endAt = Date.now() + step.duration * 1000;
    mob.lastSecSpoken = -1;
    mob.lastPaceKey = '';
    mob.fullCountdownActive = false;
    mob.speechBusy = false;
    mob.speechGen++;
    if (isManualMobStep(step)) {
      stopMobTimer();
      mob.paceLabel = 'LAST STEP · TAP FINISH WHEN READY';
      mob.paceTone = 'relax';
      if (announce) {
        playCue('done');
        speak(step.ex.voiceStart);
      }
      return;
    }
    if (step.kind === 'work') {
      if (announce) {
        playCue('switch');
        const hasRepPacing = step.ex.pacing && step.ex.pacing.type === 'reps';
        if (hasRepPacing) {
          fireMobPaceCue(step, 0);
        } else {
          speakMobBlocking(step.side === 'Right side' ? 'Right side. Hold.' : 'Begin hold.');
          fireMobPaceCue(step, 0);
        }
      } else {
        fireMobPaceCue(step, 0);
      }
    } else if (step.kind === 'prep') {
      mob.paceLabel = step.side.toUpperCase();
      mob.paceTone = 'prep';
      if (announce) {
        playCue('tick');
        speak(step.introText || step.label);
      }
    } else if (step.kind === 'rest') {
      mob.paceLabel = 'BREATHE & RESET';
      mob.paceTone = 'idle';
      if (announce) {
        playCue('tick');
        speakMobBlocking(step.introText || step.side);
      }
    }
  }

  function toggleMobRun() {
    if (isManualMobStep(mob.steps[mob.idx])) {
      finishManualMob();
      return;
    }
    ensureAudio();
    updateWakeLock();
    if (!mob.running) {
      if (mob.idx >= mob.steps.length) {
        mob.idx = 0;
        mob.remaining = mob.steps[0].duration;
        mob.lastPaceKey = '';
      }
      mob.running = true;
      const step = mob.steps[mob.idx];
      const fresh = Math.abs(mob.remaining - step.duration) < 0.05;
      mob.endAt = Date.now() + mob.remaining * 1000;
      if (fresh) {
        startMobStep(true);
      } else {
        const elapsed = step.duration - mob.remaining;
        if (isMobFullCountdownEligible(step) && mob.remaining > 5) {
          mob.fullCountdownActive = true;
        }
        if (step.kind === 'work') {
          fireMobPaceCue(step, elapsed);
        }
      }
      mob.rafId = setInterval(tickMob, 120);
      syncNativeWorkoutService('mobility', true);
    } else {
      mob.remaining = Math.max(0, (mob.endAt - Date.now()) / 1000);
      stopMobTimer();
      cancelSpeech();
    }
    updateMobDOM();
  }

  function tickMob() {
    if (!mob.running) return;
    const step = mob.steps[mob.idx];
    const left = (mob.endAt - Date.now()) / 1000;
    const ceilLeft = Math.ceil(left);
    if (left <= 0) {
      if (mob.idx + 1 < mob.steps.length) {
        mob.idx++;
        startMobStep(true);
      } else {
        stopMobTimer();
        mob.remaining = 0;
        mob.paceLabel = 'COMPLETE ✓';
        mob.paceTone = 'relax';
        playCue('done');
        const routine = DATA.mobilityRoutines[mob.mode];
        speak(`${routine.title} complete. Nice job.`);
        openFinishModal({
          type: 'mobility',
          ref: mob.mode,
          title: routine.title,
          summary: `${routine.exercises.length} moves completed`
        });
      }
      updateMobDOM();
      return;
    }
    mob.remaining = left;
    const elapsed = Math.max(0, step.duration - left);
    const isHold = !step.ex.pacing || step.ex.pacing.type !== 'reps';
    const inHoldCountdown = step.kind === 'work' && isHold && step.duration >= 15 && ceilLeft <= 5 && ceilLeft >= 1;
    const inRestFinal = step.kind === 'rest' && step.duration >= 8 && ceilLeft <= 3 && ceilLeft >= 1;
    if (step.kind === 'work' && !inHoldCountdown) {
      fireMobPaceCue(step, elapsed);
    }
    const inFullCountdown = mob.fullCountdownActive && !mob.speechBusy && isMobFullCountdownEligible(step) && ceilLeft >= 1;
    if (inHoldCountdown) {
      mob.paceLabel = `FINISHING · ${ceilLeft}`;
      mob.paceTone = 'prep';
      if (ceilLeft !== mob.lastSecSpoken) {
        mob.lastSecSpoken = ceilLeft;
        if (ceilLeft <= 3) playCue('tick');
        speak(String(ceilLeft), { rate: 1.15 });
      }
    } else if (inFullCountdown) {
      if (step.kind === 'rest') {
        mob.paceLabel = `REST · ${ceilLeft}`;
        mob.paceTone = 'idle';
      }
      if (ceilLeft !== mob.lastSecSpoken) {
        mob.lastSecSpoken = ceilLeft;
        if (ceilLeft <= 3) playCue('tick');
        speak(String(ceilLeft), { rate: 1.18 });
      }
    } else if (inRestFinal) {
      if (ceilLeft !== mob.lastSecSpoken) {
        mob.lastSecSpoken = ceilLeft;
        playCue('tick');
        speak(String(ceilLeft), { rate: 1.15 });
      }
    }
    syncNativeWorkoutService('mobility', false);
    updateMobDOM();
  }

  function renderMobility() {
    ensureMobLoaded(state.mobilityMode);
    const el = document.getElementById('view-mobility');
    const routine = DATA.mobilityRoutines[state.mobilityMode];

    el.innerHTML = `
      <div class="seg-bar">
        <button class="seg-btn ${state.mobilityMode === 'daily' ? 'active' : ''}" data-mm="daily">Daily (${routineMinutes('daily')}m)</button>
        <button class="seg-btn ${state.mobilityMode === 'desk' ? 'active' : ''}" data-mm="desk">Desk Reset (${routineMinutes('desk')}m)</button>
        <button class="seg-btn ${state.mobilityMode === 'warmup' ? 'active' : ''}" data-mm="warmup">Warm-Up (${routineMinutes('warmup')}m)</button>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div>
            <div class="hero-eyebrow" id="mobRegion" style="margin-bottom:2px;"></div>
            <h2 style="margin:0;font-size:19px;font-weight:800;" id="mobTitle"></h2>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0;">
            <span class="badge teal" id="mobStepCounter"></span>
            <span class="small muted" id="mobTotalLeft" style="font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap;"></span>
          </div>
        </div>

        <div class="ring-wrap scrubbable" id="mobRingWrap" title="Tap or drag on the ring to jump to a time">
          <svg viewBox="0 0 220 220" class="timer-ring">
            <circle cx="110" cy="110" r="96" class="ring-bg"/>
            <circle cx="110" cy="110" r="96" class="ring-fg" id="mobRingFg"/>
          </svg>
          <div class="ring-center">
            <div class="ring-phase" id="mobPhase">READY</div>
            <div class="ring-time" id="mobTime">00:00</div>
            <div class="ring-sub" id="mobSide"></div>
          </div>
        </div>

        <div class="pace-banner idle" id="mobPaceBanner">Tap Start for voice-paced cues</div>

        <div class="runner-controls">
          <button class="btn secondary" id="mobPrev">← Prev</button>
          <button class="btn primary" id="mobPlay">Start</button>
          <button class="btn secondary" id="mobNext">Next →</button>
        </div>
        <div class="btn-row" style="margin-top:8px;justify-content:space-between;">
          <button class="btn ghost sm" id="mobPlus10">+10s</button>
          <button class="btn ghost sm" id="mobReset">Reset Routine</button>
          <button class="btn ghost sm" id="mobFinish">Log Done</button>
        </div>

        <div class="cue-box" id="mobCues"></div>
      </div>

      <div class="section-head">
        <h3 class="section-title">Routine Sequence</h3>
        <span class="section-meta" id="mobSeqMeta" style="font-variant-numeric:tabular-nums;">${routine.exercises.length} exercises</span>
      </div>
      <div id="mobQueue"></div>
    `;

    el.querySelectorAll('[data-mm]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.mobilityMode = btn.dataset.mm;
        saveState();
        renderMobility();
      });
    });

    el.querySelector('#mobPlay').addEventListener('click', toggleMobRun);

    // Tap or drag on the Mobility ring track to jump to that remaining time
    const ringWrap = el.querySelector('#mobRingWrap');
    if (ringWrap) {
      let dragging = false;
      const seekFromEvent = (e, finalize) => {
        const step = mob.steps[mob.idx];
        if (!step || step.duration <= 1) return;
        const rect = ringWrap.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        // Clockwise angle from 12 o'clock: 3 o'clock = 25% remaining, 6 = 50%, 9 = 75%
        let angle = Math.atan2(dy, dx) + Math.PI / 2;
        if (angle < 0) angle += Math.PI * 2;
        const ratio = angle / (Math.PI * 2);
        const newRem = Math.max(1, Math.min(step.duration, Math.round(ratio * step.duration)));
        mob.remaining = newRem;
        if (mob.running) {
          mob.endAt = Date.now() + newRem * 1000;
        }
        if (finalize) {
          cancelSpeech();
          mob.speechGen++;
          mob.speechBusy = false;
          mob.lastPaceKey = '';
          mob.lastSecSpoken = -1;
          mob.fullCountdownActive = isMobFullCountdownEligible(step) && newRem > 5;
          vibrate([18]);
        }
        updateMobDOM();
      };

      const isOnRingTrack = (e) => {
        const rect = ringWrap.getBoundingClientRect();
        const half = rect.width / 2;
        const dist = Math.hypot(e.clientX - (rect.left + half), e.clientY - (rect.top + half));
        return dist >= half * 0.58 && dist <= half * 1.06;
      };

      ringWrap.addEventListener('pointerdown', (e) => {
        if (!isOnRingTrack(e)) return;
        dragging = true;
        try { ringWrap.setPointerCapture(e.pointerId); } catch {}
        const fg = document.getElementById('mobRingFg');
        if (fg) fg.classList.add('dragging');
        e.preventDefault();
        seekFromEvent(e, false);
      });
      ringWrap.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        e.preventDefault();
        seekFromEvent(e, false);
      });
      const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        const fg = document.getElementById('mobRingFg');
        if (fg) fg.classList.remove('dragging');
        seekFromEvent(e, true);
      };
      ringWrap.addEventListener('pointerup', endDrag);
      ringWrap.addEventListener('pointercancel', endDrag);
    }
    el.querySelector('#mobPrev').addEventListener('click', () => {
      if (mob.idx > 0) {
        mob.idx--;
        mob.remaining = mob.steps[mob.idx].duration;
        mob.lastPaceKey = '';
        if (mob.running) startMobStep(true);
        else { mob.paceLabel = ''; mob.paceTone = 'idle'; }
        updateMobDOM();
      }
    });
    el.querySelector('#mobNext').addEventListener('click', () => {
      if (mob.idx + 1 < mob.steps.length) {
        mob.idx++;
        mob.remaining = mob.steps[mob.idx].duration;
        mob.lastPaceKey = '';
        if (mob.running) startMobStep(true);
        else { mob.paceLabel = ''; mob.paceTone = 'idle'; }
        updateMobDOM();
      }
    });
    el.querySelector('#mobPlus10').addEventListener('click', () => {
      if (isManualMobStep(mob.steps[mob.idx])) return;
      mob.remaining += 10;
      if (mob.running) mob.endAt += 10000;
      updateMobDOM();
    });
    el.querySelector('#mobReset').addEventListener('click', () => {
      stopMobTimer();
      mob.idx = 0;
      mob.remaining = mob.steps[0].duration;
      mob.lastPaceKey = '';
      mob.paceLabel = '';
      mob.paceTone = 'idle';
      updateMobDOM();
      toast('Routine reset');
    });
    el.querySelector('#mobFinish').addEventListener('click', () => {
      stopMobTimer();
      openFinishModal({
        type: 'mobility',
        ref: mob.mode,
        title: routine.title,
        summary: `${routine.exercises.length} moves logged`
      });
    });

    updateMobDOM();
  }

  function updateMobDOM() {
    if (state.activeTab !== 'mobility') return;
    const step = mob.steps[mob.idx] || mob.steps[0];
    if (!step) return;
    const routine = DATA.mobilityRoutines[state.mobilityMode];
    const ex = step.ex;

    document.getElementById('mobRegion').textContent = step.kind === 'rest' ? 'Rest & Breathe' : ex.region;
    document.getElementById('mobTitle').textContent = step.kind === 'rest' ? step.side : ex.name;
    document.getElementById('mobStepCounter').textContent = `${step.exIdx + 1} / ${routine.exercises.length}`;
    const totalLeft = mob.remaining + mob.steps.slice(mob.idx + 1).reduce((a, s) => a + s.duration, 0);
    const totalLeftStr = `${fmtTime(totalLeft)} left`;
    const totalEl = document.getElementById('mobTotalLeft');
    if (totalEl) totalEl.textContent = totalLeftStr;
    const seqMeta = document.getElementById('mobSeqMeta');
    if (seqMeta) seqMeta.textContent = `${routine.exercises.length} exercises · ${totalLeftStr}`;
    document.getElementById('mobPhase').textContent = step.kind === 'rest' ? 'REST' : step.kind === 'prep' ? (step.label === 'Get Ready' ? 'GET READY' : 'SWITCH') : (mob.running ? (ex.pacing && ex.pacing.type === 'reps' ? 'VOICE PACED' : 'HOLD') : 'READY');
    document.getElementById('mobTime').textContent = fmtTime(mob.remaining);
    document.getElementById('mobSide').textContent = step.kind === 'work' ? `${step.side} · ${ex.repNote}` : step.side;
    document.getElementById('mobPlay').textContent = mob.running ? 'Pause' : 'Start';
    if (isManualMobStep(step)) {
      document.getElementById('mobPhase').textContent = 'LAST STEP';
      document.getElementById('mobTime').textContent = 'Jog';
      document.getElementById('mobSide').textContent = ex.repNote;
      document.getElementById('mobPlay').textContent = 'Finish';
      if (!mob.paceLabel) mob.paceLabel = 'LAST STEP · TAP FINISH WHEN READY';
    }

    const banner = document.getElementById('mobPaceBanner');
    if (banner) {
      if (mob.paceLabel) {
        banner.textContent = mob.paceLabel;
        banner.className = `pace-banner ${mob.paceTone}`;
      } else if (ex.pacing && ex.pacing.type === 'reps') {
        banner.textContent = `${ex.pacing.count} ${ex.pacing.unit || 'reps'} · ${ex.pacing.cycleSec}s cadence`;
        banner.className = 'pace-banner idle';
      } else {
        banner.textContent = 'Tap Start for voice-paced cues';
        banner.className = 'pace-banner idle';
      }
    }

    const ring = document.getElementById('mobRingFg');
    const ratio = Math.max(0, Math.min(1, step.duration > 0 ? mob.remaining / step.duration : 1));
    ring.style.strokeDasharray = RING_CIRCUM.toFixed(2);
    ring.style.strokeDashoffset = (RING_CIRCUM * (1 - ratio)).toFixed(2);
    ring.className.baseVal = `ring-fg ${step.kind === 'rest' ? 'phase-rest' : step.kind === 'prep' ? 'phase-prep' : ''}`;

    const cuesEl = document.getElementById('mobCues');
    cuesEl.innerHTML = `
      <ul class="cue-list">${ex.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
      <div class="avoid-line">⚠️ ${esc(ex.avoid)}</div>
      ${renderMkMetaHtml(ex.movekitId, ex)}
    `;
    const mobInfoBtn = cuesEl.querySelector('[data-open-info]');
    if (mobInfoBtn) {
      mobInfoBtn.addEventListener('click', () => {
        openExerciseInfoModal({ ex, mk: ex.movekitId ? MK_MAP[String(ex.movekitId)] : null, allowAdd: false });
      });
    }

    const qEl = document.getElementById('mobQueue');
    qEl.innerHTML = routine.exercises.map((item, i) => {
      const status = i < step.exIdx ? 'done' : (i === step.exIdx ? 'current' : '');
      const paceTag = item.pacing && item.pacing.type === 'reps' ? ` · ${item.pacing.count} ${item.pacing.unit || 'reps'} paced` : ' · hold';
      const totalSets = item.manual ? 'no timer' : `${item.sets}×${item.duration}s${item.sides === 'both' ? '/side' : ''}${paceTag}`;
      return `<div class="queue-item ${status}" data-jump-ex="${i}">
        <div class="qi-num">${status === 'done' ? '✓' : i + 1}</div>
        <div class="qi-body">
          <div class="qi-name">${esc(item.name)}</div>
          <div class="qi-meta">${esc(item.region)} · ${totalSets}</div>
        </div>
      </div>`;
    }).join('');
    qEl.querySelectorAll('[data-jump-ex]').forEach(row => {
      row.addEventListener('click', () => {
        const targetEx = Number(row.dataset.jumpEx);
        const found = mob.steps.findIndex(s => s.exIdx === targetEx && s.kind === 'work');
        if (found >= 0) {
          mob.idx = found;
          mob.remaining = mob.steps[found].duration;
          mob.lastPaceKey = '';
          if (mob.running) startMobStep(true);
          else { mob.paceLabel = ''; mob.paceTone = 'idle'; }
          updateMobDOM();
        }
      });
    });
  }

  /* ---------------- 3. GYM STRENGTH VIEW & REST DOCK ---------------- */
  const rest = {
    total: 0,
    remaining: 0,
    endAt: 0,
    label: 'Rest Timer',
    lastSpoken: -1,
    intervalId: null
  };

  function startRestTimer(seconds, label = 'Rest') {
    rest.total = seconds;
    rest.remaining = seconds;
    rest.endAt = Date.now() + seconds * 1000;
    rest.label = label;
    rest.lastSpoken = -1;
    clearInterval(rest.intervalId);
    document.getElementById('restDock').classList.remove('hidden');
    updateRestDock();
    updateWakeLock();
    rest.intervalId = setInterval(() => {
      const left = (rest.endAt - Date.now()) / 1000;
      const ceilL = Math.ceil(left);
      if (ceilL <= 3 && ceilL >= 1 && ceilL !== rest.lastSpoken) {
        rest.lastSpoken = ceilL;
        playCue('tick');
        speak(String(ceilL), { rate: 1.15 });
      }
      if (left <= 0) {
        clearInterval(rest.intervalId);
        rest.intervalId = null;
        document.getElementById('restDock').classList.add('hidden');
        playCue('rest_done');
        speak('Rest complete. Next set.');
        toast('Rest complete — next set!');
        return;
      }
      rest.remaining = left;
      updateRestDock();
    }, 200);
  }

  function updateRestDock() {
    document.getElementById('restDockLabel').textContent = rest.label;
    document.getElementById('restDockTime').textContent = fmtTime(rest.remaining);
    const pct = rest.total > 0 ? Math.max(0, Math.min(100, (rest.remaining / rest.total) * 100)) : 0;
    document.getElementById('restDockFill').style.width = `${pct}%`;
  }

  function stopRestTimer() {
    clearInterval(rest.intervalId);
    rest.intervalId = null;
    document.getElementById('restDock').classList.add('hidden');
  }

  document.getElementById('restMinus15').addEventListener('click', () => {
    rest.endAt -= 15000;
    rest.remaining = Math.max(1, (rest.endAt - Date.now()) / 1000);
    updateRestDock();
  });
  document.getElementById('restPlus15').addEventListener('click', () => {
    rest.endAt += 15000;
    rest.total = Math.max(rest.total, rest.remaining + 15);
    rest.remaining = (rest.endAt - Date.now()) / 1000;
    updateRestDock();
  });
  document.getElementById('restSkip').addEventListener('click', stopRestTimer);

  function getGymRows(dayKey, ex) {
    const bucket = state.activeGymSession[dayKey];
    if (!bucket[ex.id] || bucket[ex.id].length !== ex.sets) {
      const prevW = state.lastWeights[ex.id] ?? ex.defaultWeight ?? '';
      const prevR = state.lastReps[ex.id] || [];
      bucket[ex.id] = Array.from({ length: ex.sets }, (_, i) => ({
        w: prevW,
        r: prevR[i] ?? String(ex.repMin),
        done: false
      }));
    }
    return bucket[ex.id];
  }

  function getDayExercises(dayKey) {
    const base = DATA.gymDays[dayKey].exercises;
    const custom = (state.customGymExercises && state.customGymExercises[dayKey]) || [];
    return [...base, ...custom];
  }

  function renderGym() {
    const el = document.getElementById('view-gym');
    const dayKey = state.gymDay;
    const day = DATA.gymDays[dayKey];
    const exercises = getDayExercises(dayKey);

    const totalSets = exercises.reduce((a, e) => a + e.sets, 0);
    const doneSets = exercises.reduce((a, e) => {
      const rows = getGymRows(dayKey, e);
      return a + rows.filter(r => r.done).length;
    }, 0);

    el.innerHTML = `
      <div class="seg-bar">
        <button class="seg-btn ${dayKey === 'A' ? 'active' : ''}" data-gday="A">Day A</button>
        <button class="seg-btn ${dayKey === 'B' ? 'active' : ''}" data-gday="B">Day B</button>
      </div>

      <div class="card hero-card" style="padding:14px 15px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
          <div>
            <div class="hero-eyebrow">${esc(day.rpeTarget)}</div>
            <h2 class="hero-title" style="font-size:20px;">${esc(day.title)}</h2>
            <p class="muted" style="margin-top:2px;">${doneSets} / ${totalSets} sets done</p>
          </div>
          <button class="btn secondary sm" id="gymWarmupBtn">Warm-Up</button>
        </div>
        <div style="height:6px;background:rgba(148,163,184,0.18);border-radius:99px;overflow:hidden;margin-top:12px;">
          <div style="height:100%;width:${totalSets ? Math.round((doneSets / totalSets) * 100) : 0}%;background:linear-gradient(90deg,var(--accent),var(--green));transition:width 0.25s ease;"></div>
        </div>
      </div>

      <div id="gymExercises"></div>

      <div class="btn-row" style="margin-top:8px;">
        <button class="btn secondary full" id="gymAddLibBtn">+ Add Exercise from MoveKit (${MK_DB.length})</button>
        <button class="btn primary full" id="gymFinishBtn">Finish &amp; Log Day ${dayKey}</button>
        <button class="btn ghost full" id="gymResetSetsBtn">Clear Checkmarks for Day ${dayKey}</button>
      </div>
    `;

    el.querySelectorAll('[data-gday]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.gymDay = btn.dataset.gday;
        saveState();
        renderGym();
      });
    });

    el.querySelector('#gymWarmupBtn').addEventListener('click', () => {
      state.mobilityMode = 'warmup';
      switchTab('mobility');
    });

    el.querySelector('#gymAddLibBtn').addEventListener('click', () => {
      state.guideMode = 'library';
      switchTab('guide');
    });

    const listEl = el.querySelector('#gymExercises');
    exercises.forEach(ex => {
      const rows = getGymRows(dayKey, ex);
      const allDone = rows.every(r => r.done);
      const cuesOpen = !!state.expandedCues[ex.id];
      const notesOpen = !!state.expandedNotes[ex.id];
      const progReady = !!state.progressionReady[ex.id];
      const pinnedNote = state.exerciseNotes[ex.id] || '';
      const sessionNote = (state.activeGymSessionNotes[dayKey] && state.activeGymSessionNotes[dayKey][ex.id]) || '';
      const histCount = (state.exerciseHistory[ex.id] || []).length;
      const card = document.createElement('div');
      card.className = `ex-card ${allDone ? 'completed' : ''}`;
      card.innerHTML = `
        <div class="ex-head">
          <div>
            <h3 class="ex-name">${esc(ex.name)}</h3>
            <div class="ex-detail">${esc(ex.detail)}</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
            ${ex.timed ? `<button class="btn secondary sm" data-timed="${ex.id}">⏱ Timer</button>` : ''}
            ${ex.isCustom ? `<button class="ex-hist-del" data-del-custom="${ex.id}" title="Remove exercise" aria-label="Remove exercise">🗑</button>` : ''}
          </div>
        </div>
        <div class="ex-tags">
          <span class="badge teal">${ex.sets} × ${esc(ex.repRange)}</span>
          <span class="badge sky">Rest ${ex.defaultRest}s</span>
          <span class="badge yellow">RPE ${esc(ex.rpe)}</span>
          ${state.lastWeights[ex.id] ? `<span class="badge green">Last: ${esc(state.lastWeights[ex.id])} kg</span>` : ''}
        </div>
        ${pinnedNote ? `<div class="pinned-note"><span>📌</span><span>${esc(pinnedNote)}</span></div>` : ''}
        ${(!ex.timed && /^\d+(\.\d+)?$/.test(String(state.lastWeights[ex.id] || '').trim()) && Number(state.lastWeights[ex.id]) >= 10)
          ? `<div class="wu-hint">🔥 Warm-up: 1×8 @ ${Math.max(2.5, Math.round((Number(state.lastWeights[ex.id]) * 0.5) / 2.5) * 2.5)} kg</div>`
          : ''}
        ${progReady ? `<div class="prog-hint">⬆️ Hit top of range cleanly last time — try +1–2.5 kg if feeling Green!</div>` : ''}
        <div class="ex-actions-row">
          <button class="cue-toggle" data-cue-toggle="${ex.id}">${cuesOpen ? '▾ Hide cues' : '▸ Cues'}</button>
          <button class="cue-toggle" data-note-toggle="${ex.id}" style="color:${sessionNote ? 'var(--yellow)' : 'var(--text-soft)'};">${notesOpen ? '▾ Notes' : (sessionNote ? '▸ Notes •' : '▸ Notes')}</button>
          <button class="cue-toggle" data-info-open="${ex.id}" style="color:var(--accent);">ⓘ Info</button>
          <button class="cue-toggle" data-hist-open="${ex.id}" style="color:var(--sky);margin-left:auto;">📈 History${histCount ? ` (${histCount})` : ''}</button>
        </div>
        ${cuesOpen ? `
          <div class="cue-box">
            <ul class="cue-list">${ex.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
            <div class="avoid-line">⚠️ ${esc(ex.avoid)}</div>
            ${renderMkMetaHtml(ex.movekitId, ex)}
          </div>
        ` : ''}
        ${notesOpen ? `
          <div class="note-box">
            <div>
              <label class="field-label" for="pnote-${ex.id}">📌 Persistent note (stays every workout)</label>
              <textarea id="pnote-${ex.id}" class="input" rows="2" placeholder="e.g., Seat notch #4, pin #5, narrow V-grip" data-pnote="${ex.id}">${esc(pinnedNote)}</textarea>
            </div>
            <div>
              <label class="field-label" for="snote-${ex.id}">📝 Today's comment (saved to history)</label>
              <textarea id="snote-${ex.id}" class="input" rows="2" placeholder="e.g., Felt strong, keep lowering slow on set 3" data-snote="${ex.id}">${esc(sessionNote)}</textarea>
            </div>
          </div>
        ` : ''}
        <div class="sets-table">
          <div class="set-row set-row-hdr">
            <div style="text-align:center;">Set</div>
            <div style="text-align:center;">Weight (kg)</div>
            <div style="text-align:center;">Reps / Sec</div>
            <div style="text-align:center;">Done</div>
          </div>
          ${rows.map((r, i) => `
            <div class="set-row">
              <div class="set-num">${i + 1}</div>
              <input class="set-input" type="text" inputmode="decimal" placeholder="kg/BW" value="${esc(r.w)}" data-ex="${ex.id}" data-si="${i}" data-field="w" aria-label="Set ${i + 1} weight" />
              <input class="set-input" type="text" inputmode="numeric" placeholder="${ex.repMin}" value="${esc(r.r)}" data-ex="${ex.id}" data-si="${i}" data-field="r" aria-label="Set ${i + 1} reps" />
              <button class="set-check ${r.done ? 'done' : ''}" data-check-ex="${ex.id}" data-check-si="${i}" aria-label="Complete set ${i + 1}">${r.done ? '✓' : '○'}</button>
            </div>
          `).join('')}
        </div>
      `;
      listEl.appendChild(card);
    });

    listEl.querySelectorAll('[data-cue-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.cueToggle;
        state.expandedCues[id] = !state.expandedCues[id];
        saveState();
        renderGym();
      });
    });

    listEl.querySelectorAll('[data-note-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.noteToggle;
        state.expandedNotes[id] = !state.expandedNotes[id];
        saveState();
        renderGym();
      });
    });

    listEl.querySelectorAll('[data-pnote]').forEach(ta => {
      const savePinned = () => {
        const id = ta.dataset.pnote;
        const val = ta.value;
        if (val.trim()) state.exerciseNotes[id] = val;
        else delete state.exerciseNotes[id];
        saveState();
      };
      ta.addEventListener('input', savePinned);
    });

    listEl.querySelectorAll('[data-snote]').forEach(ta => {
      const saveSess = () => {
        const id = ta.dataset.snote;
        if (!state.activeGymSessionNotes[dayKey]) state.activeGymSessionNotes[dayKey] = {};
        if (ta.value.trim()) state.activeGymSessionNotes[dayKey][id] = ta.value;
        else delete state.activeGymSessionNotes[dayKey][id];
        saveState();
      };
      ta.addEventListener('input', saveSess);
    });

    listEl.querySelectorAll('[data-info-open]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ex = exercises.find(e => e.id === btn.dataset.infoOpen);
        if (ex) openExerciseInfoModal({ ex, mk: ex.movekitId ? MK_MAP[String(ex.movekitId)] : null, allowAdd: false });
      });
    });

    listEl.querySelectorAll('[data-open-info]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ex = exercises.find(e => e.id === btn.dataset.infoEx);
        const mk = btn.dataset.infoMk ? MK_MAP[String(btn.dataset.infoMk)] : null;
        openExerciseInfoModal({ ex, mk, allowAdd: false });
      });
    });

    listEl.querySelectorAll('[data-hist-open]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ex = exercises.find(e => e.id === btn.dataset.histOpen);
        if (ex) openExerciseHistoryModal(ex, dayKey);
      });
    });

    listEl.querySelectorAll('[data-del-custom]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delCustom;
        if (!confirm('Remove this custom exercise from Day ' + dayKey + '? (History stays saved.)')) return;
        state.customGymExercises[dayKey] = (state.customGymExercises[dayKey] || []).filter(e => e.id !== id);
        saveState();
        renderGym();
        toast('Exercise removed');
      });
    });

    listEl.querySelectorAll('.set-input').forEach(inp => {
      const syncInput = () => {
        const exId = inp.dataset.ex;
        const si = Number(inp.dataset.si);
        const field = inp.dataset.field;
        state.activeGymSession[dayKey][exId][si][field] = inp.value.trim();
        if (field === 'w' && inp.value.trim() !== '') {
          state.lastWeights[exId] = inp.value.trim();
        }
        saveState();
      };
      inp.addEventListener('input', syncInput);
      inp.addEventListener('change', syncInput);
    });

    listEl.querySelectorAll('[data-check-ex]').forEach(btn => {
      btn.addEventListener('click', () => {
        ensureAudio();
        const exId = btn.dataset.checkEx;
        const si = Number(btn.dataset.checkSi);
        const ex = exercises.find(e => e.id === exId);
        const row = state.activeGymSession[dayKey][exId][si];
        row.done = !row.done;
        if (row.w !== '') state.lastWeights[exId] = row.w;
        saveState();
        if (row.done) {
          playCue('tick');
          startRestTimer(ex.defaultRest, `Rest · ${ex.name.split(' ').slice(0, 2).join(' ')}`);
        }
        renderGym();
      });
    });

    listEl.querySelectorAll('[data-timed]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ex = exercises.find(e => e.id === btn.dataset.timed);
        if (ex && ex.timed) openTimedModal(ex);
      });
    });

    el.querySelector('#gymFinishBtn').addEventListener('click', () => {
      const doneCount = exercises.reduce((a, e) => a + getGymRows(dayKey, e).filter(r => r.done).length, 0);
      if (doneCount === 0) {
        toast('Check off at least 1 set first');
        return;
      }
      openFinishModal({
        type: 'gym',
        ref: dayKey,
        title: `Gym — ${day.title}`,
        summary: `${doneCount}/${totalSets} sets completed`,
        onSaved: (traffic) => {
          const nowISO = new Date().toISOString();
          exercises.forEach(ex => {
            const rows = getGymRows(dayKey, ex);
            const completed = rows.filter(r => r.done);
            if (completed.length > 0) {
              state.lastReps[ex.id] = rows.map(r => r.r);
              const hitTop = completed.length === ex.sets && completed.every(r => Number(r.r) >= ex.repMax);
              state.progressionReady[ex.id] = (traffic === 'green' && hitTop);

              if (!state.exerciseHistory[ex.id]) state.exerciseHistory[ex.id] = [];
              const sessNote = ((state.activeGymSessionNotes[dayKey] && state.activeGymSessionNotes[dayKey][ex.id]) || '').trim();
              state.exerciseHistory[ex.id].unshift({
                id: `${Date.now().toString(36)}_${ex.id}`,
                dateISO: nowISO,
                day: dayKey,
                traffic,
                sets: completed.map(r => ({ w: r.w || '', r: r.r || '' })),
                note: sessNote
              });
            }
            // reset checkmarks & today's comment for next session (keep persistent note & last weights/reps)
            rows.forEach(r => { r.done = false; });
            if (state.activeGymSessionNotes[dayKey]) {
              delete state.activeGymSessionNotes[dayKey][ex.id];
            }
          });
          state.gymDay = nextGymDay(state.history); // line up the other day for next time
          stopRestTimer();
          saveState();
          renderGym();
        }
      });
    });

    el.querySelector('#gymResetSetsBtn').addEventListener('click', () => {
      exercises.forEach(ex => {
        getGymRows(dayKey, ex).forEach(r => { r.done = false; });
      });
      saveState();
      renderGym();
      toast('Checkmarks cleared');
    });
  }

  /* ---------------- Exercise History & Pinned Note Modal ---------------- */
  let activeHistEx = null;
  let activeHistDay = 'A';

  function renderExHistList() {
    if (!activeHistEx) return;
    const entries = state.exerciseHistory[activeHistEx.id] || [];
    document.getElementById('ehCount').textContent = `${entries.length} ${entries.length === 1 ? 'session' : 'sessions'}`;
    const listEl = document.getElementById('ehList');
    if (entries.length === 0) {
      listEl.innerHTML = `<p class="muted">No past workouts logged for ${esc(activeHistEx.name)} yet. Complete sets and tap "Finish &amp; Log Day ${esc(activeHistDay)}" to record dates, weights, reps, and comments here.</p>`;
      return;
    }
    const trendHtml = buildGymTrendSvg(entries);
    listEl.innerHTML = trendHtml + entries.map(entry => {
      const dt = new Date(entry.dateISO).toLocaleString('en-SG', { dateStyle: 'medium', timeStyle: 'short' });
      const chips = (entry.sets || []).map((s, i) => {
        const wText = s.w ? `${s.w}${/^\d+(\.\d+)?$/.test(s.w) ? 'kg' : ''}` : 'BW';
        const rText = s.r || '–';
        return `<span class="set-chip">S${i + 1}: ${esc(wText)} × ${esc(rText)}</span>`;
      }).join('');
      return `
        <div class="ex-hist-item">
          <div class="ex-hist-top">
            <div>
              <div class="ex-hist-date">${esc(dt)} · Day ${esc(entry.day || '')}</div>
            </div>
            <div style="display:flex;align-items:center;gap:4px;">
              <span class="badge ${esc(entry.traffic || 'green')}">${esc((entry.traffic || 'green').toUpperCase())}</span>
              <button class="ex-hist-del" data-del-eh="${esc(entry.id)}" title="Delete entry" aria-label="Delete entry">✕</button>
            </div>
          </div>
          <div class="set-chips">${chips}</div>
          ${entry.note ? `<div class="ex-hist-note">📝 ${esc(entry.note)}</div>` : ''}
        </div>
      `;
    }).join('');
    listEl.querySelectorAll('[data-del-eh]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!confirm('Delete this history entry?')) return;
        const id = btn.dataset.delEh;
        state.exerciseHistory[activeHistEx.id] = (state.exerciseHistory[activeHistEx.id] || []).filter(e => e.id !== id);
        saveState();
        renderExHistList();
        if (state.activeTab === 'gym') renderGym();
        toast('Entry deleted');
      });
    });
  }

  function openExerciseHistoryModal(ex, dayKey) {
    activeHistEx = ex;
    activeHistDay = dayKey;
    document.getElementById('ehEyebrow').textContent = `Day ${dayKey} · History & Pinned Note`;
    document.getElementById('ehTitle').textContent = ex.name;
    document.getElementById('ehPinnedInput').value = state.exerciseNotes[ex.id] || '';
    renderExHistList();
    document.getElementById('exHistModal').classList.remove('hidden');
  }

  document.getElementById('ehPinnedInput').addEventListener('input', (e) => {
    if (!activeHistEx) return;
    if (e.target.value.trim()) state.exerciseNotes[activeHistEx.id] = e.target.value;
    else delete state.exerciseNotes[activeHistEx.id];
    saveState();
  });

  document.getElementById('ehClose').addEventListener('click', () => {
    document.getElementById('exHistModal').classList.add('hidden');
    activeHistEx = null;
    if (state.activeTab === 'gym') renderGym();
  });

  /* ---------------- Timed Hold Modal (for Planks, Bird Dog, Carries) ---------------- */
  const tm = {
    ex: null,
    phases: [],
    pIdx: 0,
    remaining: 25,
    running: false,
    endAt: 0,
    intervalId: null,
    lastSpoken: -1
  };

  function openTimedModal(ex) {
    stopTimedModal();
    tm.ex = ex;
    if (ex.timed.sides === 'both') {
      tm.phases = [
        { label: 'LEFT SIDE', duration: ex.timed.duration, kind: 'work' },
        { label: 'SWITCH SIDES', duration: 6, kind: 'prep' },
        { label: 'RIGHT SIDE', duration: ex.timed.duration, kind: 'work' }
      ];
    } else {
      tm.phases = [{ label: 'WORK', duration: ex.timed.duration, kind: 'work' }];
    }
    tm.pIdx = 0;
    tm.remaining = tm.phases[0].duration;
    document.getElementById('tmEyebrow').textContent = ex.timed.label;
    document.getElementById('tmTitle').textContent = ex.name;
    document.getElementById('tmCueBox').innerHTML = `<div>${esc(ex.cues[0])}</div><div style="margin-top:5px;color:#fecdd3;font-size:12px;">⚠️ ${esc(ex.avoid)}</div>`;
    document.getElementById('timerModal').classList.remove('hidden');
    updateTimedModalDOM();
  }

  function stopTimedModal() {
    tm.running = false;
    clearInterval(tm.intervalId);
    tm.intervalId = null;
  }

  function updateTimedModalDOM() {
    const p = tm.phases[tm.pIdx] || tm.phases[0];
    document.getElementById('tmPhase').textContent = p.label;
    document.getElementById('tmTime').textContent = fmtTime(tm.remaining);
    document.getElementById('tmSub').textContent = tm.phases.length > 1 ? `Phase ${tm.pIdx + 1}/${tm.phases.length}` : '';
    document.getElementById('tmStartPause').textContent = tm.running ? 'Pause' : 'Start';
    const ring = document.getElementById('tmRingFg');
    const ratio = Math.max(0, Math.min(1, tm.remaining / p.duration));
    ring.style.strokeDasharray = RING_CIRCUM.toFixed(2);
    ring.style.strokeDashoffset = (RING_CIRCUM * (1 - ratio)).toFixed(2);
    ring.className.baseVal = `ring-fg ${p.kind === 'prep' ? 'phase-prep' : ''}`;
  }

  document.getElementById('tmStartPause').addEventListener('click', () => {
    ensureAudio();
    updateWakeLock();
    if (!tm.running) {
      tm.running = true;
      tm.endAt = Date.now() + tm.remaining * 1000;
      tm.lastSpoken = -1;
      if (Math.abs(tm.remaining - tm.phases[tm.pIdx].duration) < 0.1) {
        playCue('switch');
        speak(`Start ${tm.phases[tm.pIdx].label.toLowerCase()}`);
      }
      tm.intervalId = setInterval(() => {
        const left = (tm.endAt - Date.now()) / 1000;
        const ceilL = Math.ceil(left);
        if (ceilL <= 3 && ceilL >= 1 && ceilL !== tm.lastSpoken) {
          tm.lastSpoken = ceilL;
          playCue('tick');
        }
        if (left <= 0) {
          if (tm.pIdx + 1 < tm.phases.length) {
            tm.pIdx++;
            tm.remaining = tm.phases[tm.pIdx].duration;
            tm.endAt = Date.now() + tm.remaining * 1000;
            tm.lastSpoken = -1;
            playCue('switch');
            speak(tm.phases[tm.pIdx].label.toLowerCase());
          } else {
            stopTimedModal();
            tm.remaining = 0;
            playCue('done');
            speak('Hold complete');
          }
          updateTimedModalDOM();
          return;
        }
        tm.remaining = left;
        updateTimedModalDOM();
      }, 150);
    } else {
      tm.remaining = Math.max(0, (tm.endAt - Date.now()) / 1000);
      stopTimedModal();
    }
    updateTimedModalDOM();
  });

  document.getElementById('tmAdjust').addEventListener('click', () => {
    tm.remaining = Math.max(5, tm.remaining - 5);
    if (tm.running) tm.endAt = Date.now() + tm.remaining * 1000;
    updateTimedModalDOM();
  });
  document.getElementById('tmPlus').addEventListener('click', () => {
    tm.remaining += 5;
    if (tm.running) tm.endAt += 5000;
    updateTimedModalDOM();
  });
  document.getElementById('tmReset').addEventListener('click', () => {
    stopTimedModal();
    tm.pIdx = 0;
    tm.remaining = tm.phases[0].duration;
    updateTimedModalDOM();
  });
  document.getElementById('tmClose').addEventListener('click', () => {
    stopTimedModal();
    document.getElementById('timerModal').classList.add('hidden');
  });

  /* ---------------- 4. ZONE 2 CARDIO TIMER & LIVE BLE HR ---------------- */
  const cardio = {
    planId: null,
    segs: [],
    idx: 0,
    remaining: 0,
    running: false,
    autoPaused: false,
    endAt: 0,
    lastSpoken: -1,
    intervalId: null
  };

  const hr = {
    status: 'disconnected', // 'disconnected' | 'connecting' | 'connected' | 'reconnecting'
    scanning: false,
    deviceName: '',
    deviceAddress: '',
    bpm: null,
    contact: true,
    lastReadingAt: 0,
    stale: false,
    error: '',
    devices: new Map(), // address -> { address, name, rssi, hasHrService, bonded }
    showAllBle: false,
    webDevice: null,
    webChar: null,
    staleTimerId: null,
    // Voice alert hysteresis
    highSinceAt: 0,
    inZoneSinceAt: 0,
    lastAlertAt: 0,
    alertedHigh: false,
    lastSegSwitchAt: 0
  };

  const gps = {
    status: 'off', // 'off' | 'searching' | 'locked' | 'error'
    accuracy: null,
    currentPaceSec: null,
    error: '',
    lastValidFix: null,
    glitchCount: 0,
    lastAlt: null,
    recentPoints: [], // [{ ts, dM }] for 15s rolling pace
    lastMovedAt: 0,
    autoPauseCheckId: null,
    webWatchId: null
  };

  let lastFgsUpdateAt = 0;

  function syncNativeWorkoutService(mode, isStart = false, force = false) {
    const n = getNative();
    if (!n || typeof n.startWorkoutService !== 'function') return;
    let title = 'SpineFit Workout';
    let body = 'Tracking timer & voice cues';
    let subtext = 'SpineFit';
    let endEpochMs = 0;
    let useCountdown = false;
    let progMax = 0;
    let progVal = 0;

    if (mode === 'cardio' || cardio.running || cardio.autoPaused) {
      const plan = DATA.cardioPlans.find(p => p.id === cardio.planId);
      const seg = cardio.segs[cardio.idx];
      const nextSeg = cardio.segs[cardio.idx + 1];
      const phaseIcon = seg ? (seg.phase === 'jog' ? '🏃 ' : seg.phase === 'walk' ? '🚶 ' : seg.phase === 'warmup' ? '🟡 ' : '🟢 ') : '';
      title = cardio.autoPaused
        ? `⏸ Auto-Paused · ${seg ? seg.label : 'Zone 2'}`
        : `${phaseIcon}${seg ? seg.label : 'Zone 2'}`;
      subtext = plan ? `Zone 2 · ${plan.label}` : 'Zone 2';
      if (cardio.running && seg) {
        endEpochMs = Math.round(cardio.endAt);
        useCountdown = true;
        progMax = Math.round(seg.duration);
        progVal = Math.max(0, Math.min(progMax, Math.round(seg.duration - cardio.remaining)));
      }
      const bits = [];
      if (hr.status === 'connected' && hr.bpm && !hr.stale) {
        const z = classifyHr(hr.bpm);
        bits.push(`${hr.bpm} bpm (${z.key === 'in' ? 'IN Z2' : z.key === 'below' ? 'LOW' : 'HIGH'})`);
      }
      if (hrStats.distM >= 10) bits.push(`${(hrStats.distM / 1000).toFixed(2)} km`);
      bits.push(nextSeg ? `Next: ${nextSeg.phase.toUpperCase()}` : 'Final segment');
      body = bits.join(' · ');
    } else if (mode === 'mobility' || mob.running) {
      const step = mob.steps[mob.idx];
      title = step ? `${step.ex.name}` : 'SpineFit Mobility';
      subtext = 'SpineFit Mobility';
      if (mob.running && step) {
        endEpochMs = Math.round(mob.endAt);
        useCountdown = true;
        progMax = Math.round(step.duration);
        progVal = Math.max(0, Math.min(progMax, Math.round(step.duration - mob.remaining)));
      }
      body = `${mob.paceLabel || 'Voice cues active'}`;
    }

    const now = Date.now();
    const useRich = typeof n.startWorkoutNotification === 'function' && typeof n.updateWorkoutNotification === 'function';
    if (isStart) {
      lastFgsUpdateAt = now;
      try {
        if (useRich) n.startWorkoutNotification(title, body, subtext, endEpochMs, useCountdown, progMax, progVal);
        else n.startWorkoutService(title, body);
      } catch {}
    } else if (force || now - lastFgsUpdateAt >= 3000) {
      lastFgsUpdateAt = now;
      try {
        if (useRich) n.updateWorkoutNotification(title, body, subtext, endEpochMs, useCountdown, progMax, progVal);
        else n.updateWorkoutService(title, body);
      } catch {}
    }
  }

  function maybeStopNativeWorkoutService() {
    if (cardio.running || cardio.autoPaused || mob.running) return;
    const n = getNative();
    if (n && typeof n.stopWorkoutService === 'function') {
      try { n.stopWorkoutService(); } catch {}
    }
  }

  function syncNativeCardioRunner(segChanged = false) {
    const n = getNative();
    if (!n || typeof n.syncCardioRunner !== 'function') return;
    const z2 = calcZone2();
    const remMs = cardio.running
      ? Math.max(0, Math.round(cardio.endAt - Date.now()))
      : Math.max(0, Math.round(cardio.remaining * 1000));
    const plan = DATA.cardioPlans.find(p => p.id === cardio.planId);
    try {
      n.syncCardioRunner(JSON.stringify({
        running: !!cardio.running,
        idx: cardio.idx,
        remainingMs: remMs,
        segChanged: !!segChanged,
        planLabel: plan ? plan.label : 'Zone 2',
        voice: !!state.settings.voice,
        sound: !!state.settings.sound,
        hrVoiceAlerts: !!state.settings.hrVoiceAlerts,
        kmVoiceSummary: !!state.settings.kmVoiceSummary,
        z2Low: z2.low,
        z2High: z2.high,
        distM: hrStats.distM || 0,
        curKmStartDistM: hrStats.curKmStartDistM || 0,
        completedKms: hrStats.kmSplits.length || 0,
        segs: (cardio.segs || []).map(s => ({
          phase: s.phase,
          label: s.label,
          duration: s.duration
        }))
      }));
    } catch {}
  }

  window.__sfNativeCardioSync = (ev) => {
    if (!ev) return;
    if (ev.finished) {
      if (!cardio.running) return;
      const runData = buildRunDataObject(true);
      stopCardio();
      stopGpsTracking();
      cardio.remaining = 0;
      const plan = DATA.cardioPlans.find(p => p.id === cardio.planId);
      const hrText = formatHrSummary();
      openFinishModal({
        type: 'cardio',
        ref: plan.id,
        title: `Zone 2 — ${plan.title}`,
        summary: hrText ? `${plan.summary} · ${hrText}` : plan.summary,
        hrSummary: getHrSummaryObject(),
        runData
      });
      updateCardioDOM();
      return;
    }
    if (typeof ev.idx === 'number' && ev.idx >= 0 && ev.idx < cardio.segs.length) {
      if (ev.idx !== cardio.idx) {
        if (cardio.running) flushCardioClock();
        cardio.idx = ev.idx;
        hr.lastSegSwitchAt = Date.now();
        cardio.lastSpoken = -1;
      }
      if (typeof ev.remainingMs === 'number' && ev.remainingMs >= 0) {
        cardio.remaining = ev.remainingMs / 1000;
        if (cardio.running) cardio.endAt = Date.now() + ev.remainingMs;
      }
      updateCardioDOM();
    }
  };

  function startAutoPauseMonitor() {
    stopAutoPauseMonitor();
    gps.autoPauseCheckId = setInterval(() => {
      if (!cardio.running || !state.settings.autoPause) return;
      if (gps.status !== 'locked' || hrStats.distM < 50 || !gps.lastMovedAt) return;
      if (Date.now() - gps.lastMovedAt >= 8000) {
        enterCardioAutoPause();
      }
    }, 1000);
  }

  function stopAutoPauseMonitor() {
    if (gps.autoPauseCheckId) {
      clearInterval(gps.autoPauseCheckId);
      gps.autoPauseCheckId = null;
    }
  }

  function enterCardioAutoPause() {
    if (!cardio.running) return;
    cardio.remaining = Math.max(0, (cardio.endAt - Date.now()) / 1000);
    cardio.autoPaused = true;
    cardio.running = false;
    flushCardioClock();
    hrStats.lastTickAt = 0;
    clearInterval(cardio.intervalId);
    cardio.intervalId = null;
    gps.currentPaceSec = null;
    speak('Auto paused.');
    syncNativeCardioRunner();
    syncNativeWorkoutService('cardio', false, true);
    updateCardioDOM();
  }

  function resumeFromCardioAutoPause() {
    if (!cardio.autoPaused) return;
    cardio.autoPaused = false;
    cardio.running = true;
    hrStats.lastTickAt = Date.now();
    hrStats.lastSampleAt = 0;
    cardio.endAt = Date.now() + cardio.remaining * 1000;
    gps.lastMovedAt = Date.now();
    cardio.intervalId = setInterval(tickCardio, 200);
    speak('Resuming.');
    syncNativeCardioRunner();
    syncNativeWorkoutService('cardio', false, true);
    updateCardioDOM();
  }

  function formatSpokenPace(secPerKm) {
    if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '';
    const m = Math.floor(secPerKm / 60);
    const s = Math.round(secPerKm % 60);
    if (s === 60) return `${m + 1} minutes flat`;
    return s === 0 ? `${m} minutes flat` : `${m} ${String(s).padStart(2, '0')}`;
  }

  function getZone2ProgressionHint(plan) {
    if (!plan || plan.id === 'w16' || plan.phase === 'swap') return null;
    const cutoff = Date.now() - 21 * 86400 * 1000;
    const recent = state.history.filter(h =>
      h.type === 'cardio' &&
      h.ref === plan.id &&
      new Date(h.dateISO).getTime() >= cutoff
    );
    const clean = recent.filter(h => {
      if (h.traffic !== 'green') return false;
      if (h.nextDayCheckIn && h.nextDayCheckIn.traffic !== 'green') return false;
      if (h.runData && h.runData.hr) {
        if (h.runData.hr.highAlerts > 1) return false;
        if (h.runData.hr.cardiacDriftBpm !== null && h.runData.hr.cardiacDriftBpm >= 10) return false;
      }
      return true;
    });
    const needed = plan.phase === 'p1' ? 2 : 1;
    if (clean.length < needed) return null;
    const idx = DATA.cardioPlans.findIndex(p => p.id === plan.id);
    const nextPlan = (idx >= 0 && idx + 1 < DATA.cardioPlans.length && DATA.cardioPlans[idx + 1].phase !== 'swap')
      ? DATA.cardioPlans[idx + 1]
      : null;
    if (!nextPlan) return null;
    return { nextPlan, cleanCount: clean.length };
  }

  function buildRunChartSvg(rd) {
    const tl = (rd && Array.isArray(rd.timeline)) ? rd.timeline : [];
    const hrPts = tl.filter(p => Number.isFinite(p.hr) && p.hr > 30);
    if (hrPts.length < 2) return '';
    const W = 320, H = 132, pL = 28, pR = 8, pT = 10, pB = 20;
    const cW = W - pL - pR, cH = H - pT - pB;
    const zLow = (rd.targetZ2 && rd.targetZ2.low) || 126;
    const zHigh = (rd.targetZ2 && rd.targetZ2.high) || 138;
    const vals = hrPts.map(p => p.hr);
    const minY = Math.min(zLow - 12, ...vals) - 4;
    const maxY = Math.max(zHigh + 10, ...vals) + 4;
    const spanY = Math.max(10, maxY - minY);
    const maxM = Math.max(2, ...tl.map(p => p.m));
    const maxD = Math.max(80, ...tl.map(p => p.d || 0));

    const xOf = (m) => pL + ((m - 1) / Math.max(1, maxM - 1)) * cW;
    const yOf = (v) => pT + cH - ((v - minY) / spanY) * cH;

    const bandTop = Math.max(pT, yOf(zHigh));
    const bandBot = Math.min(pT + cH, yOf(zLow));
    const bandH = Math.max(2, bandBot - bandTop);

    const barW = Math.max(2, Math.min(10, cW / Math.max(1, tl.length) - 1));
    const bars = tl.map(p => {
      const bH = Math.round(((p.d || 0) / maxD) * (cH * 0.28));
      const col = p.ph === 'J' ? 'rgba(56,189,248,0.28)' : 'rgba(148,163,184,0.16)';
      return `<rect x="${(xOf(p.m) - barW / 2).toFixed(1)}" y="${(pT + cH - bH).toFixed(1)}" width="${barW.toFixed(1)}" height="${bH}" fill="${col}" rx="1"/>`;
    }).join('');

    const pathD = hrPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.m).toFixed(1)},${yOf(p.hr).toFixed(1)}`).join(' ');
    const avgHr = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);

    return `
      <div class="chart-card">
        <div class="chart-hdr">
          <span class="chart-title">Heart Rate &amp; Distance Trend</span>
          <span class="chart-meta">Z2 ${zLow}–${zHigh} · Avg ${avgHr} bpm</span>
        </div>
        <svg viewBox="0 0 ${W} ${H}" class="chart-svg">
          <rect x="${pL}" y="${bandTop.toFixed(1)}" width="${cW}" height="${bandH.toFixed(1)}" fill="rgba(52,211,153,0.16)" rx="3"/>
          <line x1="${pL}" y1="${yOf(zHigh).toFixed(1)}" x2="${W - pR}" y2="${yOf(zHigh).toFixed(1)}" stroke="rgba(52,211,153,0.45)" stroke-dasharray="3,3" stroke-width="1"/>
          <line x1="${pL}" y1="${yOf(zLow).toFixed(1)}" x2="${W - pR}" y2="${yOf(zLow).toFixed(1)}" stroke="rgba(52,211,153,0.35)" stroke-dasharray="3,3" stroke-width="1"/>
          ${bars}
          <path d="${pathD}" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
          <text x="2" y="${(yOf(zHigh) + 3).toFixed(1)}" fill="#34d399" font-size="9" font-weight="700">${zHigh}</text>
          <text x="2" y="${(yOf(zLow) + 3).toFixed(1)}" fill="#34d399" font-size="9" font-weight="700">${zLow}</text>
          <text x="${pL}" y="${H - 4}" fill="#94a3b8" font-size="9">1m</text>
          <text x="${W - pR}" y="${H - 4}" fill="#94a3b8" font-size="9" text-anchor="end">${maxM}m</text>
        </svg>
      </div>
    `;
  }

  function buildMultiRunTrendSvg(runs) {
    const valid = runs.slice(0, 12).reverse().filter(r => r.runData && (r.runData.distanceKm || (r.runData.hr && r.runData.hr.jogAvg)));
    if (valid.length < 2) return '';
    const W = 320, H = 96, pL = 26, pR = 10, pT = 12, pB = 18;
    const cW = W - pL - pR, cH = H - pT - pB;
    const hasDist = valid.some(r => r.runData.distanceKm > 0);
    const maxD = Math.max(1, ...valid.map(r => r.runData.distanceKm || 0));
    const totalKm = valid.reduce((a, r) => a + (r.runData.distanceKm || 0), 0);
    const barW = Math.max(10, Math.min(26, (cW / valid.length) - 6));
    const xOf = (i) => pL + (i + 0.5) * (cW / valid.length);
    const bars = valid.map((r, i) => {
      const val = hasDist ? (r.runData.distanceKm || 0) : ((r.runData.hr && r.runData.hr.jogAvg) || 0);
      const scaleMax = hasDist ? maxD : 180;
      const bH = Math.max(4, Math.round((val / scaleMax) * cH));
      const lbl = new Date(r.dateISO).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });
      return `
        <rect x="${(xOf(i) - barW / 2).toFixed(1)}" y="${(pT + cH - bH).toFixed(1)}" width="${barW.toFixed(1)}" height="${bH}" fill="rgba(45,212,191,0.65)" rx="3"/>
        <text x="${xOf(i).toFixed(1)}" y="${H - 4}" fill="#94a3b8" font-size="8" text-anchor="middle">${lbl.split(' ')[0]}</text>
      `;
    }).join('');
    return `
      <div class="chart-card" style="margin-bottom:10px;">
        <div class="chart-hdr">
          <span class="chart-title">${hasDist ? 'Recent Run Distance' : 'Recent Run Avg HR'}</span>
          <span class="chart-meta">${hasDist ? `${totalKm.toFixed(1)} km across ${valid.length} runs` : `${valid.length} runs`}</span>
        </div>
        <svg viewBox="0 0 ${W} ${H}" class="chart-svg">
          ${bars}
          <text x="2" y="${pT + 6}" fill="#94a3b8" font-size="8.5">${hasDist ? `${maxD.toFixed(1)}k` : '180'}</text>
        </svg>
      </div>
    `;
  }

  function buildGymTrendSvg(entries) {
    const pts = entries.slice().reverse().map(e => {
      const numWeights = (e.sets || []).map(s => parseFloat(s.w)).filter(w => Number.isFinite(w) && w > 0);
      if (!numWeights.length) return null;
      return { dateISO: e.dateISO, w: Math.max(...numWeights) };
    }).filter(Boolean);
    if (pts.length < 2) return '';
    const W = 320, H = 96, pL = 30, pR = 10, pT = 12, pB = 18;
    const cW = W - pL - pR, cH = H - pT - pB;
    const minW = Math.min(...pts.map(p => p.w));
    const maxW = Math.max(...pts.map(p => p.w));
    const lo = Math.max(0, minW - 2.5);
    const hi = Math.max(lo + 5, maxW + 2.5);
    const xOf = (i) => pL + (i / Math.max(1, pts.length - 1)) * cW;
    const yOf = (w) => pT + cH - ((w - lo) / (hi - lo)) * cH;
    const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.w).toFixed(1)}`).join(' ');
    const dots = pts.map((p, i) => `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(p.w).toFixed(1)}" r="3.2" fill="#2dd4bf"/>`).join('');
    const delta = pts[pts.length - 1].w - pts[0].w;
    const dStr = `${delta >= 0 ? '+' : ''}${Math.round(delta * 10) / 10} kg`;
    return `
      <div class="chart-card">
        <div class="chart-hdr">
          <span class="chart-title">Top Set Weight Trend</span>
          <span class="chart-meta">${pts[0].w} → ${pts[pts.length - 1].w} kg (${dStr})</span>
        </div>
        <svg viewBox="0 0 ${W} ${H}" class="chart-svg">
          <path d="${pathD}" fill="none" stroke="#2dd4bf" stroke-width="2" stroke-linejoin="round"/>
          ${dots}
          <text x="2" y="${pT + 6}" fill="#94a3b8" font-size="8.5">${Math.round(hi)}</text>
          <text x="2" y="${pT + cH}" fill="#94a3b8" font-size="8.5">${Math.round(lo)}</text>
          <text x="${pL}" y="${H - 4}" fill="#94a3b8" font-size="8">${new Date(pts[0].dateISO).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</text>
          <text x="${W - pR}" y="${H - 4}" fill="#94a3b8" font-size="8" text-anchor="end">${new Date(pts[pts.length - 1].dateISO).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</text>
        </svg>
      </div>
    `;
  }

  function openRunDetailModal(entry) {
    if (!entry) return;
    const rd = entry.runData;
    document.getElementById('rdEyebrow').textContent = new Date(entry.dateISO).toLocaleString('en-SG', { dateStyle: 'medium', timeStyle: 'short' });
    document.getElementById('rdTitle').textContent = entry.title || 'Zone 2 Run';
    const body = document.getElementById('rdBody');

    const chartHtml = rd ? buildRunChartSvg(rd) : '';
    const splitsHtml = (rd && Array.isArray(rd.kmSplits) && rd.kmSplits.length) ? `
      <div class="chart-card">
        <div class="chart-hdr"><span class="chart-title">Per-Km Splits</span></div>
        <table class="split-table">
          <thead><tr><th>Km</th><th>Pace</th><th>Avg/Max HR</th><th>Z2%</th></tr></thead>
          <tbody>
            ${rd.kmSplits.map(sp => `
              <tr>
                <td>${sp.km}${sp.partial ? ` (${sp.distM}m)` : ''}</td>
                <td>${esc(fmtPace(sp.paceSecPerKm))}</td>
                <td>${sp.avgHr !== null ? `${sp.avgHr}/${sp.maxHr}` : '—'}</td>
                <td>${sp.pctInZ2 !== null ? `${sp.pctInZ2}%` : '—'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    ` : '';

    const ivHtml = (rd && Array.isArray(rd.intervals) && rd.intervals.length) ? `
      <div class="chart-card">
        <div class="chart-hdr"><span class="chart-title">Intervals</span></div>
        <table class="split-table">
          <thead><tr><th>Segment</th><th>Time</th><th>Dist</th><th>HR</th></tr></thead>
          <tbody>
            ${rd.intervals.map(iv => `
              <tr>
                <td>${esc(iv.label)}</td>
                <td>${esc(fmtTime(iv.sec))}</td>
                <td>${iv.distM ? `${iv.distM}m` : '—'}</td>
                <td>${iv.avg !== null ? `${iv.avg}/${iv.max}` : '—'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    ` : '';

    const summaryHtml = rd ? `
      <div class="run-chips" style="margin-bottom:10px;">
        <span class="run-chip">${esc(fmtTime(rd.actualSec))}</span>
        ${rd.distanceKm ? `<span class="run-chip">${rd.distanceKm} km · ${esc(fmtPace(rd.avgPaceSecPerKm))}</span>` : ''}
        ${rd.jogPaceSecPerKm ? `<span class="run-chip">Jog ${esc(fmtPace(rd.jogPaceSecPerKm))}</span>` : ''}
        ${rd.hr ? `<span class="run-chip good">Z2 ${rd.hr.pctIn}%</span>` : ''}
        ${(rd.decouplingPct !== null && rd.decouplingPct !== undefined) ? `<span class="run-chip ${rd.decouplingPct < 5 ? 'good' : 'warn'}">Decouple ${rd.decouplingPct >= 0 ? '+' : ''}${rd.decouplingPct}%</span>` : ''}
        ${rd.rpe ? `<span class="run-chip">RPE ${rd.rpe}/10</span>` : ''}
      </div>
    ` : '';

    const nextDayHtml = entry.nextDayCheckIn
      ? `<div class="small muted" style="margin-bottom:10px;">24h Next-Morning Spine Check-In: <strong class="badge ${esc(entry.nextDayCheckIn.traffic)}">${esc(entry.nextDayCheckIn.traffic.toUpperCase())}</strong></div>`
      : '';

    body.innerHTML = `
      ${summaryHtml}
      ${nextDayHtml}
      ${chartHtml}
      ${splitsHtml}
      ${ivHtml}
      ${entry.note ? `<div class="cue-box" style="margin-bottom:10px;">📝 ${esc(entry.note)}</div>` : ''}
      <button class="btn primary full" id="rdCopyBtn">📋 Copy Full Run Report</button>
    `;
    const cb = body.querySelector('#rdCopyBtn');
    if (cb) cb.addEventListener('click', async () => {
      const ok = await copyToClipboard(formatRunReport(entry));
      toast(ok ? 'Run report copied — paste into chat!' : 'Could not copy');
    });
    document.getElementById('runDetailModal').classList.remove('hidden');
  }

  document.getElementById('rdClose').addEventListener('click', () => {
    document.getElementById('runDetailModal').classList.add('hidden');
  });

  function formatWeeklyReport() {
    const now = new Date();
    const cutoff = now.getTime() - 7 * 86400 * 1000;
    const recent = state.history.filter(h => new Date(h.dateISO).getTime() >= cutoff);
    const mobCount = recent.filter(h => h.type === 'mobility').length;
    const gymList = recent.filter(h => h.type === 'gym');
    const runList = recent.filter(h => h.type === 'cardio');
    const lines = [];
    lines.push(`SpineFit Weekly Report — Ending ${now.toLocaleDateString('en-SG', { dateStyle: 'medium' })}`);
    lines.push(`Overview: ${mobCount} mobility · ${gymList.length} gym · ${runList.length} Zone 2 run(s)`);
    if (runList.length) {
      lines.push('');
      lines.push('ZONE 2 RUNS:');
      runList.forEach(r => {
        const dt = new Date(r.dateISO).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });
        const rd = r.runData;
        const bits = [`${dt}: ${r.title}`, `Check-in ${(r.traffic || 'green').toUpperCase()}`];
        if (r.nextDayCheckIn) bits.push(`24h ${r.nextDayCheckIn.traffic.toUpperCase()}`);
        if (rd) {
          if (rd.distanceKm) bits.push(`${rd.distanceKm} km @ ${fmtPace(rd.avgPaceSecPerKm)}`);
          if (rd.hr) bits.push(`HR ${rd.hr.jogAvg || rd.hr.avg}/${rd.hr.jogMax || rd.hr.max} (Z2 ${rd.hr.pctIn}%)`);
          if (rd.decouplingPct !== null && rd.decouplingPct !== undefined) bits.push(`Decouple ${rd.decouplingPct >= 0 ? '+' : ''}${rd.decouplingPct}%`);
          if (rd.rpe) bits.push(`RPE ${rd.rpe}/10`);
        }
        lines.push(`- ${bits.join(' | ')}${r.note ? ` — "${r.note}"` : ''}`);
      });
    }
    if (gymList.length) {
      lines.push('');
      lines.push('GYM SESSIONS:');
      gymList.forEach(g => {
        const dt = new Date(g.dateISO).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });
        const nd = g.nextDayCheckIn ? ` | 24h ${g.nextDayCheckIn.traffic.toUpperCase()}` : '';
        lines.push(`- ${dt}: ${g.title} (${g.summary || ''}) | ${(g.traffic || 'green').toUpperCase()}${nd}${g.note ? ` — "${g.note}"` : ''}`);
      });
      const recentExLines = [];
      Object.keys(state.exerciseHistory || {}).forEach(exId => {
        const last = state.exerciseHistory[exId][0];
        if (!last || new Date(last.dateISO).getTime() < cutoff) return;
        const setsTxt = (last.sets || []).map(s => `${s.w || 'BW'}×${s.r || '-'}`).join(', ');
        recentExLines.push(`  • ${exId} (Day ${last.day}): ${setsTxt}${last.note ? ` [${last.note}]` : ''}`);
      });
      if (recentExLines.length) {
        lines.push('  Logged lifts (latest in 7d):');
        lines.push(...recentExLines.slice(0, 18));
      }
    }
    return lines.join('\n');
  }

  const hrStats = {
    startedAt: '',
    activeSec: 0,
    lastTickAt: 0,
    samples: 0,
    sum: 0,
    min: 0,
    max: 0,
    totalSec: 0,
    inZoneSec: 0,
    aboveZoneSec: 0,
    tooHighSec: 0,
    belowZoneSec: 0,
    highAlerts: 0,
    jogBpmList: [],
    jogSec: 0,
    jogInZoneSec: 0,
    jogAboveSec: 0,
    walkSamples: 0,
    walkSum: 0,
    // GPS fine-grained telemetry (zero raw lat/lon stored)
    distM: 0,
    jogDistM: 0,
    walkDistM: 0,
    elevGainM: 0,
    jogMoveSamples: [], // [{ distM, sec, hr }] for aerobic decoupling
    kmSplits: [],
    curKmStartSec: 0,
    curKmStartDistM: 0,
    curKmHrSum: 0,
    curKmHrCount: 0,
    curKmHrMax: 0,
    curKmInZ2Count: 0,
    curKmElevGainM: 0,
    minBuckets: {}, // minuteIdx -> { ph, distM, hrSum, hrCount, hrMax }
    segStats: {},
    lastSampleAt: 0
  };

  function resetHrStats() {
    hrStats.startedAt = '';
    hrStats.activeSec = 0;
    hrStats.lastTickAt = 0;
    hrStats.samples = 0;
    hrStats.sum = 0;
    hrStats.min = 0;
    hrStats.max = 0;
    hrStats.totalSec = 0;
    hrStats.inZoneSec = 0;
    hrStats.aboveZoneSec = 0;
    hrStats.tooHighSec = 0;
    hrStats.belowZoneSec = 0;
    hrStats.highAlerts = 0;
    hrStats.jogBpmList = [];
    hrStats.jogSec = 0;
    hrStats.jogInZoneSec = 0;
    hrStats.jogAboveSec = 0;
    hrStats.walkSamples = 0;
    hrStats.walkSum = 0;
    hrStats.distM = 0;
    hrStats.jogDistM = 0;
    hrStats.walkDistM = 0;
    hrStats.elevGainM = 0;
    hrStats.jogMoveSamples = [];
    hrStats.kmSplits = [];
    hrStats.curKmStartSec = 0;
    hrStats.curKmStartDistM = 0;
    hrStats.curKmHrSum = 0;
    hrStats.curKmHrCount = 0;
    hrStats.curKmHrMax = 0;
    hrStats.curKmInZ2Count = 0;
    hrStats.curKmElevGainM = 0;
    hrStats.minBuckets = {};
    hrStats.segStats = {};
    hrStats.lastSampleAt = 0;
    hr.highSinceAt = 0;
    hr.inZoneSinceAt = 0;
    hr.lastAlertAt = 0;
    hr.alertedHigh = false;
    gps.lastValidFix = null;
    gps.glitchCount = 0;
    gps.lastAlt = null;
    gps.currentPaceSec = null;
    gps.recentPoints = [];
  }

  function ensureMinBucket(minIdx, phase) {
    if (!hrStats.minBuckets[minIdx]) {
      const ph = phase === 'jog' ? 'J' : phase === 'walk' ? 'W' : phase === 'cooldown' ? 'C' : 'U';
      hrStats.minBuckets[minIdx] = { ph, distM: 0, hrSum: 0, hrCount: 0, hrMax: 0 };
    }
    return hrStats.minBuckets[minIdx];
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad;
    const dLon = (lon2 - lon1) * toRad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function startGpsTracking() {
    if (gps.status === 'searching' || gps.status === 'locked') return;
    gps.error = '';
    gps.lastValidFix = null;
    gps.glitchCount = 0;
    gps.lastAlt = null;
    gps.recentPoints = [];
    gps.status = 'searching';
    updateCardioGpsDOM();
    const n = getNative();
    if (n && typeof n.startGps === 'function') {
      n.startGps();
      return;
    }
    if ('geolocation' in navigator) {
      try {
        gps.webWatchId = navigator.geolocation.watchPosition(
          (pos) => {
            const c = pos.coords;
            onGpsFix({
              lat: c.latitude,
              lon: c.longitude,
              acc: Number.isFinite(c.accuracy) ? c.accuracy : 999,
              hasSpeed: Number.isFinite(c.speed) && c.speed >= 0,
              speed: Number.isFinite(c.speed) && c.speed >= 0 ? c.speed : 0,
              hasAlt: Number.isFinite(c.altitude),
              alt: Number.isFinite(c.altitude) ? c.altitude : 0,
              ts: pos.timestamp || Date.now()
            });
          },
          (err) => {
            gps.status = 'error';
            gps.error = err.code === 1 ? 'Location permission denied.' : 'GPS signal unavailable.';
            updateCardioGpsDOM();
          },
          { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 }
        );
      } catch {
        gps.status = 'error';
        gps.error = 'Could not start GPS.';
        updateCardioGpsDOM();
      }
      return;
    }
    gps.status = 'error';
    gps.error = 'GPS not supported on this device.';
    updateCardioGpsDOM();
  }

  function stopGpsTracking() {
    const n = getNative();
    if (n && typeof n.stopGps === 'function') {
      try { n.stopGps(); } catch {}
    }
    if (gps.webWatchId !== null && 'geolocation' in navigator) {
      try { navigator.geolocation.clearWatch(gps.webWatchId); } catch {}
      gps.webWatchId = null;
    }
    gps.status = 'off';
    gps.accuracy = null;
    gps.currentPaceSec = null;
    gps.lastValidFix = null;
    gps.glitchCount = 0;
    gps.lastAlt = null;
    gps.recentPoints = [];
    updateCardioGpsDOM();
  }

  function onGpsFix(fix) {
    if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) return;
    const acc = Number.isFinite(fix.acc) ? fix.acc : 999;
    gps.accuracy = Math.round(acc);
    gps.error = '';

    // Reject inaccurate points (> 25m) so indoor/urban bounce doesn't inflate distance
    if (acc > 25) {
      if (gps.status !== 'locked') gps.status = 'searching';
      updateCardioGpsDOM();
      return;
    }
    gps.status = 'locked';

    const ts = fix.ts || Date.now();
    if (!cardio.running) {
      if (cardio.autoPaused) {
        const resumeDist = gps.lastValidFix ? haversineM(gps.lastValidFix.lat, gps.lastValidFix.lon, fix.lat, fix.lon) : 0;
        if (resumeDist >= 4 || (fix.hasSpeed && fix.speed >= 0.8)) {
          gps.lastValidFix = { lat: fix.lat, lon: fix.lon, ts };
          resumeFromCardioAutoPause();
        }
        return;
      }
      gps.lastValidFix = null;
      updateCardioGpsDOM();
      return;
    }

    if (!gps.lastValidFix) {
      gps.lastValidFix = { lat: fix.lat, lon: fix.lon, ts };
      if (fix.hasAlt && acc <= 15) gps.lastAlt = fix.alt;
      updateCardioGpsDOM();
      return;
    }

    const dM = haversineM(gps.lastValidFix.lat, gps.lastValidFix.lon, fix.lat, fix.lon);
    const dtSec = Math.max(0.2, (ts - gps.lastValidFix.ts) / 1000);
    const impliedSpeed = dM / dtSec;

    // Reject impossible GPS teleport spikes (> 7.5 m/s = 27 km/h)
    if (impliedSpeed > 7.5) {
      gps.glitchCount++;
      if (gps.glitchCount >= 3) {
        gps.lastValidFix = { lat: fix.lat, lon: fix.lon, ts };
        gps.glitchCount = 0;
      }
      updateCardioGpsDOM();
      return;
    }
    gps.glitchCount = 0;

    // Anti-drift threshold when stationary
    const minStep = (fix.hasSpeed && fix.speed >= 0.6) ? 2.0 : Math.max(3.0, acc * 0.45);
    if (dM >= minStep) {
      gps.lastMovedAt = Date.now();
      gps.lastValidFix = { lat: fix.lat, lon: fix.lon, ts };
      hrStats.distM += dM;

      const seg = cardio.segs[cardio.idx];
      const segRec = ensureSegStat(cardio.idx);
      if (segRec) segRec.distM += dM;

      if (seg && seg.phase === 'jog') {
        hrStats.jogDistM += dM;
        hrStats.jogMoveSamples.push({
          distM: dM,
          sec: Math.min(dtSec, 5),
          hr: (hr.bpm && !hr.stale) ? hr.bpm : null
        });
      } else if (seg && seg.phase === 'walk') {
        hrStats.walkDistM += dM;
      }

      // Minute bucket distance
      const mIdx = Math.floor(hrStats.activeSec / 60);
      const bucket = ensureMinBucket(mIdx, seg ? seg.phase : 'jog');
      bucket.distM += dM;

      // Smoothed elevation gain (3m hysteresis)
      if (fix.hasAlt && acc <= 15) {
        if (gps.lastAlt === null) {
          gps.lastAlt = fix.alt;
        } else {
          const dAlt = fix.alt - gps.lastAlt;
          if (dAlt >= 3.0 && dAlt <= 25.0) {
            hrStats.elevGainM += dAlt;
            hrStats.curKmElevGainM += dAlt;
            gps.lastAlt = fix.alt;
          } else if (dAlt <= -3.0) {
            gps.lastAlt = fix.alt;
          }
        }
      }

      // Per-kilometer split capture
      const kmDist = hrStats.distM - hrStats.curKmStartDistM;
      if (kmDist >= 1000) {
        const splitSec = Math.max(1, Math.round(hrStats.activeSec - hrStats.curKmStartSec));
        const split = {
          km: hrStats.kmSplits.length + 1,
          distM: Math.round(kmDist),
          sec: splitSec,
          paceSecPerKm: Math.round((splitSec * 1000) / kmDist),
          avgHr: hrStats.curKmHrCount ? Math.round(hrStats.curKmHrSum / hrStats.curKmHrCount) : null,
          maxHr: hrStats.curKmHrCount ? hrStats.curKmHrMax : null,
          pctInZ2: hrStats.curKmHrCount ? Math.round((hrStats.curKmInZ2Count / hrStats.curKmHrCount) * 100) : null,
          elevGainM: Math.round(hrStats.curKmElevGainM)
        };
        hrStats.kmSplits.push(split);
        hrStats.curKmStartDistM = hrStats.distM;
        hrStats.curKmStartSec = hrStats.activeSec;
        hrStats.curKmHrSum = 0;
        hrStats.curKmHrCount = 0;
        hrStats.curKmHrMax = 0;
        hrStats.curKmInZ2Count = 0;
        hrStats.curKmElevGainM = 0;
        if (state.settings.voice && state.settings.kmVoiceSummary && cardio.running && cardio.remaining > 5 && !isNativeBg()) {
          const hrSpoken = split.avgHr !== null
            ? ` Heart rate ${split.avgHr}, ${classifyHr(split.avgHr).key === 'in' ? 'in Zone 2' : classifyHr(split.avgHr).key === 'below' ? 'below Zone 2' : 'above Zone 2'}.`
            : '';
          speak(`Kilometer ${split.km}. Pace ${formatSpokenPace(split.paceSecPerKm)}.${hrSpoken}`);
        }
      }

      // Rolling 15s pace
      gps.recentPoints.push({ ts, dM });
      const cutoff = ts - 15000;
      while (gps.recentPoints.length > 1 && gps.recentPoints[0].ts < cutoff) {
        gps.recentPoints.shift();
      }
      const winDist = gps.recentPoints.reduce((a, p) => a + p.dM, 0);
      const winSec = gps.recentPoints.length >= 2 ? (ts - gps.recentPoints[0].ts) / 1000 : dtSec;
      if (winDist >= 15 && winSec >= 4) {
        const pace = Math.round((winSec * 1000) / winDist);
        gps.currentPaceSec = (pace >= 180 && pace <= 1500) ? pace : null;
      } else if (fix.hasSpeed && fix.speed >= 0.7) {
        const pace = Math.round(1000 / fix.speed);
        gps.currentPaceSec = (pace >= 180 && pace <= 1500) ? pace : null;
      }
    } else if (fix.hasSpeed && fix.speed < 0.4) {
      gps.currentPaceSec = null;
    }

    updateCardioGpsDOM();
  }

  window.__sfGpsEvent = (ev) => {
    if (!ev || !ev.type) return;
    if (ev.type === 'started') {
      gps.status = 'searching';
      gps.error = '';
      updateCardioGpsDOM();
    } else if (ev.type === 'stopped') {
      gps.status = 'off';
      gps.accuracy = null;
      updateCardioGpsDOM();
    } else if (ev.type === 'fix') {
      onGpsFix(ev);
    } else if (ev.type === 'error') {
      gps.status = 'error';
      gps.error = ev.message || 'GPS unavailable.';
      toast(gps.error);
      updateCardioGpsDOM();
    }
  };

  function updateCardioGpsDOM() {
    if (state.activeTab !== 'cardio') return;
    const bar = document.getElementById('cardioGpsBar');
    if (!bar) return;

    const distKm = (hrStats.distM / 1000).toFixed(2);
    const avgPace = (hrStats.distM >= 80 && hrStats.activeSec >= 10)
      ? fmtPace((hrStats.activeSec * 1000) / hrStats.distM)
      : '';
    const livePace = gps.currentPaceSec ? fmtPace(gps.currentPaceSec) : avgPace;

    bar.className = `gps-live-bar ${gps.status === 'locked' ? 'locked' : ''}`;

    if (gps.status === 'locked') {
      bar.innerHTML = `
        <div class="gps-metrics">
          <span class="gps-dist">${distKm} <span class="small muted">km</span></span>
          <span class="gps-pace">${livePace || '--:--/km'}</span>
          ${hrStats.elevGainM >= 5 ? `<span class="small muted">↗ ${Math.round(hrStats.elevGainM)}m</span>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="badge teal">🛰️ ±${gps.accuracy}m</span>
          <button class="btn ghost sm" id="gpsToggleBtn" style="padding:4px 8px;min-height:28px;font-size:11px;">Off</button>
        </div>
      `;
    } else if (gps.status === 'searching') {
      bar.innerHTML = `
        <div class="small" style="color:var(--sky);font-weight:700;">🛰️ Locking GPS${gps.accuracy ? ` (±${gps.accuracy}m)` : '...'} · ${distKm} km</div>
        <button class="btn ghost sm" id="gpsToggleBtn" style="padding:4px 8px;min-height:28px;font-size:11px;">Stop</button>
      `;
    } else {
      bar.innerHTML = `
        <div style="min-width:0;">
          <div style="font-size:12.5px;font-weight:700;">🛰️ GPS Distance ${hrStats.distM >= 10 ? `· ${distKm} km` : ''}</div>
          <div class="small muted">${gps.error ? esc(gps.error) : (state.settings.gpsTracking ? 'Auto-starts on Start (or pre-lock now)' : 'Auto GPS is off')}</div>
        </div>
        <button class="btn secondary sm" id="gpsToggleBtn" style="min-height:30px;">Lock GPS</button>
      `;
    }

    const tBtn = bar.querySelector('#gpsToggleBtn');
    if (tBtn) {
      tBtn.addEventListener('click', () => {
        if (gps.status === 'locked' || gps.status === 'searching') stopGpsTracking();
        else startGpsTracking();
      });
    }
  }

  function ensureSegStat(idx) {
    const seg = cardio.segs[idx];
    if (!seg) return null;
    if (!hrStats.segStats[idx]) {
      hrStats.segStats[idx] = {
        idx,
        phase: seg.phase,
        label: seg.label,
        plannedSec: seg.duration,
        elapsedSec: 0,
        distM: 0,
        samples: 0,
        sum: 0,
        min: 0,
        max: 0,
        startBpm: 0,
        endBpm: 0
      };
    }
    return hrStats.segStats[idx];
  }

  function flushCardioClock() {
    if (!hrStats.lastTickAt) return;
    const now = Date.now();
    const dt = Math.max(0, Math.min(5, (now - hrStats.lastTickAt) / 1000));
    hrStats.activeSec += dt;
    const segRec = ensureSegStat(cardio.idx);
    if (segRec) segRec.elapsedSec += dt;
    hrStats.lastTickAt = now;
  }

  function getHrSummaryObject() {
    if (hrStats.samples < 5) return null;
    const avg = Math.round(hrStats.sum / hrStats.samples);
    const pctIn = hrStats.totalSec > 0 ? Math.round((hrStats.inZoneSec / hrStats.totalSec) * 100) : 0;
    return {
      avg,
      min: hrStats.min,
      max: hrStats.max,
      pctInZone: pctIn,
      samples: hrStats.samples
    };
  }

  function buildRunDataObject(completedFull = false) {
    flushCardioClock();
    const z2 = calcZone2();
    const plannedSec = cardio.segs.reduce((a, s) => a + s.duration, 0);
    const actualSec = Math.round(hrStats.activeSec);
    const segList = Object.keys(hrStats.segStats)
      .map(k => hrStats.segStats[k])
      .sort((a, b) => a.idx - b.idx);

    let hrBlock = null;
    if (hrStats.samples >= 5) {
      const tSec = Math.max(1, hrStats.totalSec);
      const pctBelow = Math.round((hrStats.belowZoneSec / tSec) * 100);
      const pctIn = Math.round((hrStats.inZoneSec / tSec) * 100);
      const pctAbove = Math.round((hrStats.aboveZoneSec / tSec) * 100);
      const pctTooHigh = Math.round((hrStats.tooHighSec / tSec) * 100);

      const jList = hrStats.jogBpmList;
      let jogAvg = null, jogMin = null, jogMax = null, jogPctIn = null, jogPctAbove = null;
      let jogFirstHalfAvg = null, jogSecondHalfAvg = null, cardiacDriftBpm = null;
      if (jList.length >= 5) {
        let jSum = 0, jMin = jList[0], jMax = jList[0];
        for (let i = 0; i < jList.length; i++) {
          const v = jList[i];
          jSum += v;
          if (v < jMin) jMin = v;
          if (v > jMax) jMax = v;
        }
        jogAvg = Math.round(jSum / jList.length);
        jogMin = jMin;
        jogMax = jMax;
        if (hrStats.jogSec > 0) {
          jogPctIn = Math.round((hrStats.jogInZoneSec / hrStats.jogSec) * 100);
          jogPctAbove = Math.round((hrStats.jogAboveSec / hrStats.jogSec) * 100);
        }
        if (jList.length >= 10) {
          const mid = Math.floor(jList.length / 2);
          let s1 = 0, s2 = 0;
          for (let i = 0; i < mid; i++) s1 += jList[i];
          for (let i = mid; i < jList.length; i++) s2 += jList[i];
          jogFirstHalfAvg = Math.round(s1 / mid);
          jogSecondHalfAvg = Math.round(s2 / (jList.length - mid));
          cardiacDriftBpm = jogSecondHalfAvg - jogFirstHalfAvg;
        }
      }

      const walkAvg = hrStats.walkSamples >= 3 ? Math.round(hrStats.walkSum / hrStats.walkSamples) : null;
      const walkDrops = [];
      let cooldownDropBpm = null;
      for (let i = 0; i < segList.length; i++) {
        const cur = segList[i];
        if (cur.phase === 'walk' && cur.samples >= 3 && cur.endBpm > 0) {
          const prev = hrStats.segStats[cur.idx - 1];
          if (prev && prev.phase === 'jog' && prev.endBpm > 0) {
            walkDrops.push(prev.endBpm - cur.endBpm);
          }
        }
        if (cur.phase === 'cooldown' && cur.samples >= 5 && cur.startBpm > 0 && cur.endBpm > 0) {
          cooldownDropBpm = cur.startBpm - cur.endBpm;
        }
      }
      const avgWalkDropBpm = walkDrops.length
        ? Math.round(walkDrops.reduce((a, b) => a + b, 0) / walkDrops.length)
        : null;

      hrBlock = {
        avg: Math.round(hrStats.sum / hrStats.samples),
        min: hrStats.min,
        max: hrStats.max,
        samples: hrStats.samples,
        pctBelow,
        pctIn,
        pctAbove,
        pctTooHigh,
        highAlerts: hrStats.highAlerts,
        jogAvg,
        jogMin,
        jogMax,
        jogSamples: jList.length,
        jogPctIn,
        jogPctAbove,
        jogFirstHalfAvg,
        jogSecondHalfAvg,
        cardiacDriftBpm,
        walkAvg,
        avgWalkDropBpm,
        cooldownDropBpm
      };
    }

    const intervals = segList
      .filter(s => s.elapsedSec >= 5 || s.samples > 0 || s.distM >= 10)
      .map(s => {
        const dM = Math.round(s.distM || 0);
        const sec = Math.round(s.elapsedSec);
        return {
          phase: s.phase,
          label: s.label,
          sec,
          distM: dM > 0 ? dM : null,
          pace: (dM >= 25 && sec >= 5) ? Math.round((sec * 1000) / dM) : null,
          avg: s.samples ? Math.round(s.sum / s.samples) : null,
          max: s.samples ? s.max : null,
          end: s.samples ? s.endBpm : null
        };
      });

    // GPS distance, jog pace, aerobic decoupling & per-km splits
    const distKm = hrStats.distM >= 50 ? Math.round((hrStats.distM / 1000) * 100) / 100 : null;
    const avgPaceSecPerKm = (distKm && actualSec > 0) ? Math.round(actualSec / distKm) : null;
    const jogDistanceKm = hrStats.jogDistM >= 50 ? Math.round((hrStats.jogDistM / 1000) * 100) / 100 : null;
    const jogTotalSec = segList.filter(s => s.phase === 'jog').reduce((a, s) => a + s.elapsedSec, 0);
    const jogPaceSecPerKm = (hrStats.jogDistM >= 50 && jogTotalSec >= 10)
      ? Math.round((jogTotalSec * 1000) / hrStats.jogDistM)
      : null;
    const walkDistanceKm = hrStats.walkDistM >= 50 ? Math.round((hrStats.walkDistM / 1000) * 100) / 100 : null;
    const elevGainM = hrStats.elevGainM >= 3 ? Math.round(hrStats.elevGainM) : 0;

    // Aerobic Decoupling (1st-half vs 2nd-half Pace:HR efficiency during jogs)
    let decouplingPct = null;
    const validMoves = hrStats.jogMoveSamples.filter(m => m.hr > 0 && m.sec > 0 && m.distM > 0);
    if (validMoves.length >= 12) {
      const mid = Math.floor(validMoves.length / 2);
      let d1 = 0, t1 = 0, h1 = 0, d2 = 0, t2 = 0, h2 = 0;
      for (let i = 0; i < mid; i++) { d1 += validMoves[i].distM; t1 += validMoves[i].sec; h1 += validMoves[i].hr; }
      for (let i = mid; i < validMoves.length; i++) { d2 += validMoves[i].distM; t2 += validMoves[i].sec; h2 += validMoves[i].hr; }
      const sp1 = t1 > 0 ? d1 / t1 : 0;
      const sp2 = t2 > 0 ? d2 / t2 : 0;
      const hr1 = h1 / mid;
      const hr2 = h2 / (validMoves.length - mid);
      const eff1 = hr1 > 0 ? sp1 / hr1 : 0;
      const eff2 = hr2 > 0 ? sp2 / hr2 : 0;
      if (eff1 > 0 && eff2 > 0) {
        decouplingPct = Math.round(((eff1 - eff2) / eff1) * 1000) / 10;
      }
    }

    const kmSplits = hrStats.kmSplits.slice();
    const remDist = hrStats.distM - hrStats.curKmStartDistM;
    const remSec = Math.round(hrStats.activeSec - hrStats.curKmStartSec);
    if (remDist >= 200 && remSec >= 10) {
      kmSplits.push({
        km: kmSplits.length + 1,
        partial: true,
        distM: Math.round(remDist),
        sec: remSec,
        paceSecPerKm: Math.round((remSec * 1000) / remDist),
        avgHr: hrStats.curKmHrCount ? Math.round(hrStats.curKmHrSum / hrStats.curKmHrCount) : null,
        maxHr: hrStats.curKmHrCount ? hrStats.curKmHrMax : null,
        pctInZ2: hrStats.curKmHrCount ? Math.round((hrStats.curKmInZ2Count / hrStats.curKmHrCount) * 100) : null,
        elevGainM: Math.round(hrStats.curKmElevGainM)
      });
    }

    const timeline = Object.keys(hrStats.minBuckets)
      .map(Number)
      .sort((a, b) => a - b)
      .map(m => {
        const b = hrStats.minBuckets[m];
        return {
          m: m + 1,
          ph: b.ph,
          d: Math.round(b.distM),
          hr: b.hrCount ? Math.round(b.hrSum / b.hrCount) : null,
          max: b.hrCount ? b.hrMax : null
        };
      });

    return {
      actualSec,
      plannedSec,
      completedFull: !!completedFull,
      distanceKm: distKm,
      gpsDistanceKm: distKm,
      avgPaceSecPerKm,
      jogDistanceKm,
      jogPaceSecPerKm,
      walkDistanceKm,
      elevGainM,
      decouplingPct,
      rpe: null,
      targetZ2: {
        low: z2.low,
        high: z2.high,
        rhr: Number(state.settings.restingHR) || 0,
        age: Number(state.settings.age) || DATA.profile.defaultAge
      },
      hr: hrBlock,
      kmSplits,
      intervals,
      timeline
    };
  }

  function fmtPace(secPerKm) {
    if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '';
    const m = Math.floor(secPerKm / 60);
    const s = Math.round(secPerKm % 60);
    if (s === 60) return `${m + 1}:00/km`;
    return `${m}:${String(s).padStart(2, '0')}/km`;
  }

  function formatRunReport(h) {
    const dt = new Date(h.dateISO).toLocaleString('en-SG', { dateStyle: 'medium', timeStyle: 'short' });
    const lines = [];
    lines.push(`SpineFit Run Report — ${dt}`);
    lines.push(`Plan: ${h.title || h.ref || 'Zone 2'}`);
    const rd = h.runData;
    if (rd) {
      const durBits = [`Duration: ${fmtTime(rd.actualSec)} / ${fmtTime(rd.plannedSec)}${rd.completedFull ? ' (Completed)' : ' (Logged early)'}`];
      if (rd.distanceKm) {
        const pace = rd.avgPaceSecPerKm ? ` (${fmtPace(rd.avgPaceSecPerKm)})` : '';
        durBits.push(`Distance: ${rd.distanceKm} km${pace}`);
      }
      if (rd.elevGainM >= 5) durBits.push(`Elev Gain: +${rd.elevGainM}m`);
      if (rd.rpe) durBits.push(`Effort: ${rd.rpe}/10`);
      lines.push(durBits.join(' | '));
      if (rd.jogDistanceKm || rd.walkDistanceKm || rd.decouplingPct !== null) {
        const splitBits = [];
        if (rd.jogDistanceKm) splitBits.push(`Jog: ${rd.jogDistanceKm} km${rd.jogPaceSecPerKm ? ` @ ${fmtPace(rd.jogPaceSecPerKm)}` : ''}`);
        if (rd.walkDistanceKm) splitBits.push(`Walk: ${rd.walkDistanceKm} km`);
        if (rd.decouplingPct !== null && rd.decouplingPct !== undefined) {
          const sign = rd.decouplingPct >= 0 ? '+' : '';
          splitBits.push(`Aerobic Decoupling: ${sign}${rd.decouplingPct}%`);
        }
        if (splitBits.length) lines.push(splitBits.join(' | '));
      }
    } else if (h.summary) {
      lines.push(`Summary: ${h.summary}`);
    }
    lines.push(`Spine Check-In: ${(h.traffic || 'green').toUpperCase()}${h.note ? ` — Note: ${h.note}` : ''}`);
    if (h.nextDayCheckIn) {
      lines.push(`24h Next-Morning Spine Check-In: ${h.nextDayCheckIn.traffic.toUpperCase()}`);
    }
    if (rd && rd.targetZ2) {
      lines.push(`Target Z2: ${rd.targetZ2.low}–${rd.targetZ2.high} bpm (RHR ${rd.targetZ2.rhr || '—'}, Age ${rd.targetZ2.age})`);
    }
    if (rd && rd.hr) {
      const x = rd.hr;
      lines.push(`Overall HR: Avg ${x.avg} · Min ${x.min} · Max ${x.max} bpm | Zones: Below ${x.pctBelow}% · In Z2 ${x.pctIn}% · Above ${x.pctAbove}% · Too High ${x.pctTooHigh}% | High Alerts: ${x.highAlerts}`);
      if (x.jogAvg !== null) {
        let jLine = `Jog HR: Avg ${x.jogAvg} · Max ${x.jogMax} bpm`;
        if (x.jogPctIn !== null) jLine += ` (In Z2 ${x.jogPctIn}%, Above ${x.jogPctAbove}%)`;
        if (x.cardiacDriftBpm !== null) {
          const sign = x.cardiacDriftBpm >= 0 ? '+' : '';
          jLine += ` | Drift (1st→2nd half): ${x.jogFirstHalfAvg} → ${x.jogSecondHalfAvg} (${sign}${x.cardiacDriftBpm} bpm)`;
        }
        lines.push(jLine);
      }
      const recBits = [];
      if (x.walkAvg !== null) {
        recBits.push(`Walk avg ${x.walkAvg} bpm${x.avgWalkDropBpm !== null ? ` (avg drop ${x.avgWalkDropBpm >= 0 ? '-' : '+'}${Math.abs(x.avgWalkDropBpm)} bpm)` : ''}`);
      }
      if (x.cooldownDropBpm !== null) {
        recBits.push(`Cool-down drop ${x.cooldownDropBpm >= 0 ? '-' : '+'}${Math.abs(x.cooldownDropBpm)} bpm`);
      }
      if (recBits.length) lines.push(`Recovery: ${recBits.join(' · ')}`);
    } else if (h.hrSummary) {
      lines.push(`Overall HR: Avg ${h.hrSummary.avg} · Min ${h.hrSummary.min} · Max ${h.hrSummary.max} bpm · ${h.hrSummary.pctInZone}% in Z2`);
    }
    if (rd && Array.isArray(rd.kmSplits) && rd.kmSplits.length) {
      lines.push('Km Splits:');
      rd.kmSplits.forEach(sp => {
        const lbl = sp.partial ? `Km ${sp.km} (${sp.distM}m)` : `Km ${sp.km}`;
        const hrPart = sp.avgHr !== null ? ` · HR ${sp.avgHr}/${sp.maxHr} (Z2 ${sp.pctInZ2}%)` : '';
        const elPart = sp.elevGainM >= 3 ? ` · +${sp.elevGainM}m` : '';
        lines.push(`- ${lbl}: ${fmtPace(sp.paceSecPerKm)} (${fmtTime(sp.sec)})${hrPart}${elPart}`);
      });
    }
    if (rd && Array.isArray(rd.intervals) && rd.intervals.length) {
      lines.push('Intervals:');
      rd.intervals.forEach(iv => {
        const distPart = iv.distM ? `, ${iv.distM}m${iv.pace ? ` @ ${fmtPace(iv.pace)}` : ''}` : '';
        const hrPart = iv.avg !== null ? `avg ${iv.avg} (max ${iv.max}${iv.end ? `, end ${iv.end}` : ''})` : 'no HR';
        lines.push(`- ${iv.label} (${fmtTime(iv.sec)}${distPart}): ${hrPart}`);
      });
    }
    if (rd && Array.isArray(rd.timeline) && rd.timeline.length >= 3) {
      const trend = rd.timeline.map(t => `${t.m}m(${t.ph}):${t.d}m/${t.hr ?? '-'}bpm`).join(' ');
      lines.push(`1-Min Trend: ${trend}`);
    }
    return lines.join('\n');
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  function formatHrSummary() {
    const s = getHrSummaryObject();
    if (!s) return '';
    return `Avg ${s.avg} · Max ${s.max} bpm · ${s.pctInZone}% in Z2`;
  }

  function classifyHr(bpm) {
    const z2 = calcZone2();
    if (bpm < z2.low) return { key: 'below', label: 'BELOW Z2', badge: 'sky', z2 };
    if (bpm <= z2.high) return { key: 'in', label: 'IN ZONE 2 ✓', badge: 'green', z2 };
    if (bpm <= z2.high + 8) return { key: 'high', label: 'ABOVE Z2', badge: 'yellow', z2 };
    return { key: 'too_high', label: 'TOO HIGH', badge: 'red', z2 };
  }

  function startHrStaleTimer() {
    stopHrStaleTimer();
    hr.staleTimerId = setInterval(() => {
      if (hr.status !== 'connected') return;
      const nowStale = hr.lastReadingAt > 0 && (Date.now() - hr.lastReadingAt > 6000);
      if (nowStale !== hr.stale) {
        hr.stale = nowStale;
        updateCardioHrDOM();
      }
    }, 2000);
  }

  function stopHrStaleTimer() {
    if (hr.staleTimerId) {
      clearInterval(hr.staleTimerId);
      hr.staleTimerId = null;
    }
  }

  function evaluateHrVoiceAlert(bpm) {
    if (isNativeBg()) return;
    if (!state.settings.hrVoiceAlerts || !state.settings.voice || !cardio.running) return;
    const seg = cardio.segs[cardio.idx];
    if (!seg || seg.phase === 'warmup' || seg.phase === 'cooldown') return;
    if (cardio.remaining <= 5) return;
    const now = Date.now();
    if (now - hr.lastSegSwitchAt < 8000) return;

    const z2 = calcZone2();
    if (bpm > z2.high) {
      hr.inZoneSinceAt = 0;
      if (!hr.highSinceAt) hr.highSinceAt = now;
      if (now - hr.highSinceAt >= 12000 && now - hr.lastAlertAt >= 45000) {
        const msg = bpm > z2.high + 8
          ? `Heart rate ${bpm}. Too high for Zone 2.`
          : `Heart rate ${bpm}. Slightly above Zone 2.`;
        playCue('tick');
        speak(msg);
        hrStats.highAlerts++;
        hr.lastAlertAt = now;
        hr.alertedHigh = true;
      }
    } else if (bpm <= z2.high - 2) {
      hr.highSinceAt = 0;
      if (hr.alertedHigh) {
        if (!hr.inZoneSinceAt) hr.inZoneSinceAt = now;
        if (now - hr.inZoneSinceAt >= 5000) {
          speak(`Back in Zone 2. ${bpm} beats per minute.`);
          hr.alertedHigh = false;
          hr.inZoneSinceAt = 0;
        }
      }
    }
  }

  function onHrReading(bpm, contact = true) {
    const val = Number(bpm);
    if (!Number.isFinite(val) || val <= 25 || val >= 245) return;
    const rounded = Math.round(val);
    const now = Date.now();
    hr.bpm = rounded;
    hr.contact = !!contact;
    hr.lastReadingAt = now;
    hr.stale = false;

    if (cardio.running) {
      hrStats.samples++;
      hrStats.sum += rounded;
      hrStats.min = hrStats.min ? Math.min(hrStats.min, rounded) : rounded;
      hrStats.max = Math.max(hrStats.max, rounded);
      const seg = cardio.segs[cardio.idx];
      const segRec = ensureSegStat(cardio.idx);
      if (segRec) {
        segRec.samples++;
        segRec.sum += rounded;
        segRec.min = segRec.min ? Math.min(segRec.min, rounded) : rounded;
        segRec.max = Math.max(segRec.max, rounded);
        if (!segRec.startBpm) segRec.startBpm = rounded;
        segRec.endBpm = rounded;
      }
      const z = classifyHr(rounded);
      let dt = 0;
      if (hrStats.lastSampleAt > 0) {
        dt = Math.min(3.0, Math.max(0.5, (now - hrStats.lastSampleAt) / 1000));
        hrStats.totalSec += dt;
        if (z.key === 'in') hrStats.inZoneSec += dt;
        else if (z.key === 'below') hrStats.belowZoneSec += dt;
        else if (z.key === 'high') hrStats.aboveZoneSec += dt;
        else hrStats.tooHighSec += dt;
      }
      if (seg && seg.phase === 'jog') {
        hrStats.jogBpmList.push(rounded);
        if (dt > 0) {
          hrStats.jogSec += dt;
          if (z.key === 'in') hrStats.jogInZoneSec += dt;
          else if (z.key === 'high' || z.key === 'too_high') hrStats.jogAboveSec += dt;
        }
      } else if (seg && seg.phase === 'walk') {
        hrStats.walkSamples++;
        hrStats.walkSum += rounded;
      }
      // Update current-km split HR & 1-minute bucket HR
      hrStats.curKmHrSum += rounded;
      hrStats.curKmHrCount++;
      if (rounded > hrStats.curKmHrMax) hrStats.curKmHrMax = rounded;
      if (z.key === 'in') hrStats.curKmInZ2Count++;
      const mIdx = Math.floor(hrStats.activeSec / 60);
      const bucket = ensureMinBucket(mIdx, seg ? seg.phase : 'jog');
      bucket.hrSum += rounded;
      bucket.hrCount++;
      if (rounded > bucket.hrMax) bucket.hrMax = rounded;

      hrStats.lastSampleAt = now;
      evaluateHrVoiceAlert(rounded);
    } else {
      hrStats.lastSampleAt = 0;
    }

    updateCardioHrDOM();
  }

  function renderHrModalDOM() {
    const modal = document.getElementById('hrModal');
    if (!modal || modal.classList.contains('hidden')) return;
    const statusEl = document.getElementById('hrModalStatus');
    const errEl = document.getElementById('hrModalError');
    const savedEl = document.getElementById('hrSavedSlot');
    const listEl = document.getElementById('hrDeviceList');
    const rescanBtn = document.getElementById('hrRescanBtn');

    if (hr.status === 'connecting') statusEl.textContent = `Connecting to ${hr.deviceName || 'sensor'}...`;
    else if (hr.status === 'reconnecting') statusEl.textContent = `Reconnecting to ${hr.deviceName || 'sensor'}...`;
    else if (hr.scanning) statusEl.textContent = 'Scanning nearby Bluetooth sensors...';
    else statusEl.textContent = 'Scan paused';

    if (rescanBtn) {
      rescanBtn.disabled = hr.scanning;
      rescanBtn.textContent = hr.scanning ? 'Scanning...' : '↻ Scan';
    }

    if (hr.error) {
      errEl.textContent = hr.error;
      errEl.classList.remove('hidden');
    } else {
      errEl.classList.add('hidden');
    }

    const last = state.settings.lastHrDevice;
    if (last && last.address) {
      const suffix = last.address.slice(-5);
      savedEl.innerHTML = `
        <button class="hr-dev-btn live" data-hr-addr="${esc(last.address)}" data-hr-name="${esc(last.name || 'Garmin / HR Sensor')}">
          <div>
            <div class="hr-dev-name">Last Used: ${esc(last.name || 'HR Sensor')}</div>
            <div class="hr-dev-meta">${esc(suffix)} · Tap to quick-connect</div>
          </div>
          <span class="badge teal">SAVED</span>
        </button>
      `;
    } else {
      savedEl.innerHTML = '';
    }

    const all = Array.from(hr.devices.values());
    const shown = all
      .filter(d => hr.showAllBle || d.hasHrService || d.bonded || /garmin|forerunner|fr\s*70|hrm|polar|wahoo|coros|suunto|watch|hr/i.test(d.name || ''))
      .sort((a, b) => {
        if (a.hasHrService !== b.hasHrService) return a.hasHrService ? -1 : 1;
        if (a.bonded !== b.bonded) return a.bonded ? -1 : 1;
        return (b.rssi || -999) - (a.rssi || -999);
      });

    if (shown.length === 0) {
      listEl.innerHTML = `<p class="muted" style="padding:10px 2px;">${
        hr.scanning
          ? 'Looking for Garmin / BLE Heart Rate sensors... Make sure Broadcast Heart Rate is active on your watch.'
          : 'No matching sensors found yet. Start Broadcast Heart Rate on your watch, then tap ↻ Scan (or toggle "Show all named Bluetooth devices").'
      }</p>`;
    } else {
      listEl.innerHTML = shown.map(d => {
        const suffix = (d.address || '').slice(-5);
        const rssiText = d.rssi ? ` · ${d.rssi} dBm` : '';
        const badge = d.hasHrService
          ? `<span class="badge green">LIVE HR</span>`
          : d.bonded ? `<span class="badge sky">PAIRED</span>` : `<span class="badge teal">BLE</span>`;
        return `
          <button class="hr-dev-btn ${d.hasHrService ? 'live' : ''}" data-hr-addr="${esc(d.address)}" data-hr-name="${esc(d.name || 'HR Sensor')}">
            <div style="min-width:0;flex:1;">
              <div class="hr-dev-name">${esc(d.name || 'HR Sensor')}</div>
              <div class="hr-dev-meta">${esc(suffix)}${esc(rssiText)}</div>
            </div>
            ${badge}
          </button>
        `;
      }).join('');
    }

    const bindConnect = (root) => {
      root.querySelectorAll('[data-hr-addr]').forEach(btn => {
        btn.addEventListener('click', () => {
          const addr = btn.dataset.hrAddr;
          const name = btn.dataset.hrName || 'HR Sensor';
          const n = getNative();
          if (n && typeof n.connectHrDevice === 'function') {
            hr.deviceAddress = addr;
            hr.deviceName = name;
            hr.error = '';
            hr.status = 'connecting';
            renderHrModalDOM();
            updateCardioHrDOM();
            n.connectHrDevice(addr);
          }
        });
      });
    };
    bindConnect(savedEl);
    bindConnect(listEl);
  }

  function closeHrModal() {
    const n = getNative();
    if (n && typeof n.stopHrScan === 'function') {
      try { n.stopHrScan(); } catch {}
    }
    hr.scanning = false;
    document.getElementById('hrModal').classList.add('hidden');
  }

  window.__sfHrEvent = (ev) => {
    if (!ev || !ev.type) return;
    if (ev.type === 'scan_started') {
      hr.scanning = true;
      hr.error = '';
      hr.devices.clear();
      renderHrModalDOM();
      updateCardioHrDOM();
    } else if (ev.type === 'scan_stopped') {
      hr.scanning = false;
      renderHrModalDOM();
      updateCardioHrDOM();
    } else if (ev.type === 'device_found') {
      const addr = ev.address || '';
      if (!addr) return;
      const prev = hr.devices.get(addr);
      hr.devices.set(addr, {
        address: addr,
        name: (ev.name && ev.name !== 'HR Sensor') ? ev.name : (prev ? prev.name : (ev.name || 'HR Sensor')),
        rssi: ev.rssi || (prev ? prev.rssi : 0),
        hasHrService: !!(ev.hasHrService || (prev && prev.hasHrService)),
        bonded: !!(ev.bonded || (prev && prev.bonded))
      });
      renderHrModalDOM();
    } else if (ev.type === 'connecting') {
      hr.status = 'connecting';
      hr.deviceAddress = ev.address || hr.deviceAddress;
      hr.deviceName = ev.name || hr.deviceName;
      hr.error = '';
      renderHrModalDOM();
      updateCardioHrDOM();
    } else if (ev.type === 'reconnecting') {
      hr.status = 'reconnecting';
      hr.deviceName = ev.name || hr.deviceName;
      hr.error = '';
      renderHrModalDOM();
      updateCardioHrDOM();
    } else if (ev.type === 'connected') {
      hr.status = 'connected';
      hr.scanning = false;
      hr.deviceAddress = ev.address || hr.deviceAddress;
      hr.deviceName = ev.name || hr.deviceName || 'Garmin / HR Sensor';
      hr.error = '';
      hr.stale = false;
      hr.lastReadingAt = 0;
      if (hr.deviceAddress) {
        state.settings.lastHrDevice = { address: hr.deviceAddress, name: hr.deviceName };
        saveState();
      }
      startHrStaleTimer();
      document.getElementById('hrModal').classList.add('hidden');
      toast(`Connected to ${hr.deviceName}`);
      updateCardioHrDOM();
    } else if (ev.type === 'bpm') {
      onHrReading(ev.bpm, ev.contact !== false);
    } else if (ev.type === 'disconnected') {
      hr.status = 'disconnected';
      hr.bpm = null;
      hr.stale = false;
      hr.lastReadingAt = 0;
      stopHrStaleTimer();
      if (ev.message && ev.message !== 'Heart rate sensor disconnected.') {
        hr.error = ev.message;
        toast(ev.message);
      } else {
        toast('HR sensor disconnected');
      }
      renderHrModalDOM();
      updateCardioHrDOM();
    } else if (ev.type === 'error') {
      hr.error = ev.message || 'Bluetooth error.';
      if (hr.status !== 'connected') hr.status = 'disconnected';
      hr.scanning = false;
      const modal = document.getElementById('hrModal');
      if (modal && !modal.classList.contains('hidden')) {
        renderHrModalDOM();
      } else {
        toast(hr.error);
      }
      updateCardioHrDOM();
    }
  };

  function parseWebHrDataView(dv) {
    if (!dv || dv.byteLength < 2) return null;
    const flags = dv.getUint8(0);
    const is16Bit = (flags & 0x01) !== 0;
    if (is16Bit && dv.byteLength < 3) return null;
    const bpm = is16Bit ? dv.getUint16(1, true) : dv.getUint8(1);
    const contactBits = (flags >> 1) & 0x03;
    return { bpm, contact: contactBits !== 2 };
  }

  async function connectWebBluetoothHr() {
    try {
      hr.status = 'connecting';
      hr.error = '';
      updateCardioHrDOM();
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: ['heart_rate'] }],
        optionalServices: ['heart_rate']
      });
      hr.webDevice = device;
      hr.deviceName = device.name || 'BLE HR Sensor';
      hr.deviceAddress = device.id || '';
      device.addEventListener('gattserverdisconnected', () => {
        hr.status = 'disconnected';
        hr.bpm = null;
        hr.stale = false;
        hr.webChar = null;
        stopHrStaleTimer();
        toast('HR sensor disconnected');
        updateCardioHrDOM();
      });
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService('heart_rate');
      const ch = await service.getCharacteristic('heart_rate_measurement');
      hr.webChar = ch;
      await ch.startNotifications();
      ch.addEventListener('characteristicvaluechanged', (e) => {
        const parsed = parseWebHrDataView(e.target.value);
        if (parsed) onHrReading(parsed.bpm, parsed.contact);
      });
      hr.status = 'connected';
      hr.stale = false;
      hr.lastReadingAt = 0;
      startHrStaleTimer();
      toast(`Connected to ${hr.deviceName}`);
      updateCardioHrDOM();
    } catch (e) {
      hr.status = 'disconnected';
      if (e && e.name !== 'NotFoundError') {
        hr.error = e.message || 'Could not connect to heart rate sensor.';
        toast(hr.error);
      }
      updateCardioHrDOM();
    }
  }

  function openHrConnectFlow() {
    const n = getNative();
    if (n && typeof n.startHrScan === 'function') {
      hr.error = '';
      document.getElementById('hrShowAllBle').checked = hr.showAllBle;
      document.getElementById('hrModal').classList.remove('hidden');
      renderHrModalDOM();
      n.startHrScan();
      return;
    }
    if (navigator.bluetooth && typeof navigator.bluetooth.requestDevice === 'function') {
      connectWebBluetoothHr();
      return;
    }
    toast('Live BLE HR requires the SpineFit Android app or Chrome on Android.');
  }

  function quickReconnectLastHr() {
    const last = state.settings.lastHrDevice;
    const n = getNative();
    if (!last || !last.address || !n || typeof n.connectHrDevice !== 'function') {
      openHrConnectFlow();
      return;
    }
    hr.deviceAddress = last.address;
    hr.deviceName = last.name || 'HR Sensor';
    hr.status = 'connecting';
    hr.error = '';
    updateCardioHrDOM();
    n.connectHrDevice(last.address);
  }

  function disconnectHrSensor() {
    const n = getNative();
    if (n && typeof n.disconnectHr === 'function') {
      try { n.disconnectHr(); } catch {}
    } else if (hr.webDevice && hr.webDevice.gatt && hr.webDevice.gatt.connected) {
      try { hr.webDevice.gatt.disconnect(); } catch {}
    }
    hr.status = 'disconnected';
    hr.bpm = null;
    hr.stale = false;
    hr.lastReadingAt = 0;
    stopHrStaleTimer();
    updateCardioHrDOM();
  }

  function updateCardioHrDOM() {
    if (state.activeTab !== 'cardio') return;
    const bar = document.getElementById('cardioHrBar');
    if (!bar) return;

    const z2 = calcZone2();
    const isNative = !!(getNative() && typeof getNative().startHrScan === 'function');
    const last = state.settings.lastHrDevice;

    if (hr.status === 'connected') {
      const hasBpm = hr.bpm !== null && !hr.stale;
      const cls = hasBpm ? classifyHr(hr.bpm) : null;
      bar.className = `hr-live-bar ${cls ? `zone-${cls.key}` : ''}`;

      const minTick = Math.max(50, z2.low - 25);
      const maxTick = z2.high + 25;
      const span = Math.max(10, maxTick - minTick);
      const belowPct = Math.max(0, Math.min(100, ((z2.low - minTick) / span) * 100));
      const inPct = Math.max(0, Math.min(100 - belowPct, ((z2.high - z2.low) / span) * 100));
      const abovePct = Math.max(0, 100 - belowPct - inPct);
      const markerPct = hasBpm ? Math.max(2, Math.min(98, ((hr.bpm - minTick) / span) * 100)) : 50;

      const badgeHtml = !hasBpm
        ? `<span class="badge sky">${hr.stale ? 'SIGNAL PAUSED' : 'WAITING...'}</span>`
        : (!hr.contact ? `<span class="badge yellow">CHECK FIT</span>` : `<span class="badge ${cls.badge}">${esc(cls.label)}</span>`);

      const summary = formatHrSummary();
      const beatDur = hasBpm ? `${Math.max(0.35, 60 / hr.bpm).toFixed(2)}s` : '1s';

      bar.innerHTML = `
        <div class="hr-bpm-row">
          <div class="hr-bpm-left">
            <span class="hr-heart ${hasBpm ? 'beating' : ''}" style="animation-duration:${beatDur};">❤️</span>
            <span class="hr-bpm-val">${hasBpm ? hr.bpm : '--'}</span>
            <span class="hr-bpm-unit">bpm</span>
          </div>
          <div class="hr-bpm-right">
            ${badgeHtml}
            <button class="btn ghost sm" id="hrDisconnectBtn" style="padding:5px 9px;min-height:30px;font-size:11px;">Disconnect</button>
          </div>
        </div>
        <div class="hr-gauge-wrap">
          <div class="hr-gauge">
            <div class="hr-gauge-seg below" style="width:${belowPct.toFixed(1)}%;"></div>
            <div class="hr-gauge-seg in" style="width:${inPct.toFixed(1)}%;"></div>
            <div class="hr-gauge-seg above" style="width:${abovePct.toFixed(1)}%;"></div>
            ${hasBpm ? `<div class="hr-gauge-marker" style="left:${markerPct.toFixed(1)}%;"></div>` : ''}
          </div>
          <div class="hr-gauge-ticks">
            <span>${minTick}</span>
            <span style="color:var(--green);font-weight:700;">Z2: ${z2.low}–${z2.high}</span>
            <span>${maxTick}</span>
          </div>
        </div>
        <div class="hr-stats-line">
          <span>${esc(hr.deviceName || 'HR Sensor')}</span>
          <span>${summary ? esc(summary) : 'Start timer to record HR stats'}</span>
        </div>
      `;
      const discBtn = bar.querySelector('#hrDisconnectBtn');
      if (discBtn) discBtn.addEventListener('click', disconnectHrSensor);
      return;
    }

    bar.className = 'hr-live-bar';
    if (hr.status === 'connecting' || hr.status === 'reconnecting') {
      bar.innerHTML = `
        <div class="hr-idle-row">
          <div class="small" style="color:var(--sky);font-weight:700;">
            ${hr.status === 'reconnecting' ? `↻ Reconnecting to ${esc(hr.deviceName || 'sensor')}...` : `Connecting to ${esc(hr.deviceName || 'sensor')}...`}
          </div>
          <button class="btn ghost sm" id="hrDisconnectBtn" style="min-height:32px;">Cancel</button>
        </div>
      `;
      const cancelBtn = bar.querySelector('#hrDisconnectBtn');
      if (cancelBtn) cancelBtn.addEventListener('click', disconnectHrSensor);
      return;
    }

    bar.innerHTML = `
      <div class="hr-idle-row">
        <div style="min-width:0;">
          <div style="font-size:13px;font-weight:700;">❤️ Live Garmin / HR Sensor</div>
          <div class="small muted">Target Z2: ${z2.low}–${z2.high} bpm</div>
        </div>
        <div class="hr-idle-btns">
          ${(isNative && last && last.address)
            ? `<button class="btn secondary sm" id="hrQuickReconnectBtn" title="Reconnect ${esc(last.name || 'last sensor')}">↻ ${esc((last.name || 'Saved').split(' ')[0])}</button>`
            : ''}
          <button class="btn primary sm" id="hrConnectBtn">Connect HR</button>
        </div>
      </div>
    `;
    const connBtn = bar.querySelector('#hrConnectBtn');
    if (connBtn) connBtn.addEventListener('click', openHrConnectFlow);
    const qBtn = bar.querySelector('#hrQuickReconnectBtn');
    if (qBtn) qBtn.addEventListener('click', quickReconnectLastHr);
  }

  document.getElementById('hrClose').addEventListener('click', closeHrModal);
  document.getElementById('hrRescanBtn').addEventListener('click', () => {
    const n = getNative();
    if (n && typeof n.startHrScan === 'function') {
      hr.error = '';
      renderHrModalDOM();
      n.startHrScan();
    }
  });
  document.getElementById('hrShowAllBle').addEventListener('change', (e) => {
    hr.showAllBle = e.target.checked;
    renderHrModalDOM();
  });

  function ensureCardioLoaded(planId) {
    if (cardio.planId === planId && cardio.segs.length) return;
    stopCardio();
    const plan = DATA.cardioPlans.find(p => p.id === planId) || DATA.cardioPlans[0];
    cardio.planId = plan.id;
    cardio.segs = plan.segments;
    cardio.idx = 0;
    cardio.remaining = cardio.segs[0].duration;
  }

  function stopCardio() {
    if (cardio.running) flushCardioClock();
    hrStats.lastTickAt = 0;
    gps.lastValidFix = null;
    cardio.running = false;
    cardio.autoPaused = false;
    stopAutoPauseMonitor();
    clearInterval(cardio.intervalId);
    cardio.intervalId = null;
    syncNativeCardioRunner();
    maybeStopNativeWorkoutService();
  }

  function tickCardio() {
    flushCardioClock();
    if (isNativeBg()) return;
    const left = (cardio.endAt - Date.now()) / 1000;
    const cLeft = Math.ceil(left);
    if (cLeft <= 3 && cLeft >= 1 && cLeft !== cardio.lastSpoken) {
      cardio.lastSpoken = cLeft;
      playCue('tick');
    }
    if (left <= 0) {
      if (cardio.idx + 1 < cardio.segs.length) {
        cardio.idx++;
        cardio.remaining = cardio.segs[cardio.idx].duration;
        cardio.endAt = Date.now() + cardio.remaining * 1000;
        cardio.lastSpoken = -1;
        announceCardioSeg(cardio.segs[cardio.idx]);
        syncNativeCardioRunner(true);
        syncNativeWorkoutService('cardio', false, true);
      } else {
        const runData = buildRunDataObject(true);
        stopCardio();
        stopGpsTracking();
        cardio.remaining = 0;
        playCue('done');
        const plan = DATA.cardioPlans.find(p => p.id === cardio.planId);
        speak('Zone 2 session complete. Great work.');
        const hrText = formatHrSummary();
        openFinishModal({
          type: 'cardio',
          ref: plan.id,
          title: `Zone 2 — ${plan.title}`,
          summary: hrText ? `${plan.summary} · ${hrText}` : plan.summary,
          hrSummary: getHrSummaryObject(),
          runData
        });
      }
      updateCardioDOM();
      return;
    }
    cardio.remaining = left;
    syncNativeWorkoutService('cardio', false);
    updateCardioDOM();
  }

  function announceCardioSeg(seg) {
    hr.lastSegSwitchAt = Date.now();
    const mins = seg.duration >= 60 ? `${(seg.duration / 60).toFixed(seg.duration % 60 === 0 ? 0 : 1)} minutes` : `${seg.duration} seconds`;
    if (seg.phase === 'jog') {
      playCue('jog');
      speak(`Easy jog, ${mins}.`);
    } else if (seg.phase === 'walk') {
      playCue('walk');
      speak(`Walk recovery, ${mins}.`);
    } else if (seg.phase === 'cooldown') {
      playCue('walk');
      speak(`Cool down walk, ${mins}.`);
    } else {
      playCue('switch');
      speak(`Warm up walk, ${mins}.`);
    }
  }

  function toggleCardio() {
    ensureAudio();
    updateWakeLock();
    if (!cardio.running) {
      cardio.autoPaused = false;
      if (cardio.idx >= cardio.segs.length) {
        cardio.idx = 0;
        cardio.remaining = cardio.segs[0].duration;
        resetHrStats();
      }
      cardio.running = true;
      const fresh = Math.abs(cardio.remaining - cardio.segs[cardio.idx].duration) < 0.05;
      if (fresh && cardio.idx === 0) resetHrStats();
      if (!hrStats.startedAt) hrStats.startedAt = new Date().toISOString();
      if (state.settings.gpsTracking && (gps.status === 'off' || gps.status === 'error')) {
        startGpsTracking();
      }
      gps.lastMovedAt = Date.now();
      startAutoPauseMonitor();
      hrStats.lastTickAt = Date.now();
      hrStats.lastSampleAt = 0;
      cardio.endAt = Date.now() + cardio.remaining * 1000;
      cardio.lastSpoken = -1;
      if (fresh) announceCardioSeg(cardio.segs[cardio.idx]);
      syncNativeCardioRunner();
      syncNativeWorkoutService('cardio', true);
      cardio.intervalId = setInterval(tickCardio, 200);
    } else {
      cardio.remaining = Math.max(0, (cardio.endAt - Date.now()) / 1000);
      stopCardio();
    }
    updateCardioDOM();
  }

  function renderCardio() {
    ensureCardioLoaded(state.cardioPlanId);
    const el = document.getElementById('view-cardio');
    const plan = DATA.cardioPlans.find(p => p.id === state.cardioPlanId) || DATA.cardioPlans[0];
    const weekPlan = DATA.cardioPlans.find(p => p.id === state.cardioWeekId) || DATA.cardioPlans[0];
    const inLongRunPhase = isLongRunPlanId(weekPlan.id);
    const wStats = getWeekStats();
    const phase = plan.phase || 'p1';
    const phasePlans = DATA.cardioPlans.filter(p => p.phase === phase);
    const z2 = calcZone2();
    const prog = DATA.cardioProgression;

    el.innerHTML = `
      <div class="seg-bar">
        <button class="seg-btn ${phase === 'p1' ? 'active' : ''}" data-cphase="p1">Wks 1–8 (0→5K)</button>
        <button class="seg-btn ${phase === 'p2' ? 'active' : ''}" data-cphase="p2">Wks 9–16 (5K→10K)</button>
        <button class="seg-btn ${phase === 'swap' ? 'active' : ''}" data-cphase="swap">Yellow Swap</button>
      </div>
      ${phase !== 'swap' ? `
        <div class="week-pill-grid">
          ${phasePlans.map(p => `<button class="week-pill ${p.id === plan.id ? 'active' : ''}" data-cp="${p.id}">${esc(p.shortLabel || p.label)}</button>`).join('')}
        </div>
      ` : ''}
      ${inLongRunPhase ? `
        <div class="seg-bar" style="margin-top:-4px;margin-bottom:10px;background:rgba(56,189,248,0.08);border-color:rgba(56,189,248,0.28);">
          <button class="seg-btn ${plan.id === 'continuous' ? 'active' : ''}" data-quick-run="continuous">Midweek Easy (30m)</button>
          <button class="seg-btn ${plan.id === weekPlan.id ? 'active' : ''}" data-quick-run="${weekPlan.id}">🏆 Long Run (${esc(weekPlan.shortLabel || weekPlan.label)})${wStats.longRunDoneThisWeek ? ' ✓' : ''}</button>
        </div>
      ` : ''}

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:2px;">${esc(plan.label)}</div>
            <h2 style="margin:0;font-size:19px;font-weight:800;">${esc(plan.title)}</h2>
            <p class="muted" style="margin-top:2px;">${esc(plan.summary)}</p>
          </div>
        </div>

        <div class="seg-strip" id="cardioStrip"></div>

        <div class="hr-live-bar" id="cardioHrBar"></div>

        <div class="gps-live-bar" id="cardioGpsBar"></div>

        <div class="ring-wrap">
          <svg viewBox="0 0 220 220" class="timer-ring">
            <circle cx="110" cy="110" r="96" class="ring-bg"/>
            <circle cx="110" cy="110" r="96" class="ring-fg" id="cardioRingFg"/>
          </svg>
          <div class="ring-center">
            <div class="ring-phase" id="cardioPhase">READY</div>
            <div class="ring-time" id="cardioTime">00:00</div>
            <div class="ring-sub" id="cardioNext"></div>
          </div>
        </div>

        <div class="runner-controls">
          <button class="btn secondary" id="cardioPrev">← Prev</button>
          <button class="btn primary jog" id="cardioPlay">Start</button>
          <button class="btn secondary" id="cardioNextBtn">Next →</button>
        </div>
        <div class="btn-row" style="margin-top:8px;justify-content:space-between;">
          <button class="btn ghost sm" id="cardioReset">Reset</button>
          <button class="btn danger sm" id="cardioTingling">⚠️ Tingling → Walk</button>
          <button class="btn ghost sm" id="cardioLog">Log Done</button>
        </div>

        <div class="cue-box" id="cardioCue"></div>
      </div>

      <div class="card">
        <div class="hero-eyebrow">Your Zone 2 Target (Age ${state.settings.age})</div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:8px;">
          <div style="font-size:28px;font-weight:800;color:var(--sky);">${z2.low}–${z2.high} <span style="font-size:14px;color:var(--text-dim);font-weight:600;">bpm</span></div>
          <span class="badge sky">${esc(z2.method)}</span>
        </div>
        <p class="muted" style="margin-bottom:10px;"><strong>Talk Test wins over numbers:</strong> You should be able to speak in full, relaxed sentences and breathe mostly through your nose.</p>
        <div class="hr-grid">
          <div>
            <label class="field-label" for="rhrInput">Resting HR (optional)</label>
            <input id="rhrInput" class="input" type="number" inputmode="numeric" min="35" max="110" value="${state.settings.restingHR}" />
          </div>
          <div>
            <label class="field-label" for="ageInput">Age</label>
            <input id="ageInput" class="input" type="number" inputmode="numeric" min="18" max="90" value="${state.settings.age}" />
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:12.5px;color:var(--text-soft);cursor:pointer;">
          <input type="checkbox" id="hrVoiceAlertsChk" ${state.settings.hrVoiceAlerts ? 'checked' : ''} />
          Voice alerts when heart rate stays above Zone 2 (12s hold, 45s cooldown)
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12.5px;color:var(--text-soft);cursor:pointer;">
          <input type="checkbox" id="gpsTrackChk" ${state.settings.gpsTracking ? 'checked' : ''} />
          Auto GPS distance, pace &amp; km splits (no route coordinates saved)
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12.5px;color:var(--text-soft);cursor:pointer;">
          <input type="checkbox" id="kmVoiceChk" ${state.settings.kmVoiceSummary ? 'checked' : ''} />
          Spoken summary every 1 km (pace + HR zone)
        </label>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12.5px;color:var(--text-soft);cursor:pointer;">
          <input type="checkbox" id="autoPauseChk" ${state.settings.autoPause ? 'checked' : ''} />
          Auto-pause at traffic lights (resumes when you move)
        </label>
      </div>

      <div class="card">
        <div class="hero-eyebrow">Spine-Safe Jogging Cues</div>
        <ul class="cue-list" style="margin-top:6px;">
          ${DATA.jogTips.map(t => `<li>${esc(t)}</li>`).join('')}
        </ul>
      </div>

      ${prog ? `
        <div class="card">
          <details class="prog-details">
            <summary>
              <span>📈 16-Week 10K Plan &amp; Fast-Track Rules</span>
              <span class="prog-chev">▾</span>
            </summary>
            <div style="margin-top:10px;">
              <p class="muted" style="margin-bottom:10px;">${esc(prog.structure)}</p>
              <div class="hero-eyebrow" style="color:var(--green);margin-bottom:4px;">When You Can Move Up Faster (after 2 runs)</div>
              <ul class="cue-list" style="margin-bottom:10px;">
                ${prog.fastTrack.map(r => `<li>${esc(r)}</li>`).join('')}
              </ul>
              <div class="avoid-line" style="margin-bottom:8px;"><strong>Pause or Back Off:</strong> ${esc(prog.holdOrBack)}</div>
              ${prog.missedDays ? `<div class="hr-tip-box" style="margin-bottom:0;"><strong>Missed Days:</strong> ${esc(prog.missedDays)}</div>` : ''}
            </div>
          </details>
        </div>
      ` : ''}
    `;

    el.querySelectorAll('[data-cphase]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetPhase = btn.dataset.cphase;
        if (targetPhase === phase) return;
        const first = targetPhase === 'p1' ? 'w1_2' : targetPhase === 'p2' ? 'continuous' : 'yellow';
        state.cardioPlanId = first;
        if (targetPhase !== 'swap') state.cardioWeekId = first;
        saveState();
        renderCardio();
      });
    });

    el.querySelectorAll('[data-quick-run]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cardioPlanId = btn.dataset.quickRun;
        saveState();
        renderCardio();
      });
    });

    el.querySelectorAll('[data-cp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.cp;
        state.cardioPlanId = id;
        if (id !== 'yellow') state.cardioWeekId = id;
        saveState();
        renderCardio();
      });
    });
    el.querySelector('#cardioPlay').addEventListener('click', toggleCardio);
    el.querySelector('#cardioPrev').addEventListener('click', () => {
      if (cardio.idx > 0) {
        if (cardio.running) flushCardioClock();
        cardio.idx--;
        cardio.remaining = cardio.segs[cardio.idx].duration;
        if (cardio.running) { cardio.endAt = Date.now() + cardio.remaining * 1000; announceCardioSeg(cardio.segs[cardio.idx]); syncNativeCardioRunner(true); syncNativeWorkoutService('cardio', false, true); }
        updateCardioDOM();
      }
    });
    el.querySelector('#cardioNextBtn').addEventListener('click', () => {
      if (cardio.idx + 1 < cardio.segs.length) {
        if (cardio.running) flushCardioClock();
        cardio.idx++;
        cardio.remaining = cardio.segs[cardio.idx].duration;
        if (cardio.running) { cardio.endAt = Date.now() + cardio.remaining * 1000; announceCardioSeg(cardio.segs[cardio.idx]); syncNativeCardioRunner(true); syncNativeWorkoutService('cardio', false, true); }
        updateCardioDOM();
      }
    });
    el.querySelector('#cardioReset').addEventListener('click', () => {
      stopCardio();
      stopGpsTracking();
      cardio.idx = 0;
      cardio.remaining = cardio.segs[0].duration;
      resetHrStats();
      updateCardioDOM();
      updateCardioHrDOM();
      updateCardioGpsDOM();
      toast('Timer reset');
    });
    el.querySelector('#cardioTingling').addEventListener('click', () => {
      stopCardio();
      state.cardioPlanId = 'yellow';
      saveState();
      playCue('walk');
      speak('Switching to easy walk. Check your shins and ankles.');
      toast('Switched to Low-Impact Walk Swap');
      renderCardio();
    });
    el.querySelector('#cardioLog').addEventListener('click', () => {
      const runData = buildRunDataObject(false);
      stopCardio();
      stopGpsTracking();
      const hrText = formatHrSummary();
      openFinishModal({
        type: 'cardio',
        ref: plan.id,
        title: `Zone 2 — ${plan.title}`,
        summary: hrText ? `${plan.summary} · ${hrText}` : plan.summary,
        hrSummary: getHrSummaryObject(),
        runData
      });
    });

    el.querySelector('#hrVoiceAlertsChk').addEventListener('change', (e) => {
      state.settings.hrVoiceAlerts = e.target.checked;
      saveState();
      syncNativeCardioRunner();
      toast(e.target.checked ? 'HR Zone 2 voice alerts ON' : 'HR Zone 2 voice alerts OFF');
    });

    const z2Hint = (plan.id === state.cardioWeekId) ? getZone2ProgressionHint(plan) : null;
    if (z2Hint) {
      const cardHead = el.querySelector('.card');
      if (cardHead) {
        const hintDiv = document.createElement('div');
        hintDiv.className = 'prog-hint';
        hintDiv.style.marginTop = '10px';
        hintDiv.style.display = 'flex';
        hintDiv.style.alignItems = 'center';
        hintDiv.style.justifyContent = 'space-between';
        hintDiv.style.gap = '8px';
        hintDiv.innerHTML = `<span>⬆️ ${z2Hint.cleanCount} clean Green run${z2Hint.cleanCount === 1 ? '' : 's'} — ready for <strong>${esc(z2Hint.nextPlan.label)}</strong>!</span><button class="btn primary sm" id="z2MoveUpBtn" style="min-height:30px;padding:4px 10px;">Move Up →</button>`;
        const strip = cardHead.querySelector('#cardioStrip');
        if (strip) cardHead.insertBefore(hintDiv, strip);
        const mBtn = hintDiv.querySelector('#z2MoveUpBtn');
        if (mBtn) mBtn.addEventListener('click', () => {
          state.cardioPlanId = z2Hint.nextPlan.id;
          state.cardioWeekId = z2Hint.nextPlan.id;
          saveState();
          toast(`Moved up to ${z2Hint.nextPlan.label}!`);
          renderCardio();
        });
      }
    }

    el.querySelector('#gpsTrackChk').addEventListener('change', (e) => {
      state.settings.gpsTracking = e.target.checked;
      saveState();
      if (!e.target.checked) stopGpsTracking();
      updateCardioGpsDOM();
      toast(e.target.checked ? 'Auto GPS tracking ON' : 'Auto GPS tracking OFF');
    });
    el.querySelector('#kmVoiceChk').addEventListener('change', (e) => {
      state.settings.kmVoiceSummary = e.target.checked;
      saveState();
      syncNativeCardioRunner();
      toast(e.target.checked ? 'Per-km voice summary ON' : 'Per-km voice summary OFF');
    });
    el.querySelector('#autoPauseChk').addEventListener('change', (e) => {
      state.settings.autoPause = e.target.checked;
      saveState();
      toast(e.target.checked ? 'Traffic-light auto-pause ON' : 'Auto-pause OFF');
    });

    el.querySelector('#rhrInput').addEventListener('change', (e) => {
      state.settings.restingHR = Number(e.target.value) || 0;
      saveState();
      syncNativeCardioRunner();
      renderCardio();
    });
    el.querySelector('#ageInput').addEventListener('change', (e) => {
      state.settings.age = Math.max(18, Math.min(90, Number(e.target.value) || DATA.profile.defaultAge));
      saveState();
      syncNativeCardioRunner();
      renderCardio();
    });

    updateCardioDOM();
    updateCardioHrDOM();
    updateCardioGpsDOM();
  }

  function updateCardioDOM() {
    if (state.activeTab !== 'cardio') return;
    const seg = cardio.segs[cardio.idx] || cardio.segs[0];
    const nextSeg = cardio.segs[cardio.idx + 1];
    const totalLeft = cardio.remaining + cardio.segs.slice(cardio.idx + 1).reduce((a, s) => a + s.duration, 0);

    document.getElementById('cardioPhase').textContent = cardio.autoPaused ? 'AUTO-PAUSED' : seg.label.toUpperCase();
    document.getElementById('cardioTime').textContent = fmtTime(cardio.remaining);
    document.getElementById('cardioNext').textContent = `Total left ${fmtTime(totalLeft)}${nextSeg ? ` · Next: ${nextSeg.phase.toUpperCase()}` : ''}`;
    document.getElementById('cardioPlay').textContent = (cardio.running || cardio.autoPaused) ? 'Pause' : 'Start';

    const ring = document.getElementById('cardioRingFg');
    const ratio = Math.max(0, Math.min(1, cardio.remaining / seg.duration));
    ring.style.strokeDasharray = RING_CIRCUM.toFixed(2);
    ring.style.strokeDashoffset = (RING_CIRCUM * (1 - ratio)).toFixed(2);
    ring.className.baseVal = `ring-fg phase-${seg.phase}`;

    document.getElementById('cardioCue').innerHTML = `
      <div style="font-size:13px;color:var(--text-soft);">${esc(seg.cue)}</div>
    `;

    const totalAll = cardio.segs.reduce((a, s) => a + s.duration, 0);
    document.getElementById('cardioStrip').innerHTML = cardio.segs.map((s, i) => {
      const w = (s.duration / totalAll) * 100;
      const cls = i < cardio.idx ? 'done' : (i === cardio.idx ? 'active' : '');
      return `<div class="seg-block phase-${s.phase} ${cls}" style="width:${w.toFixed(2)}%;"></div>`;
    }).join('');
  }

  /* ---------------- 5. GUIDE, LIBRARY & HISTORY VIEW ---------------- */
  const libState = { query: '', muscle: '', equipment: '', hideCaution: false, limit: 40 };

  function openExerciseInfoModal({ ex = null, mk = null, allowAdd = true }) {
    if (!ex && !mk) return;
    const title = (ex && ex.name) || (mk && mk.n) || 'Exercise';
    const caution = mk ? isSpineCaution(mk) : false;
    const fedb = getFedbFor(ex, mk);
    const eyebrow = (mk && (mk.pm || []).join(' · ')) || (ex && ex.region) || (ex && ex.detail) || 'Exercise Details';

    document.getElementById('mkEyebrow').textContent = eyebrow;
    document.getElementById('mkTitle').textContent = title;
    const body = document.getElementById('mkBody');

    const hasImgs = fedb && fedb.imgs && fedb.imgs.length > 0;
    const photoHtml = hasImgs ? `
      <div class="ex-photo-box" id="exPhotoBox" title="Tap to switch Start/End photo">
        <img id="exPhotoImg" src="${esc(fedb.imgs[0])}" alt="${esc(title)}" loading="lazy" />
        <span class="ex-photo-badge" id="exPhotoBadge">${fedb.imgs.length > 1 ? 'Start (1/' + fedb.imgs.length + ')' : 'Photo'}${fedb.isLocal ? ' · Offline' : ''}</span>
        ${fedb.imgs.length > 1 ? `<button type="button" class="ex-photo-toggle" id="exPhotoToggle">Switch ↻</button>` : ''}
      </div>
    ` : '';

    const sfCuesHtml = (ex && ex.cues && ex.cues.length) ? `
      <div class="cue-box" style="margin-top:0;margin-bottom:10px;">
        <div class="hero-eyebrow" style="margin-bottom:4px;">Spine-Friendly Cues</div>
        <ul class="cue-list">${ex.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
        ${ex.avoid ? `<div class="avoid-line">⚠️ ${esc(ex.avoid)}</div>` : ''}
      </div>
    ` : '';

    const mkMetaHtml = mk ? `
      <div class="mk-tags" style="margin-bottom:8px;">
        ${(mk.pm || []).map(m => `<span class="badge teal">${esc(m)}</span>`).join('')}
        ${(mk.sm || []).map(m => `<span class="badge sky">${esc(m)}</span>`).join('')}
        ${mk.u ? `<span class="badge yellow">Unilateral</span>` : ''}
      </div>
      <div class="lib-detail-grid">
        <div class="lib-kv"><div class="lib-kv-k">Equipment</div><div class="lib-kv-v">${esc((mk.eq || []).join(', ') || '—')}</div></div>
        <div class="lib-kv"><div class="lib-kv-k">Difficulty</div><div class="lib-kv-v">${esc(mk.df || '—')}</div></div>
        <div class="lib-kv"><div class="lib-kv-k">Pattern</div><div class="lib-kv-v">${esc((mk.mp || []).join(', ') || '—')}</div></div>
        <div class="lib-kv"><div class="lib-kv-k">Mechanic</div><div class="lib-kv-v">${esc([mk.m, mk.ft].filter(Boolean).join(' · ') || '—')}</div></div>
      </div>
      ${(mk.a && mk.a.length) ? `<p class="muted" style="margin-bottom:8px;"><strong>Also known as:</strong> ${esc(mk.a.join(', '))}</p>` : ''}
      ${mk.met ? `<p class="muted" style="margin-bottom:10px;">Est. energy: <strong>${esc(mk.met)} MET</strong></p>` : ''}
    ` : '';

    const fedbInstHtml = (fedb && fedb.inst && fedb.inst.length) ? `
      <div class="cue-box" style="margin-top:0;margin-bottom:10px;">
        <div class="hero-eyebrow" style="color:var(--sky);margin-bottom:4px;">Step-by-Step Instructions (Embedded)</div>
        <ol class="inst-list">${fedb.inst.map(st => `<li>${esc(st)}</li>`).join('')}</ol>
      </div>
    ` : '';

    body.innerHTML = `
      ${caution ? `<div class="avoid-line" style="margin-bottom:10px;">⚠️ <strong>Spine Caution:</strong> This movement pattern often loads or twists sensitive spine segments. Check with your doctor/physio before adding.</div>` : ''}
      ${photoHtml}
      ${sfCuesHtml}
      ${mkMetaHtml}
      ${fedbInstHtml}
      ${mk ? `<a class="btn secondary full" href="${mkDemoUrl(mk)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;margin-bottom:10px;">View 3D Demo on MoveKit ↗</a>` : ''}
      ${(allowAdd && mk) ? `
        <div class="field-label" style="margin-top:6px;">Add to Gym Routine:</div>
        <div class="btn-row">
          <button class="btn primary sm" style="flex:1;" data-add-day="A">+ Day A</button>
          <button class="btn primary sm" style="flex:1;" data-add-day="B">+ Day B</button>
        </div>
      ` : ''}
      <div class="small muted" style="text-align:center;margin-top:12px;">Metadata: MoveKit (CC BY 4.0)${fedb ? ' · Photos &amp; steps: free-exercise-db (Public Domain)' : ''}</div>
    `;

    if (hasImgs) {
      const box = body.querySelector('#exPhotoBox');
      const img = body.querySelector('#exPhotoImg');
      const badge = body.querySelector('#exPhotoBadge');
      let imgIdx = 0;
      img.addEventListener('error', () => { box.style.display = 'none'; });
      if (fedb.imgs.length > 1) {
        const flip = (e) => {
          e.stopPropagation();
          imgIdx = (imgIdx + 1) % fedb.imgs.length;
          img.src = fedb.imgs[imgIdx];
          badge.textContent = `${imgIdx === 0 ? 'Start' : 'End'} (${imgIdx + 1}/${fedb.imgs.length})${fedb.isLocal ? ' · Offline' : ''}`;
        };
        box.addEventListener('click', flip);
        const tBtn = body.querySelector('#exPhotoToggle');
        if (tBtn) tBtn.addEventListener('click', flip);
      }
    }

    if (allowAdd && mk) {
      body.querySelectorAll('[data-add-day]').forEach(btn => {
        btn.addEventListener('click', () => {
          const dKey = btn.dataset.addDay;
          if (!state.customGymExercises[dKey]) state.customGymExercises[dKey] = [];
          const newId = `mk_${mk.id}`;
          const existing = getDayExercises(dKey).some(e => e.id === newId || String(e.movekitId) === String(mk.id));
          if (existing) {
            toast(`Already in Day ${dKey}`);
            return;
          }
          state.customGymExercises[dKey].push({
            id: newId,
            movekitId: String(mk.id),
            isCustom: true,
            name: mk.n,
            detail: `${(mk.eq || []).join(', ') || 'Gym'} · Added from MoveKit`,
            sets: 3,
            repRange: '10–12',
            repMin: 10,
            repMax: 12,
            defaultRest: 75,
            rpe: '6–7',
            defaultWeight: (mk.eq || []).includes('Bodyweight') && mk.eq.length === 1 ? 'BW' : '',
            cues: [
              `Primary focus: ${(mk.pm || []).join(', ') || 'controlled movement'}.`,
              'Keep neck neutral/long and ribs gently stacked over hips.',
              'Leave 3–4 clean reps in the tank; smooth 2–3s lowering.'
            ],
            avoid: caution
              ? '⚠️ Spine caution move — stop immediately if you feel neck/back pinching or tingling.'
              : 'Stop immediately if any move spreads tingling into your arm, shin, or ankle.'
          });
          saveState();
          document.getElementById('mkModal').classList.add('hidden');
          toast(`Added ${mk.n} to Day ${dKey}`);
          state.gymDay = dKey;
          switchTab('gym');
        });
      });
    }
    document.getElementById('mkModal').classList.remove('hidden');
  }

  function openMoveKitModal(mk) {
    openExerciseInfoModal({ ex: null, mk, allowAdd: true });
  }

  document.getElementById('mkClose').addEventListener('click', () => {
    document.getElementById('mkModal').classList.add('hidden');
  });

  function renderLibraryResults(container) {
    const q = libState.query.trim().toLowerCase();
    const filtered = MK_DB.filter(e => {
      if (libState.muscle && !(e.pm || []).includes(libState.muscle)) return false;
      if (libState.equipment && !(e.eq || []).includes(libState.equipment)) return false;
      if (libState.hideCaution && isSpineCaution(e)) return false;
      if (q) {
        const hay = `${e.n} ${(e.a || []).join(' ')} ${(e.pm || []).join(' ')} ${(e.eq || []).join(' ')}`.toLowerCase();
        if (!q.split(/\s+/).every(t => hay.includes(t))) return false;
      }
      return true;
    });

    const countEl = document.getElementById('libCount');
    if (countEl) countEl.textContent = `${filtered.length} of ${MK_DB.length}`;

    const shown = filtered.slice(0, libState.limit);
    container.innerHTML = shown.map(mk => {
      const caution = isSpineCaution(mk);
      return `<button class="lib-card ${caution ? 'caution' : ''}" data-mk-id="${esc(mk.id)}">
        <div style="min-width:0;flex:1;">
          <div class="lib-name">${esc(mk.n)}</div>
          <div class="lib-sub">${esc((mk.pm || []).join(', '))}${(mk.eq || []).length ? ` · ${esc(mk.eq.join(', '))}` : ''}</div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0;">
          ${caution ? `<span class="badge red">Caution</span>` : `<span class="badge teal">${esc(mk.df || 'info')}</span>`}
        </div>
      </button>`;
    }).join('') + (filtered.length > shown.length
      ? `<button class="btn secondary full" id="libMoreBtn">Show more (${filtered.length - shown.length} left)</button>`
      : (filtered.length === 0 ? `<p class="muted" style="text-align:center;padding:18px 0;">No exercises match those filters.</p>` : ''));

    container.querySelectorAll('[data-mk-id]').forEach(btn => {
      btn.addEventListener('click', () => openMoveKitModal(MK_MAP[btn.dataset.mkId]));
    });
    const moreBtn = container.querySelector('#libMoreBtn');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        libState.limit += 40;
        renderLibraryResults(container);
      });
    }
  }

  function renderGuide() {
    const el = document.getElementById('view-guide');
    const mode = state.guideMode === 'library' ? 'library' : 'safety';

    const segHtml = `
      <div class="seg-bar">
        <button class="seg-btn ${mode === 'safety' ? 'active' : ''}" data-gm="safety">Safety &amp; Log</button>
        <button class="seg-btn ${mode === 'library' ? 'active' : ''}" data-gm="library">Library (${MK_DB.length})</button>
      </div>
    `;

    if (mode === 'library') {
      const muscles = Array.from(new Set(MK_DB.flatMap(e => e.pm || []))).sort();
      const equips = Array.from(new Set(MK_DB.flatMap(e => e.eq || []))).sort();
      el.innerHTML = `${segHtml}
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
            <div class="hero-eyebrow" style="margin:0;">MoveKit Exercise Library</div>
            <span class="badge sky" id="libCount">${MK_DB.length}</span>
          </div>
          <input id="libSearch" class="input" type="search" placeholder="Search name, muscle, alias (e.g., cable row)..." value="${esc(libState.query)}" />
          <div class="lib-filters">
            <select id="libMuscle" class="input">
              <option value="">All Muscles</option>
              ${muscles.map(m => `<option value="${esc(m)}" ${libState.muscle === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
            <select id="libEquip" class="input">
              <option value="">All Equipment</option>
              ${equips.map(q => `<option value="${esc(q)}" ${libState.equipment === q ? 'selected' : ''}>${esc(q)}</option>`).join('')}
            </select>
          </div>
          <label style="display:flex;align-items:center;gap:8px;margin-top:9px;font-size:12.5px;color:var(--text-soft);cursor:pointer;">
            <input type="checkbox" id="libHideCaution" ${libState.hideCaution ? 'checked' : ''} />
            Hide spine-caution patterns (crunches, twists, heavy axial loads)
          </label>
        </div>
        <div id="libResults"></div>
        <div class="card" style="text-align:center;">
          <div class="small muted">Exercise metadata by <a href="https://movekit.com" target="_blank" rel="noopener noreferrer" style="color:var(--sky);">MoveKit</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener nofollow" style="color:var(--sky);">CC BY 4.0</a>) · Photos &amp; instructions by <a href="https://github.com/yuhonas/free-exercise-db" target="_blank" rel="noopener noreferrer" style="color:var(--sky);">free-exercise-db</a> (Public Domain).</div>
        </div>
      `;
      el.querySelectorAll('[data-gm]').forEach(btn => {
        btn.addEventListener('click', () => { state.guideMode = btn.dataset.gm; saveState(); renderGuide(); });
      });
      const resEl = el.querySelector('#libResults');
      el.querySelector('#libSearch').addEventListener('input', (e) => { libState.query = e.target.value; libState.limit = 40; renderLibraryResults(resEl); });
      el.querySelector('#libMuscle').addEventListener('change', (e) => { libState.muscle = e.target.value; libState.limit = 40; renderLibraryResults(resEl); });
      el.querySelector('#libEquip').addEventListener('change', (e) => { libState.equipment = e.target.value; libState.limit = 40; renderLibraryResults(resEl); });
      el.querySelector('#libHideCaution').addEventListener('change', (e) => { libState.hideCaution = e.target.checked; libState.limit = 40; renderLibraryResults(resEl); });
      renderLibraryResults(resEl);
      return;
    }

    el.innerHTML = `${segHtml}
      <div class="section-head">
        <h3 class="section-title">Traffic-Light Symptom Rule</h3>
      </div>
      ${DATA.safety.traffic.map(t => `
        <div class="tl-card ${t.level}">
          <strong>${esc(t.title)}</strong>
          <p>${esc(t.desc)}</p>
        </div>
      `).join('')}

      <div class="card">
        <div class="hero-eyebrow" style="color:var(--red);">Movements to Skip (For Now)</div>
        <div class="small" style="font-weight:700;margin:6px 0 4px;">Neck:</div>
        <ul class="cue-list">${DATA.safety.skipNeck.map(i => `<li>${esc(i)}</li>`).join('')}</ul>
        <div class="small" style="font-weight:700;margin:10px 0 4px;">Lower Back:</div>
        <ul class="cue-list">${DATA.safety.skipBack.map(i => `<li>${esc(i)}</li>`).join('')}</ul>
        <div class="avoid-line" style="margin-top:10px;">🚨 ${esc(DATA.safety.redFlags)}</div>
      </div>

      <div class="section-head">
        <h3 class="section-title">Workout History</h3>
        <div style="display:flex;align-items:center;gap:8px;">
          <button class="cue-toggle" id="copyWeeklyReportBtn" style="color:var(--accent);padding:0;">📋 Week</button>
          ${state.history.some(h => h.type === 'cardio') ? `<button class="cue-toggle" id="copyRecentRunsBtn" style="color:var(--sky);padding:0;">📋 5 Runs</button>` : ''}
          <span class="section-meta">${state.history.length}</span>
        </div>
      </div>
      <div class="card">
        ${buildMultiRunTrendSvg(state.history.filter(h => h.type === 'cardio'))}
        ${state.history.length === 0
          ? `<p class="muted">No logged sessions yet. Finish a mobility, gym, or Zone 2 session to track Green/Yellow/Red trends here.</p>`
          : state.history.slice(0, 25).map(h => {
            const rd = h.runData;
            const chips = [];
            if (rd) {
              if (rd.actualSec > 0) chips.push(`<span class="run-chip">${esc(fmtTime(rd.actualSec))}</span>`);
              if (rd.distanceKm) chips.push(`<span class="run-chip">${esc(rd.distanceKm)} km${rd.avgPaceSecPerKm ? ` · ${esc(fmtPace(rd.avgPaceSecPerKm))}` : ''}</span>`);
              if (rd.jogPaceSecPerKm) chips.push(`<span class="run-chip">Jog pace ${esc(fmtPace(rd.jogPaceSecPerKm))}</span>`);
              if (rd.hr) {
                if (rd.hr.jogAvg !== null) chips.push(`<span class="run-chip">Jog ${rd.hr.jogAvg}/${rd.hr.jogMax} bpm</span>`);
                else chips.push(`<span class="run-chip">Avg ${rd.hr.avg}/${rd.hr.max} bpm</span>`);
                chips.push(`<span class="run-chip ${rd.hr.pctIn >= 60 ? 'good' : ''}">Z2 ${rd.hr.pctIn}%</span>`);
                if (rd.hr.cardiacDriftBpm !== null) {
                  const sign = rd.hr.cardiacDriftBpm >= 0 ? '+' : '';
                  chips.push(`<span class="run-chip ${rd.hr.cardiacDriftBpm >= 10 ? 'warn' : 'good'}">Drift ${sign}${rd.hr.cardiacDriftBpm}</span>`);
                }
                if (rd.hr.avgWalkDropBpm !== null) chips.push(`<span class="run-chip">Walk rec ${rd.hr.avgWalkDropBpm >= 0 ? '-' : '+'}${Math.abs(rd.hr.avgWalkDropBpm)}</span>`);
                if (rd.hr.highAlerts > 0) chips.push(`<span class="run-chip warn">${rd.hr.highAlerts} high alert${rd.hr.highAlerts === 1 ? '' : 's'}</span>`);
              }
              if (rd.decouplingPct !== null && rd.decouplingPct !== undefined) {
                const sign = rd.decouplingPct >= 0 ? '+' : '';
                chips.push(`<span class="run-chip ${rd.decouplingPct < 5 ? 'good' : rd.decouplingPct >= 8 ? 'warn' : ''}">Decouple ${sign}${rd.decouplingPct}%</span>`);
              }
              if (rd.elevGainM >= 10) chips.push(`<span class="run-chip">↗ ${rd.elevGainM}m</span>`);
              if (rd.rpe) chips.push(`<span class="run-chip">RPE ${rd.rpe}/10</span>`);
            }
            if (h.nextDayCheckIn) {
              chips.push(`<span class="run-chip ${h.nextDayCheckIn.traffic === 'green' ? 'good' : 'warn'}">24h: ${esc(h.nextDayCheckIn.traffic.toUpperCase())}</span>`);
            }
            return `
            <div class="hist-item">
              <div style="min-width:0;flex:1;">
                <div class="hist-title">${esc(h.title)}</div>
                <div class="hist-meta">${new Date(h.dateISO).toLocaleString('en-SG', { dateStyle: 'medium', timeStyle: 'short' })} · ${esc(h.summary || '')}</div>
                ${chips.length ? `<div class="run-chips">${chips.join('')}</div>` : ''}
                ${h.note ? `<div class="hist-note">${esc(h.note)}</div>` : ''}
                ${h.type === 'cardio' ? `
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${h.runData ? `<button class="hist-copy-btn" data-chart-run="${esc(h.id)}">📊 Chart &amp; Splits</button>` : ''}
                    <button class="hist-copy-btn" data-copy-run="${esc(h.id)}">📋 Copy Report</button>
                  </div>
                ` : ''}
              </div>
              <span class="badge ${h.traffic}">${h.traffic.toUpperCase()}</span>
            </div>
          `;
          }).join('')}
      </div>

      <div class="section-head">
        <h3 class="section-title">Local Reminders</h3>
      </div>
      <div class="card">
        ${getNative() ? `
          <div class="reminder-row">
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="remMobChk" ${state.settings.reminders.mobEnabled ? 'checked' : ''} />
              Daily Mobility (every day)
            </label>
            <input type="time" id="remMobTime" class="reminder-time" value="${esc(state.settings.reminders.mobTime || '08:00')}" />
          </div>
          <div class="reminder-row">
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;cursor:pointer;">
              <input type="checkbox" id="remDeskChk" ${state.settings.reminders.deskEnabled ? 'checked' : ''} />
              2-Min Desk Reset (Mon–Fri)
            </label>
            <input type="time" id="remDeskTime" class="reminder-time" value="${esc(state.settings.reminders.deskTime || '15:00')}" />
          </div>
        ` : `<p class="muted">Scheduled local reminders work inside the SpineFit Android app (no cloud account required).</p>`}
      </div>

      <div class="section-head">
        <h3 class="section-title">Data &amp; Backup</h3>
      </div>
      <div class="card">
        ${(state.history.length >= 3 && (!state.lastBackupAt || Date.now() - state.lastBackupAt > 30 * 86400 * 1000))
          ? `<div class="backup-warn">💾 Friendly reminder: save a fresh backup to Google Drive or Files (${state.lastBackupAt ? `last backup ${new Date(state.lastBackupAt).toLocaleDateString('en-SG')}` : 'no backup yet'}).</div>`
          : ''}
        <p class="muted" style="margin-bottom:10px;">All weights, settings, and logs stay 100% private on your Pixel 9a (offline-capable).</p>
        <div class="btn-row">
          <button class="btn primary sm" id="shareBackupBtn">↗ Share Backup</button>
          <button class="btn secondary sm" id="exportBtn">Export JSON</button>
          <button class="btn secondary sm" id="importBtn">Import JSON</button>
          <button class="btn danger sm" id="clearDataBtn">Reset All Data</button>
          <input type="file" id="importFile" accept="application/json" class="hidden" />
        </div>
      </div>

      <div class="card" style="text-align:center;">
        <div class="small muted" style="margin-bottom:8px;">SpineFit ${esc(getInstalledVersionLabel())} · ${getNative() ? 'Android App' : 'Offline PWA'}</div>
        <div class="small muted" style="margin-bottom:10px;">Metadata: <a href="https://movekit.com" target="_blank" rel="noopener noreferrer" style="color:var(--sky);">MoveKit</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener nofollow" style="color:var(--sky);">CC BY 4.0</a>) · Photos &amp; steps: free-exercise-db (Public Domain)</div>
        ${getNative() ? renderAndroidUpdatePanel() : `
          <button class="btn secondary sm" id="updateAppBtn">↻ Check for Update &amp; Refresh</button>
          <div class="small muted" style="margin-top:7px;">Refreshes app files only — keeps all weights &amp; logs safe.</div>
        `}
      </div>
    `;

    el.querySelectorAll('[data-gm]').forEach(btn => {
      btn.addEventListener('click', () => { state.guideMode = btn.dataset.gm; saveState(); renderGuide(); });
    });

    el.querySelectorAll('[data-chart-run]').forEach(btn => {
      btn.addEventListener('click', () => {
        const entry = state.history.find(x => x.id === btn.dataset.chartRun);
        if (entry) openRunDetailModal(entry);
      });
    });

    el.querySelectorAll('[data-copy-run]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const entry = state.history.find(x => x.id === btn.dataset.copyRun);
        if (!entry) return;
        const ok = await copyToClipboard(formatRunReport(entry));
        toast(ok ? 'Run report copied — paste into chat!' : 'Could not copy to clipboard');
      });
    });

    const copyWeekBtn = el.querySelector('#copyWeeklyReportBtn');
    if (copyWeekBtn) {
      copyWeekBtn.addEventListener('click', async () => {
        const ok = await copyToClipboard(formatWeeklyReport());
        toast(ok ? 'Weekly report copied — paste into chat!' : 'Could not copy to clipboard');
      });
    }

    const copyRecentBtn = el.querySelector('#copyRecentRunsBtn');
    if (copyRecentBtn) {
      copyRecentBtn.addEventListener('click', async () => {
        const runs = state.history.filter(x => x.type === 'cardio').slice(0, 5);
        if (!runs.length) return;
        const text = runs.map(formatRunReport).join('\n\n---\n\n');
        const ok = await copyToClipboard(text);
        toast(ok ? `Copied ${runs.length} run report${runs.length === 1 ? '' : 's'}!` : 'Could not copy to clipboard');
      });
    }

    const remMobChk = el.querySelector('#remMobChk');
    if (remMobChk) {
      const saveAndSyncReminders = () => {
        const r = state.settings.reminders;
        r.mobEnabled = el.querySelector('#remMobChk').checked;
        r.mobTime = el.querySelector('#remMobTime').value || '08:00';
        r.deskEnabled = el.querySelector('#remDeskChk').checked;
        r.deskTime = el.querySelector('#remDeskTime').value || '15:00';
        saveState();
        const [mh, mm] = r.mobTime.split(':').map(x => parseInt(x, 10) || 0);
        const [dh, dm] = r.deskTime.split(':').map(x => parseInt(x, 10) || 0);
        const n = getNative();
        if (n && typeof n.setReminders === 'function') {
          n.setReminders(r.mobEnabled, mh, mm, r.deskEnabled, dh, dm);
        }
        toast('Reminders updated');
      };
      el.querySelector('#remMobChk').addEventListener('change', saveAndSyncReminders);
      el.querySelector('#remMobTime').addEventListener('change', saveAndSyncReminders);
      el.querySelector('#remDeskChk').addEventListener('change', saveAndSyncReminders);
      el.querySelector('#remDeskTime').addEventListener('change', saveAndSyncReminders);
    }

    el.querySelector('#shareBackupBtn').addEventListener('click', async () => {
      const filename = `spinefit-backup-${todayKey()}.json`;
      const content = JSON.stringify(state, null, 2);
      state.lastBackupAt = Date.now();
      saveState();
      const n = getNative();
      if (n && typeof n.shareJsonBackup === 'function') {
        const ok = n.shareJsonBackup(filename, content);
        if (ok) { toast('Choose Drive / Files to save backup'); return; }
      }
      if (navigator.share) {
        try {
          const file = new File([content], filename, { type: 'application/json' });
          await navigator.share({ title: 'SpineFit Backup', files: [file] });
          return;
        } catch {}
      }
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast('Backup downloaded');
    });

    el.querySelector('#exportBtn').addEventListener('click', () => {
      state.lastBackupAt = Date.now();
      saveState();
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `spinefit-backup-${todayKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Backup downloaded');
    });

    el.querySelector('#importBtn').addEventListener('click', () => el.querySelector('#importFile').click());
    el.querySelector('#importFile').addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      e.target.value = ''; // allow picking the same file again
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!isValidBackup(parsed)) {
            toast('Not a valid SpineFit backup — nothing changed');
            return;
          }
          if (!confirm(`Replace current data (${state.history.length} logged sessions) with this backup (${parsed.history.length} sessions)?`)) return;
          localStorage.setItem(STORE_KEY, JSON.stringify(parsed));
          state = loadState();
          syncTopbarIcons();
          renderGuide();
          toast('Backup restored!');
        } catch {
          toast('Could not restore backup — nothing changed');
        }
      };
      reader.readAsText(f);
    });

    el.querySelector('#clearDataBtn').addEventListener('click', () => {
      if (!confirm('Clear all saved weights, logs, and settings?')) return;
      localStorage.removeItem(STORE_KEY);
      state = defaultState();
      syncTopbarIcons();
      renderGuide();
      toast('Data cleared');
    });

    const apkCheckBtn = el.querySelector('#apkCheckBtn');
    if (apkCheckBtn) apkCheckBtn.addEventListener('click', () => checkForApkUpdate(true));
    const apkInstallBtn = el.querySelector('#apkInstallBtn');
    if (apkInstallBtn) apkInstallBtn.addEventListener('click', () => {
      if (updState.status === 'needs_permission') {
        const n = getNative();
        if (n && typeof n.installPendingApk === 'function') n.installPendingApk();
      } else if (updState.apkUrl) {
        startApkDownload(updState.apkUrl);
      }
    });

    const updBtn = el.querySelector('#updateAppBtn');
    if (updBtn) updBtn.addEventListener('click', async () => {
      updBtn.disabled = true;
      updBtn.textContent = 'Updating...';
      toast('Refreshing app files...');
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        }
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(r => r.unregister()));
        }
      } catch {}
      const cleanUrl = `${location.origin}${location.pathname}?refresh=${Date.now()}`;
      location.replace(cleanUrl);
    });
  }

  /* ---------------- Finish / Traffic-Light Modal ---------------- */
  let pendingFinish = null;
  let selectedTraffic = 'green';

  function openFinishModal(payload) {
    pendingFinish = payload;
    selectedTraffic = 'green';
    document.getElementById('fmTitle').textContent = payload.title;
    document.getElementById('fmNotes').value = '';
    const extraEl = document.getElementById('fmCardioExtra');
    if (extraEl) {
      if (payload.type === 'cardio') {
        extraEl.classList.remove('hidden');
        const rd = payload.runData;
        document.getElementById('fmDist').value = (rd && rd.distanceKm) ? String(rd.distanceKm) : '';
        document.getElementById('fmRpe').value = '';
        const prevEl = document.getElementById('fmCardioPreview');
        if (rd) {
          const bits = [`<strong>Captured:</strong> ${fmtTime(rd.actualSec)}`];
          if (rd.distanceKm) bits.push(`${rd.distanceKm} km (GPS)`);
          if (rd.jogPaceSecPerKm) bits.push(`Jog ${fmtPace(rd.jogPaceSecPerKm)}`);
          if (rd.hr) {
            if (rd.hr.jogAvg !== null) bits.push(`Jog HR ${rd.hr.jogAvg}/${rd.hr.jogMax}`);
            else bits.push(`HR ${rd.hr.avg}/${rd.hr.max}`);
            bits.push(`Z2 ${rd.hr.pctIn}%`);
            if (rd.hr.cardiacDriftBpm !== null) bits.push(`Drift ${rd.hr.cardiacDriftBpm >= 0 ? '+' : ''}${rd.hr.cardiacDriftBpm}`);
          } else {
            bits.push('No BLE HR');
          }
          if (rd.decouplingPct !== null && rd.decouplingPct !== undefined) {
            bits.push(`Decouple ${rd.decouplingPct >= 0 ? '+' : ''}${rd.decouplingPct}%`);
          }
          prevEl.innerHTML = bits.join(' · ');
        } else {
          prevEl.innerHTML = '<strong>Optional:</strong> Add distance &amp; effort (1–10) for better coaching.';
        }
      } else {
        extraEl.classList.add('hidden');
      }
    }
    document.querySelectorAll('#fmTraffic .tp-btn').forEach(b => {
      b.classList.toggle('selected', b.dataset.level === 'green');
    });
    document.getElementById('finishModal').classList.remove('hidden');
  }

  document.querySelectorAll('#fmTraffic .tp-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedTraffic = btn.dataset.level;
      document.querySelectorAll('#fmTraffic .tp-btn').forEach(b => b.classList.toggle('selected', b === btn));
    });
  });

  document.getElementById('fmClose').addEventListener('click', () => {
    document.getElementById('finishModal').classList.add('hidden');
    pendingFinish = null;
  });

  document.getElementById('fmSave').addEventListener('click', () => {
    if (!pendingFinish) return;
    let summaryText = pendingFinish.summary || '';
    let runData = pendingFinish.runData ? { ...pendingFinish.runData } : null;
    if (pendingFinish.type === 'cardio') {
      const distVal = parseFloat(document.getElementById('fmDist').value);
      const rpeVal = parseInt(document.getElementById('fmRpe').value, 10);
      const extraBits = [];
      if (Number.isFinite(distVal) && distVal > 0) {
        const cleanDist = Math.round(distVal * 100) / 100;
        if (runData) {
          runData.distanceKm = cleanDist;
          if (runData.actualSec > 0) runData.avgPaceSecPerKm = Math.round(runData.actualSec / cleanDist);
        }
        extraBits.push(`${cleanDist} km`);
      }
      if (Number.isFinite(rpeVal) && rpeVal >= 1 && rpeVal <= 10) {
        if (runData) runData.rpe = rpeVal;
        extraBits.push(`RPE ${rpeVal}/10`);
      }
      if (extraBits.length) {
        summaryText = summaryText ? `${summaryText} · ${extraBits.join(' · ')}` : extraBits.join(' · ');
      }
    }
    state.history.unshift({
      id: Date.now().toString(36),
      dateISO: new Date().toISOString(),
      type: pendingFinish.type,
      ref: pendingFinish.ref,
      title: pendingFinish.title,
      summary: summaryText,
      traffic: selectedTraffic,
      note: document.getElementById('fmNotes').value.trim(),
      ...(pendingFinish.hrSummary ? { hrSummary: pendingFinish.hrSummary } : {}),
      ...(runData ? { runData } : {})
    });
    if (pendingFinish.onSaved) pendingFinish.onSaved(selectedTraffic);
    saveState();
    document.getElementById('finishModal').classList.add('hidden');
    toast(selectedTraffic === 'green' ? 'Logged (Green) ✓' : selectedTraffic === 'yellow' ? 'Logged (Yellow) — ease off next time' : 'Logged (Red) — rest & monitor');
    pendingFinish = null;
    if (state.activeTab === 'today') renderToday();
  });

  /* ---------------- Android Self-Updater (GitHub Releases) ---------------- */
  const REPO_LATEST_API = 'https://api.github.com/repos/banister4728/spinefit/releases/latest';
  const updState = {
    status: 'idle', // idle | checking | up_to_date | available | downloading | downloaded | needs_permission | installing | error
    latestVersion: '',
    apkUrl: '',
    apkName: '',
    releaseNotes: '',
    percent: 0,
    message: '',
    dismissedBanner: false
  };

  function getInstalledVersion() {
    const n = getNative();
    if (n && typeof n.getAppVersion === 'function') {
      try {
        const v = String(n.getAppVersion() || '').trim();
        if (v && v !== '0.0.0') return v.replace(/^v/i, '');
      } catch {}
    }
    return APP_VERSION.replace(/^v/i, '');
  }

  function getInstalledVersionLabel() {
    return `v${getInstalledVersion()}`;
  }

  function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
    const len = Math.max(pa.length, pb.length, 3);
    for (let i = 0; i < len; i++) {
      const da = pa[i] || 0;
      const db = pb[i] || 0;
      if (da !== db) return da - db;
    }
    return 0;
  }

  function renderAndroidUpdatePanel() {
    const s = updState;
    if (s.status === 'downloading') {
      return `
        <div class="upd-progress-bar"><div class="upd-progress-fill" style="width:${s.percent}%;"></div></div>
        <div class="small muted">${esc(s.message || `Downloading... ${s.percent}%`)}</div>
      `;
    }
    if (s.status === 'needs_permission') {
      return `
        <div class="avoid-line" style="text-align:left;margin-bottom:8px;">${esc(s.message)}</div>
        <button class="btn primary sm" id="apkInstallBtn">Install Downloaded Update</button>
      `;
    }
    if (s.status === 'available' || s.status === 'downloaded' || s.status === 'installing') {
      return `
        <div class="prog-hint" style="text-align:left;margin-bottom:8px;">
          ✨ New version <strong>v${esc(s.latestVersion)}</strong> ready!
          ${s.status === 'installing' ? '<br>Confirm update in Android installer.' : ''}
        </div>
        <div class="btn-row" style="justify-content:center;">
          <button class="btn primary sm" id="apkInstallBtn">⬇ Download &amp; Install v${esc(s.latestVersion)}</button>
          <button class="btn ghost sm" id="apkCheckBtn">Recheck</button>
        </div>
        <div class="small muted" style="margin-top:7px;">Installs in-place — keeps all weights, notes &amp; history.</div>
      `;
    }
    return `
      <button class="btn secondary sm" id="apkCheckBtn" ${s.status === 'checking' ? 'disabled' : ''}>
        ${s.status === 'checking' ? 'Checking...' : '↻ Check for App Update'}
      </button>
      ${s.message ? `<div class="small muted" style="margin-top:7px;">${esc(s.message)}</div>` : `<div class="small muted" style="margin-top:7px;">Updates directly inside Android — keeps all data safe.</div>`}
    `;
  }

  function syncUpdateBanner() {
    const banner = document.getElementById('updateBanner');
    if (!banner) return;
    const show = getNative() && !updState.dismissedBanner &&
      ['available', 'downloading', 'needs_permission', 'installing'].includes(updState.status);
    banner.classList.toggle('hidden', !show);
    if (!show) return;
    const titleEl = document.getElementById('ubTitle');
    const subEl = document.getElementById('ubSub');
    const actBtn = document.getElementById('ubAction');
    if (updState.status === 'downloading') {
      titleEl.textContent = `Downloading v${updState.latestVersion}...`;
      subEl.textContent = `${updState.percent}% complete`;
      actBtn.disabled = true;
      actBtn.textContent = `${updState.percent}%`;
    } else if (updState.status === 'needs_permission') {
      titleEl.textContent = `Permission needed`;
      subEl.textContent = `Allow "Install unknown apps" for SpineFit`;
      actBtn.disabled = false;
      actBtn.textContent = 'Install';
    } else if (updState.status === 'installing') {
      titleEl.textContent = `Installing v${updState.latestVersion}`;
      subEl.textContent = `Confirm in Android installer`;
      actBtn.disabled = false;
      actBtn.textContent = 'Retry';
    } else {
      titleEl.textContent = `Update ready: v${updState.latestVersion}`;
      subEl.textContent = `Tap to update in-place (data preserved)`;
      actBtn.disabled = false;
      actBtn.textContent = 'Update';
    }
  }

  function startApkDownload(url) {
    const n = getNative();
    if (!n || typeof n.downloadAndInstallApk !== 'function') {
      toast('Updater available in Android APK only');
      return;
    }
    updState.status = 'downloading';
    updState.percent = 0;
    updState.message = 'Starting download...';
    syncUpdateBanner();
    if (state.activeTab === 'guide' && state.guideMode !== 'library') renderGuide();
    n.downloadAndInstallApk(url);
  }

  window.__sfUpdateProgress = (status, percent, message) => {
    updState.status = status;
    if (typeof percent === 'number') updState.percent = percent;
    if (message) updState.message = message;
    syncUpdateBanner();
    if (status === 'error') toast(message || 'Update failed');
    if (state.activeTab === 'guide' && state.guideMode !== 'library') renderGuide();
  };

  async function checkForApkUpdate(manual = false) {
    if (!getNative()) return;
    updState.status = 'checking';
    updState.message = 'Checking GitHub Releases...';
    if (manual && state.activeTab === 'guide' && state.guideMode !== 'library') renderGuide();
    try {
      const res = await fetch(REPO_LATEST_API, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rel = await res.json();
      const latestTag = String(rel.tag_name || '').trim();
      const latestVer = latestTag.replace(/^v/i, '');
      const apk = (rel.assets || []).find(a => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'));
      const currentVer = getInstalledVersion();
      if (apk && compareSemver(latestVer, currentVer) > 0) {
        updState.status = 'available';
        updState.latestVersion = latestVer;
        updState.apkUrl = apk.browser_download_url;
        updState.apkName = apk.name;
        updState.releaseNotes = rel.body || '';
        updState.message = `Update available: v${latestVer}`;
        updState.dismissedBanner = false;
        if (manual) toast(`Update v${latestVer} available!`);
      } else {
        updState.status = 'up_to_date';
        updState.message = `You're on the latest version (v${currentVer}).`;
        if (manual) toast(`Already up to date (v${currentVer})`);
      }
    } catch (e) {
      updState.status = 'error';
      updState.message = manual ? 'Could not check updates (offline or rate-limited).' : '';
      if (manual) toast('Update check failed — check internet');
    }
    syncUpdateBanner();
    if (state.activeTab === 'guide' && state.guideMode !== 'library') renderGuide();
  }

  document.getElementById('ubAction').addEventListener('click', () => {
    if (updState.status === 'needs_permission') {
      const n = getNative();
      if (n && typeof n.installPendingApk === 'function') n.installPendingApk();
    } else if (updState.apkUrl) {
      startApkDownload(updState.apkUrl);
    }
  });
  document.getElementById('ubDismiss').addEventListener('click', () => {
    updState.dismissedBanner = true;
    syncUpdateBanner();
  });

  /* ---------------- Service Worker & Init ---------------- */
  if (!getNative() && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  } else if (getNative()) {
    setTimeout(() => checkForApkUpdate(false), 2500);
  }

  syncTopbarIcons();
  switchTab(state.activeTab || 'today');
})();
