(() => {
  'use strict';

  const DB_NAME = 'Mis12Uvas2027DB';
  const DB_VERSION = 1;
  const MAX_GOALS = 12;

  const COLORS = [
    '#a855f7', '#6366f1', '#38bdf8', '#10b981', '#22c55e',
    '#f59e0b', '#f97316', '#ec4899', '#ef4444', '#14b8a6'
  ];

  const QUOTES = [
    'Pequeños pasos constantes vencen a la motivación de un solo día.',
    'No necesitas un año perfecto, necesitas una semana honesta.',
    'Cada uva es una promesa contigo mismo: cuídala hoy.',
    'La disciplina es el puente entre tus metas y tus logros.',
    'Lo que haces esta semana construye tu diciembre de 2027.',
    'Avanza aunque sea un 1%; el ritmo importa más que la velocidad.',
    'Cuando dudes, vuelve a leer por qué te importa.',
    'Un mal día no arruina tu racha; volver al día siguiente la fortalece.',
    'Simplifica la meta hasta que puedas dar el primer paso hoy.',
    'Tu futuro yo te agradecerá los 15 minutos que inviertas hoy.',
    'No esperes sentir ganas: actúa y las ganas llegan después.',
    'Medir tu progreso es una forma de respetarte.'
  ];

  const LEVELS = [
    { min: 0, name: 'Semilla', emoji: '🌱' },
    { min: 100, name: 'Brote', emoji: '🌿' },
    { min: 250, name: 'Vid', emoji: '🍃' },
    { min: 450, name: 'Racimo', emoji: '🍇' },
    { min: 750, name: 'Cosecha', emoji: '✨' },
    { min: 1100, name: 'Leyenda 2027', emoji: '🏆' }
  ];

  const DAY_NAMES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

  const state = {
    db: null,
    metas: [],
    hitos: [],
    habitos: [],
    checkins: [],
    checkinDay: 0, // 0 = Domingo
    activeView: 'home',
    selectedMetaId: null,
    checkinMetaId: null,
    selectedColor: COLORS[0],
    ciMotivation: 3,
    confirmCallback: null
  };

  /* -------------------- IndexedDB -------------------- */
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('metas')) {
          db.createObjectStore('metas', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('hitos')) {
          const s = db.createObjectStore('hitos', { keyPath: 'id' });
          s.createIndex('metaId', 'metaId', { unique: false });
        }
        if (!db.objectStoreNames.contains('habitos')) {
          const s = db.createObjectStore('habitos', { keyPath: 'id' });
          s.createIndex('metaId', 'metaId', { unique: false });
        }
        if (!db.objectStoreNames.contains('checkins')) {
          const s = db.createObjectStore('checkins', { keyPath: 'id' });
          s.createIndex('metaId', 'metaId', { unique: false });
          s.createIndex('semana', 'semana', { unique: false });
        }
        if (!db.objectStoreNames.contains('config')) {
          db.createObjectStore('config', { keyPath: 'clave' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function dbTx(storeName, mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error || (req && req.error));
    });
  }

  const dbGetAll = (store) => dbTx(store, 'readonly', (s) => s.getAll());
  const dbPut = (store, val) => dbTx(store, 'readwrite', (s) => s.put(val));
  const dbDelete = (store, key) => dbTx(store, 'readwrite', (s) => s.delete(key));
  const dbClear = (store) => dbTx(store, 'readwrite', (s) => s.clear());

  async function loadAllData() {
    const [metas, hitos, habitos, checkins, configs] = await Promise.all([
      dbGetAll('metas'),
      dbGetAll('hitos'),
      dbGetAll('habitos'),
      dbGetAll('checkins'),
      dbGetAll('config')
    ]);
    state.metas = metas.sort((a, b) => (a.creada || '').localeCompare(b.creada || ''));
    state.hitos = hitos;
    state.habitos = habitos;
    state.checkins = checkins.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    const dayCfg = configs.find((c) => c.clave === 'checkinDay');
    state.checkinDay = dayCfg ? Number(dayCfg.valor) : 0;
  }

  /* -------------------- Helpers -------------------- */
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function getISOWeekKey(date = new Date()) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  function getRecentWeekKeys(count = 8) {
    const keys = [];
    const now = new Date();
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i * 7);
      keys.push(getISOWeekKey(d));
    }
    return keys;
  }

  function computeGoalStreak(metaId) {
    const weeks = new Set(state.checkins.filter((c) => c.metaId === metaId).map((c) => c.semana));
    if (weeks.size === 0) return 0;
    let streak = 0;
    const now = new Date();
    // Start from current week; if not yet checked in this week, allow streak from last week
    let offset = weeks.has(getISOWeekKey(now)) ? 0 : 1;
    while (offset < 104) {
      const d = new Date(now);
      d.setDate(now.getDate() - offset * 7);
      const wk = getISOWeekKey(d);
      if (weeks.has(wk)) {
        streak++;
        offset++;
      } else {
        break;
      }
    }
    return streak;
  }

  function computeTotalProgress() {
    if (state.metas.length === 0) return 0;
    const sum = state.metas.reduce((acc, m) => acc + (Number(m.progreso) || 0), 0);
    return Math.round(sum / state.metas.length);
  }

  function computeXP() {
    const msDone = state.hitos.filter((h) => h.completado).length;
    const habitChecks = state.habitos.reduce((acc, h) => {
      const map = h.completadosSemana || {};
      return acc + Object.values(map).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
    }, 0);
    const totalProg = state.metas.reduce((acc, m) => acc + (Number(m.progreso) || 0), 0);
    return (
      state.metas.length * 25 +
      state.checkins.length * 40 +
      msDone * 20 +
      habitChecks * 10 +
      Math.round(totalProg * 0.5)
    );
  }

  function getLevel(xp) {
    let idx = 0;
    for (let i = 0; i < LEVELS.length; i++) {
      if (xp >= LEVELS[i].min) idx = i;
    }
    return { level: idx + 1, ...LEVELS[idx] };
  }

  function getYearElapsed2027() {
    const start = new Date('2027-01-01T00:00:00');
    const end = new Date('2027-12-31T23:59:59');
    const now = new Date();
    if (now < start) return 0;
    if (now > end) return 100;
    return Math.round(((now - start) / (end - start)) * 100);
  }

  function formatDateEs(isoDate) {
    if (!isoDate) return '';
    const d = new Date(isoDate.length === 10 ? isoDate + 'T12:00:00' : isoDate);
    if (Number.isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function isCheckinDue() {
    if (state.metas.length === 0) return false;
    const thisWeek = getISOWeekKey();
    const pendingGoals = state.metas.filter((m) =>
      !state.checkins.some((c) => c.metaId === m.id && c.semana === thisWeek)
    );
    if (pendingGoals.length === 0) return false;
    const todayIsDay = new Date().getDay() === state.checkinDay;
    const hasAnyOld = state.metas.some((m) => {
      const last = state.checkins.find((c) => c.metaId === m.id);
      if (!last) return true;
      const daysAgo = (Date.now() - new Date(last.fecha).getTime()) / 86400000;
      return daysAgo >= 7;
    });
    return todayIsDay || hasAnyOld;
  }

  function getRecommendedAction() {
    if (state.metas.length === 0) {
      return 'Agrega tu primera meta con el botón "+ Agregar meta" para iniciar tus 12 uvas.';
    }
    const thisWeek = getISOWeekKey();
    const pendingCI = state.metas.find((m) =>
      !state.checkins.some((c) => c.metaId === m.id && c.semana === thisWeek)
    );
    if (pendingCI) {
      return `Haz el check-in semanal de "${pendingCI.titulo}".`;
    }
    const pendingMs = state.hitos.find((h) => !h.completado);
    if (pendingMs) {
      const m = state.metas.find((g) => g.id === pendingMs.metaId);
      return `Avanza el hito "${pendingMs.titulo}"${m ? ` en "${m.titulo}"` : ''}.`;
    }
    if (state.metas.length < MAX_GOALS) {
      return `Llevas ${state.metas.length} de 12 uvas. Cuando quieras, añade otra meta.`;
    }
    return '¡Excelente ritmo! Mantén tus hábitos semanales activos esta semana.';
  }

  function setRing(el, radius, percent) {
    if (!el) return;
    const circ = 2 * Math.PI * radius;
    el.style.strokeDasharray = `${circ}`;
    const clamped = Math.max(0, Math.min(100, percent));
    el.style.strokeDashoffset = `${circ - (clamped / 100) * circ}`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }
  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function askConfirm(title, message, onOk) {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    state.confirmCallback = onOk;
    openModal('modal-confirm');
  }

  /* -------------------- Rendering -------------------- */
  function renderHeaderAndQuote() {
    const now = new Date();
    document.getElementById('header-date').textContent = now.toLocaleDateString('es-MX', {
      weekday: 'long', day: 'numeric', month: 'long'
    });
    const dayOfYear = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000);
    document.getElementById('quote-text').textContent = `“${QUOTES[dayOfYear % QUOTES.length]}”`;
  }

  function renderHome() {
    const totalPct = computeTotalProgress();
    const xp = computeXP();
    const lvl = getLevel(xp);
    const bestStreak = state.metas.reduce((max, m) => Math.max(max, computeGoalStreak(m.id)), 0);

    document.getElementById('hero-percent').textContent = `${totalPct}%`;
    setRing(document.getElementById('hero-ring-circle'), 58, totalPct);

    document.getElementById('level-emoji').textContent = lvl.emoji;
    document.getElementById('level-name').textContent = lvl.name;
    document.getElementById('level-xp').textContent = `${xp} XP · Nivel ${lvl.level}`;

    document.getElementById('stat-goals-count').textContent = `${state.metas.length}/${MAX_GOALS}`;
    document.getElementById('stat-best-streak').textContent = `${bestStreak} sem`;
    document.getElementById('stat-checkins-count').textContent = `${state.checkins.length}`;
    document.getElementById('next-action-text').textContent = getRecommendedAction();
    document.getElementById('slots-subtitle').textContent = `${state.metas.length} de ${MAX_GOALS} espacios ocupados`;

    const addTopBtn = document.getElementById('btn-add-goal-top');
    addTopBtn.classList.toggle('hidden', state.metas.length >= MAX_GOALS);

    // Reminder banner & nav dot
    const due = isCheckinDue();
    const banner = document.getElementById('reminder-banner');
    const dot = document.getElementById('nav-checkin-dot');
    banner.classList.toggle('hidden', !due);
    dot.classList.toggle('hidden', !due);
    if (due) {
      const thisWeek = getISOWeekKey();
      const pending = state.metas.filter((m) =>
        !state.checkins.some((c) => c.metaId === m.id && c.semana === thisWeek)
      ).length;
      document.getElementById('reminder-title').textContent =
        new Date().getDay() === state.checkinDay ? 'Hoy toca check-in' : 'Check-in semanal pendiente';
      document.getElementById('reminder-sub').textContent =
        `Tienes ${pending} ${pending === 1 ? 'meta' : 'metas'} sin registrar esta semana.`;
    }

    // 12 Slots Grid
    const grid = document.getElementById('goals-grid');
    grid.innerHTML = '';

    for (let i = 0; i < MAX_GOALS; i++) {
      const meta = state.metas[i];
      if (meta) {
        const habit = state.habitos.find((h) => h.metaId === meta.id);
        const streak = computeGoalStreak(meta.id);
        const prog = Math.round(Number(meta.progreso) || 0);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'goal-card';
        card.style.setProperty('--card-color', meta.color || COLORS[0]);
        card.style.animationDelay = `${Math.min(i * 25, 250)}ms`;
        card.innerHTML = `
          <div class="goal-card-top">
            <span class="grape-num">Uva #${i + 1}</span>
            <span class="meta-badge">${escapeHtml(meta.categoria)}</span>
          </div>
          <h3 class="goal-card-title">${escapeHtml(meta.titulo)}</h3>
          ${habit ? `<div class="goal-card-habit">↻ ${escapeHtml(habit.descripcion)}</div>` : ''}
          <div class="goal-card-foot">
            <div class="progress-bar-wrap">
              <div class="progress-bar-fill" style="width:${prog}%"></div>
            </div>
            <div class="goal-card-stats">
              <strong>${prog}%</strong>
              <span>${streak > 0 ? `🔥 ${streak} sem` : formatDateEs(meta.fechaLimite)}</span>
            </div>
          </div>
        `;
        card.addEventListener('click', () => openGoalDetail(meta.id));
        grid.appendChild(card);
      } else {
        const empty = document.createElement('button');
        empty.type = 'button';
        empty.className = 'slot-empty';
        empty.innerHTML = `
          <span class="slot-plus">+</span>
          <span class="slot-label">Agregar meta</span>
          <span class="slot-idx">Espacio ${i + 1}</span>
        `;
        empty.addEventListener('click', () => openGoalForm(null));
        grid.appendChild(empty);
      }
    }
  }

  function renderCheckinView() {
    const empty = document.getElementById('checkin-empty');
    const content = document.getElementById('checkin-content');
    const week = getISOWeekKey();
    document.getElementById('checkin-week-label').textContent = `Semana ${week}`;

    if (state.metas.length === 0) {
      empty.classList.remove('hidden');
      content.classList.add('hidden');
      return;
    }
    empty.classList.add('hidden');
    content.classList.remove('hidden');

    if (!state.checkinMetaId || !state.metas.some((m) => m.id === state.checkinMetaId)) {
      state.checkinMetaId = state.metas[0].id;
    }

    const pills = document.getElementById('checkin-goal-pills');
    pills.innerHTML = '';
    state.metas.forEach((m) => {
      const done = state.checkins.some((c) => c.metaId === m.id && c.semana === week);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ci-pill${m.id === state.checkinMetaId ? ' active' : ''}${done ? ' done' : ''}`;
      btn.innerHTML = `<span class="color-dot" style="background:${m.color}"></span><span>${escapeHtml(m.titulo)}</span>`;
      btn.addEventListener('click', () => {
        state.checkinMetaId = m.id;
        renderCheckinView();
      });
      pills.appendChild(btn);
    });

    const meta = state.metas.find((m) => m.id === state.checkinMetaId);
    const streak = computeGoalStreak(meta.id);
    const existing = state.checkins.find((c) => c.metaId === meta.id && c.semana === week);

    document.getElementById('ci-dot').style.background = meta.color;
    document.getElementById('ci-goal-title').textContent = meta.titulo;
    document.getElementById('ci-goal-meta').textContent = `${meta.categoria} · Límite ${formatDateEs(meta.fechaLimite)}`;
    document.getElementById('ci-streak-pill').textContent = `🔥 ${streak} sem`;

    document.getElementById('ci-que-hice').value = existing ? existing.queHice : '';
    document.getElementById('ci-que-freno').value = existing ? existing.queFreno : '';
    const progVal = existing ? Number(existing.avance) : Math.round(Number(meta.progreso) || 0);
    document.getElementById('ci-avance').value = progVal;
    document.getElementById('ci-avance-val').textContent = `${progVal}%`;
    state.ciMotivation = existing ? Number(existing.motivacion) : 3;
    updateMotivationButtons();

    // History list for selected goal
    const hist = state.checkins.filter((c) => c.metaId === meta.id).slice(0, 8);
    const list = document.getElementById('ci-history-list');
    if (hist.length === 0) {
      list.innerHTML = '<p class="muted-sm">Aún no hay check-ins para esta meta.</p>';
    } else {
      list.innerHTML = hist.map((c) => `
        <div class="history-item">
          <div class="history-top">
            <span>${escapeHtml(c.semana)} · ${formatDateEs(c.fecha)}</span>
            <strong>${c.avance}% · Motivación ${c.motivacion}/5</strong>
          </div>
          <p class="history-text">${escapeHtml(c.queHice)}</p>
          ${c.queFreno ? `<p class="history-blocker">Freno: ${escapeHtml(c.queFreno)}</p>` : ''}
        </div>
      `).join('');
    }
  }

  function updateMotivationButtons() {
    document.querySelectorAll('#ci-motivation .mot-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.val) === state.ciMotivation);
    });
  }

  function renderProgressView() {
    const empty = document.getElementById('progress-empty');
    const content = document.getElementById('progress-content');
    if (state.metas.length === 0) {
      empty.classList.remove('hidden');
      content.classList.add('hidden');
      return;
    }
    empty.classList.add('hidden');
    content.classList.remove('hidden');

    const totalPct = computeTotalProgress();
    document.getElementById('prog-ring-percent').textContent = `${totalPct}%`;
    setRing(document.getElementById('prog-ring-circle'), 50, totalPct);

    const avgMot = state.checkins.length
      ? (state.checkins.reduce((a, c) => a + Number(c.motivacion || 0), 0) / state.checkins.length).toFixed(1) + '/5'
      : '—';
    const msDone = state.hitos.filter((h) => h.completado).length;
    document.getElementById('prog-avg-mot').textContent = avgMot;
    document.getElementById('prog-milestones').textContent = `${msDone}/${state.hitos.length}`;
    document.getElementById('prog-year-elapsed').textContent = `${getYearElapsed2027()}%`;

    // Goals Bar Chart
    const barsEl = document.getElementById('chart-bars-goals');
    barsEl.innerHTML = state.metas.map((m) => {
      const p = Math.round(Number(m.progreso) || 0);
      return `
        <div class="bar-row">
          <div class="bar-row-top">
            <span class="bar-row-title">${escapeHtml(m.titulo)}</span>
            <strong>${p}%</strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${p}%; background:${m.color || COLORS[0]}"></div>
          </div>
        </div>
      `;
    }).join('');

    // Weekly activity bar chart
    const weeks = getRecentWeekKeys(8);
    const counts = weeks.map((w) => state.checkins.filter((c) => c.semana === w).length);
    const maxCount = Math.max(1, ...counts);
    const weekChart = document.getElementById('chart-bars-weeks');
    weekChart.innerHTML = weeks.map((w, i) => {
      const hPct = Math.round((counts[i] / maxCount) * 100);
      const shortLbl = w.split('-W')[1];
      return `
        <div class="week-col">
          <span class="week-bar-val">${counts[i]}</span>
          <div class="week-bar" style="height:${counts[i] === 0 ? 4 : Math.max(14, hPct)}%"></div>
          <span class="week-lbl">S${shortLbl}</span>
        </div>
      `;
    }).join('');
  }

  function renderAll() {
    renderHeaderAndQuote();
    renderHome();
    if (state.activeView === 'checkin') renderCheckinView();
    if (state.activeView === 'progress') renderProgressView();
  }

  /* -------------------- Views -------------------- */
  function switchView(view) {
    state.activeView = view;
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.getElementById(`view-${view}`).classList.add('active');
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === view);
    });
    if (view === 'home') renderHome();
    if (view === 'checkin') renderCheckinView();
    if (view === 'progress') renderProgressView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* -------------------- Goal Form (Add/Edit) -------------------- */
  function buildColorPicker() {
    const wrap = document.getElementById('gf-colors');
    wrap.innerHTML = '';
    COLORS.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `color-swatch${c === state.selectedColor ? ' active' : ''}`;
      b.style.background = c;
      b.setAttribute('aria-label', `Color ${c}`);
      b.addEventListener('click', () => {
        state.selectedColor = c;
        wrap.querySelectorAll('.color-swatch').forEach((s) => s.classList.remove('active'));
        b.classList.add('active');
      });
      wrap.appendChild(b);
    });
  }

  function openGoalForm(metaId) {
    if (!metaId && state.metas.length >= MAX_GOALS) {
      showToast('Ya tienes las 12 metas ocupadas.');
      return;
    }
    const isEdit = Boolean(metaId);
    const meta = isEdit ? state.metas.find((m) => m.id === metaId) : null;

    document.getElementById('goal-form-title').textContent = isEdit ? 'Editar meta' : 'Agregar meta';
    document.getElementById('gf-submit').textContent = isEdit ? 'Guardar cambios' : 'Agregar meta';
    document.getElementById('gf-id').value = meta ? meta.id : '';
    document.getElementById('gf-titulo').value = meta ? meta.titulo : '';
    document.getElementById('gf-categoria').value = meta ? meta.categoria : 'Salud';
    document.getElementById('gf-fecha').value = meta ? meta.fechaLimite : '2027-12-31';
    document.getElementById('gf-porque').value = meta ? meta.porqueImporta : '';
    document.getElementById('gf-habito').value = '';
    document.getElementById('gf-habit-wrap').classList.toggle('hidden', isEdit);

    state.selectedColor = meta ? meta.color : COLORS[state.metas.length % COLORS.length];
    buildColorPicker();
    openModal('modal-goal-form');
  }

  async function handleGoalFormSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('gf-id').value;
    const titulo = document.getElementById('gf-titulo').value.trim();
    const categoria = document.getElementById('gf-categoria').value;
    const fechaLimite = document.getElementById('gf-fecha').value;
    const porqueImporta = document.getElementById('gf-porque').value.trim();
    const habitoTxt = document.getElementById('gf-habito').value.trim();

    if (!titulo || !porqueImporta) return;

    if (id) {
      const existing = state.metas.find((m) => m.id === id);
      if (!existing) return;
      const updated = {
        ...existing,
        titulo,
        categoria,
        color: state.selectedColor,
        fechaLimite,
        porqueImporta
      };
      await dbPut('metas', updated);
      showToast('Meta actualizada');
    } else {
      if (state.metas.length >= MAX_GOALS) {
        showToast('Máximo 12 metas permitidas.');
        return;
      }
      const newId = uid();
      const meta = {
        id: newId,
        titulo,
        categoria,
        color: state.selectedColor,
        fechaLimite,
        porqueImporta,
        creada: new Date().toISOString(),
        progreso: 0,
        racha: 0
      };
      await dbPut('metas', meta);

      if (habitoTxt) {
        await dbPut('habitos', {
          id: uid(),
          metaId: newId,
          descripcion: habitoTxt,
          frecuencia: 3,
          completadosSemana: {}
        });
      }
      showToast('Meta agregada');
    }

    await loadAllData();
    closeModal('modal-goal-form');
    renderAll();
    if (id && state.selectedMetaId === id && !document.getElementById('modal-goal-detail').classList.contains('hidden')) {
      openGoalDetail(id);
    }
  }

  /* -------------------- Goal Detail -------------------- */
  function openGoalDetail(metaId) {
    const meta = state.metas.find((m) => m.id === metaId);
    if (!meta) return;
    state.selectedMetaId = metaId;

    const prog = Math.round(Number(meta.progreso) || 0);
    const streak = computeGoalStreak(meta.id);

    document.getElementById('gd-dot').style.background = meta.color;
    document.getElementById('gd-title').textContent = meta.titulo;
    document.getElementById('gd-category').textContent = meta.categoria;
    document.getElementById('gd-streak').textContent = `🔥 ${streak} sem`;
    document.getElementById('gd-deadline').textContent = `Fecha límite: ${formatDateEs(meta.fechaLimite)}`;
    document.getElementById('gd-why').textContent = `“${meta.porqueImporta}”`;
    document.getElementById('gd-percent').textContent = `${prog}%`;

    const ring = document.getElementById('gd-ring-circle');
    ring.style.stroke = meta.color;
    setRing(ring, 40, prog);

    renderGoalHabit(meta.id);
    renderGoalMilestones(meta.id);
    renderGoalMiniChart(meta.id, meta.color);

    openModal('modal-goal-detail');
  }

  function renderGoalHabit(metaId) {
    const wrap = document.getElementById('gd-habit-view');
    const habit = state.habitos.find((h) => h.metaId === metaId);
    if (!habit) {
      wrap.innerHTML = '<p class="muted-sm">Define un hábito semanal concreto para sostener esta meta.</p>';
      return;
    }
    const week = getISOWeekKey();
    const doneDays = (habit.completadosSemana && habit.completadosSemana[week]) || [];
    wrap.innerHTML = `
      <p style="margin:0; font-size:0.88rem; font-weight:600;">${escapeHtml(habit.descripcion)}</p>
      <p class="muted-sm" style="margin-top:2px;">Esta semana: ${doneDays.length}/${habit.frecuencia} días</p>
      <div class="habit-days">
        ${DAY_NAMES.map((d, idx) => `
          <button type="button" class="day-btn${doneDays.includes(idx) ? ' done' : ''}" data-day="${idx}">${d}</button>
        `).join('')}
      </div>
    `;
    wrap.querySelectorAll('.day-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const day = Number(btn.dataset.day);
        const map = { ...(habit.completadosSemana || {}) };
        const arr = Array.isArray(map[week]) ? [...map[week]] : [];
        const i = arr.indexOf(day);
        if (i >= 0) arr.splice(i, 1);
        else arr.push(day);
        map[week] = arr;
        const updated = { ...habit, completadosSemana: map };
        await dbPut('habitos', updated);
        await loadAllData();
        renderGoalHabit(metaId);
        renderHome();
      });
    });
  }

  function renderGoalMilestones(metaId) {
    const items = state.hitos.filter((h) => h.metaId === metaId);
    const done = items.filter((h) => h.completado).length;
    document.getElementById('gd-milestones-count').textContent = `${done}/${items.length}`;
    const list = document.getElementById('gd-milestones-list');
    if (items.length === 0) {
      list.innerHTML = '<li class="muted-sm">Sin hitos todavía. Divide tu meta en pasos claros.</li>';
      return;
    }
    list.innerHTML = '';
    items.forEach((h) => {
      const li = document.createElement('li');
      li.className = `milestone-item${h.completado ? ' done' : ''}`;
      li.innerHTML = `
        <input type="checkbox" ${h.completado ? 'checked' : ''} aria-label="Completar hito" />
        <span>${escapeHtml(h.titulo)}</span>
        <button type="button" class="ms-del" title="Eliminar hito" aria-label="Eliminar hito">✕</button>
      `;
      li.querySelector('input').addEventListener('change', async (e) => {
        await dbPut('hitos', { ...h, completado: e.target.checked });
        await loadAllData();
        renderGoalMilestones(metaId);
        renderHome();
      });
      li.querySelector('.ms-del').addEventListener('click', async () => {
        await dbDelete('hitos', h.id);
        await loadAllData();
        renderGoalMilestones(metaId);
        renderHome();
      });
      list.appendChild(li);
    });
  }

  function renderGoalMiniChart(metaId, color) {
    const el = document.getElementById('gd-chart');
    const hist = state.checkins
      .filter((c) => c.metaId === metaId)
      .slice(0, 6)
      .reverse();
    if (hist.length === 0) {
      el.innerHTML = '<p class="muted-sm">Registra tu primer check-in para ver la gráfica de evolución.</p>';
      return;
    }
    el.innerHTML = `
      <div class="week-chart" style="grid-template-columns: repeat(${hist.length}, 1fr); height: 100px;">
        ${hist.map((c) => `
          <div class="week-col">
            <span class="week-bar-val">${c.avance}%</span>
            <div class="week-bar" style="height:${Math.max(8, Number(c.avance))}%; background:${color}"></div>
            <span class="week-lbl">S${escapeHtml(c.semana.split('-W')[1])}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  async function deleteGoalCascade(metaId) {
    const hitosDel = state.hitos.filter((h) => h.metaId === metaId);
    const habitosDel = state.habitos.filter((h) => h.metaId === metaId);
    const checkinsDel = state.checkins.filter((c) => c.metaId === metaId);
    await dbDelete('metas', metaId);
    for (const h of hitosDel) await dbDelete('hitos', h.id);
    for (const hb of habitosDel) await dbDelete('habitos', hb.id);
    for (const c of checkinsDel) await dbDelete('checkins', c.id);
    if (state.checkinMetaId === metaId) state.checkinMetaId = null;
    await loadAllData();
    closeModal('modal-goal-detail');
    renderAll();
    showToast('Meta eliminada');
  }

  /* -------------------- Backup JSON -------------------- */
  async function exportJSON() {
    const payload = {
      app: 'Mis 12 Uvas 2027',
      version: 1,
      exportado: new Date().toISOString(),
      data: {
        metas: state.metas,
        hitos: state.hitos,
        habitos: state.habitos,
        checkins: state.checkins,
        config: [{ clave: 'checkinDay', valor: state.checkinDay }]
      }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mis-12-uvas-2027-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Respaldo JSON exportado');
  }

  async function importJSONFile(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const data = parsed.data || parsed;
      if (!Array.isArray(data.metas)) {
        showToast('El archivo no tiene un formato válido.');
        return;
      }
      askConfirm(
        'Importar respaldo',
        `Se reemplazarán tus datos actuales por ${data.metas.length} metas del archivo. ¿Continuar?`,
        async () => {
          await Promise.all([
            dbClear('metas'), dbClear('hitos'), dbClear('habitos'), dbClear('checkins'), dbClear('config')
          ]);
          for (const m of data.metas.slice(0, MAX_GOALS)) await dbPut('metas', m);
          for (const h of (data.hitos || [])) await dbPut('hitos', h);
          for (const hb of (data.habitos || [])) await dbPut('habitos', hb);
          for (const c of (data.checkins || [])) await dbPut('checkins', c);
          for (const cfg of (data.config || [])) await dbPut('config', cfg);
          await loadAllData();
          closeModal('modal-backup');
          renderAll();
          showToast('Respaldo restaurado');
        }
      );
    } catch {
      showToast('No se pudo leer el archivo JSON.');
    }
  }

  /* -------------------- Events -------------------- */
  function bindEvents() {
    // Bottom nav
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.addEventListener('click', () => switchView(b.dataset.view));
    });

    // Add goal buttons
    document.getElementById('btn-add-goal-top').addEventListener('click', () => openGoalForm(null));
    document.getElementById('btn-checkin-add-goal').addEventListener('click', () => openGoalForm(null));
    document.getElementById('btn-progress-add-goal').addEventListener('click', () => openGoalForm(null));

    // Reminder CTA
    document.getElementById('btn-reminder-go').addEventListener('click', () => switchView('checkin'));

    // Close modals
    document.querySelectorAll('[data-close]').forEach((b) => {
      b.addEventListener('click', () => closeModal(b.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd && bd.id !== 'modal-confirm') bd.classList.add('hidden');
      });
    });

    // Confirm modal
    document.getElementById('confirm-cancel').addEventListener('click', () => {
      state.confirmCallback = null;
      closeModal('modal-confirm');
    });
    document.getElementById('confirm-ok').addEventListener('click', async () => {
      const fn = state.confirmCallback;
      state.confirmCallback = null;
      closeModal('modal-confirm');
      if (fn) await fn();
    });

    // Goal form submit
    document.getElementById('goal-form').addEventListener('submit', handleGoalFormSubmit);

    // Goal detail actions
    document.getElementById('gd-btn-edit').addEventListener('click', () => {
      openGoalForm(state.selectedMetaId);
    });
    document.getElementById('gd-btn-checkin').addEventListener('click', () => {
      state.checkinMetaId = state.selectedMetaId;
      closeModal('modal-goal-detail');
      switchView('checkin');
    });
    document.getElementById('gd-btn-delete').addEventListener('click', () => {
      const meta = state.metas.find((m) => m.id === state.selectedMetaId);
      if (!meta) return;
      askConfirm(
        'Eliminar meta',
        `¿Seguro que deseas eliminar "${meta.titulo}" junto con sus hitos, hábito y check-ins?`,
        () => deleteGoalCascade(meta.id)
      );
    });

    // Habit editor
    document.getElementById('gd-btn-edit-habit').addEventListener('click', () => {
      const habit = state.habitos.find((h) => h.metaId === state.selectedMetaId);
      document.getElementById('hf-desc').value = habit ? habit.descripcion : '';
      document.getElementById('hf-freq').value = habit ? habit.frecuencia : 3;
      openModal('modal-habit');
    });
    document.getElementById('habit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const desc = document.getElementById('hf-desc').value.trim();
      const freq = Math.max(1, Math.min(7, Number(document.getElementById('hf-freq').value) || 3));
      if (!desc) return;
      const existing = state.habitos.find((h) => h.metaId === state.selectedMetaId);
      await dbPut('habitos', {
        id: existing ? existing.id : uid(),
        metaId: state.selectedMetaId,
        descripcion: desc,
        frecuencia: freq,
        completadosSemana: existing ? (existing.completadosSemana || {}) : {}
      });
      await loadAllData();
      closeModal('modal-habit');
      renderGoalHabit(state.selectedMetaId);
      renderHome();
      showToast('Hábito guardado');
    });

    // Add milestone
    document.getElementById('gd-milestone-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('gd-milestone-input');
      const titulo = input.value.trim();
      if (!titulo || !state.selectedMetaId) return;
      await dbPut('hitos', {
        id: uid(),
        metaId: state.selectedMetaId,
        titulo,
        completado: false,
        creada: new Date().toISOString()
      });
      input.value = '';
      await loadAllData();
      renderGoalMilestones(state.selectedMetaId);
      renderHome();
      showToast('Hito añadido');
    });

    // Check-in range & motivation
    document.getElementById('ci-avance').addEventListener('input', (e) => {
      document.getElementById('ci-avance-val').textContent = `${e.target.value}%`;
    });
    document.querySelectorAll('#ci-motivation .mot-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.ciMotivation = Number(b.dataset.val);
        updateMotivationButtons();
      });
    });

    // Check-in submit
    document.getElementById('checkin-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const meta = state.metas.find((m) => m.id === state.checkinMetaId);
      if (!meta) return;
      const week = getISOWeekKey();
      const existing = state.checkins.find((c) => c.metaId === meta.id && c.semana === week);
      const avance = Number(document.getElementById('ci-avance').value);
      const queHice = document.getElementById('ci-que-hice').value.trim();
      const queFreno = document.getElementById('ci-que-freno').value.trim();
      if (!queHice) return;

      await dbPut('checkins', {
        id: existing ? existing.id : uid(),
        metaId: meta.id,
        semana: week,
        fecha: new Date().toISOString(),
        queHice,
        queFreno,
        avance,
        motivacion: state.ciMotivation
      });

      const tempStreak = computeGoalStreak(meta.id);
      await dbPut('metas', {
        ...meta,
        progreso: avance,
        racha: Math.max(1, tempStreak),
        ultimoCheckIn: new Date().toISOString()
      });

      await loadAllData();
      renderCheckinView();
      renderHome();
      showToast('Check-in guardado');
    });

    // Backup & settings
    document.getElementById('btn-backup').addEventListener('click', () => {
      document.getElementById('cfg-checkin-day').value = String(state.checkinDay);
      openModal('modal-backup');
    });
    document.getElementById('cfg-checkin-day').addEventListener('change', async (e) => {
      state.checkinDay = Number(e.target.value);
      await dbPut('config', { clave: 'checkinDay', valor: state.checkinDay });
      renderHome();
      showToast('Día de recordatorio actualizado');
    });
    document.getElementById('btn-export-json').addEventListener('click', exportJSON);
    document.getElementById('input-import-json').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) importJSONFile(file);
      e.target.value = '';
    });
    document.getElementById('btn-reset-all').addEventListener('click', () => {
      askConfirm(
        'Borrar todos los datos',
        '¿Estás seguro? Se eliminarán tus metas, hitos, hábitos y check-ins guardados en este dispositivo.',
        async () => {
          await Promise.all([
            dbClear('metas'), dbClear('hitos'), dbClear('habitos'), dbClear('checkins'), dbClear('config')
          ]);
          state.selectedMetaId = null;
          state.checkinMetaId = null;
          await loadAllData();
          closeModal('modal-backup');
          renderAll();
          showToast('Datos borrados');
        }
      );
    });
  }

  /* -------------------- Init -------------------- */
  function registerServiceWorker() {
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      const register = () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
          console.warn('No se pudo registrar el service worker:', err);
        });
      };
      if (document.readyState === 'complete') register();
      else window.addEventListener('load', register);
    }
  }

  async function init() {
    try {
      state.db = await openDB();
      await loadAllData();
      bindEvents();
      renderAll();
      registerServiceWorker();
    } catch (err) {
      console.error(err);
      showToast('Error al abrir el almacenamiento local.');
    }
  }

  init();
})();
