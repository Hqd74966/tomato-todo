(function() {
  'use strict';

  // ── State ─────────────────────────────────────────────────────────────────
  const timer = new PomodoroTimer();
  let settings = {};
  let tasks = [];
  let statistics = { sessions: [], dailyGoal: 8 };
  let activeTaskId = null;
  let sessionCount = 0;       // completed focus sessions in current cycle
  let currentTab = 'timer';
  let ringAnimFrame = null;
  let ringStartOffset = 0;   // for smooth ring animation tracking

  // DOM refs
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);

  // ── Initialization ────────────────────────────────────────────────────────

  async function init() {
    // Load persisted data
    settings = await api.storeGet('settings');
    const taskData = await api.storeGet('tasks');
    tasks = taskData.tasks || [];
    activeTaskId = taskData.activeTaskId || null;
    statistics = await api.storeGet('statistics');

    applySettings();
    renderTasks();
    renderStats();
    updateTimerUI();
    updateControlsVisibility();

    // Tray commands
    api.onTrayCommand((cmd) => {
      if (cmd === 'start-focus') startFocusSession();
      else if (cmd === 'toggle-pause') togglePause();
    });
  }

  // Shorthand for electronAPI
  const api = window.electronAPI;

  // ── Tab Switching ─────────────────────────────────────────────────────────

  function switchTab(name) {
    currentTab = name;
    $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    $$('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
    if (name === 'stats') renderStats();
    if (name === 'settings') renderSettings();
  }

  document.getElementById('tab-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (btn) switchTab(btn.dataset.tab);
  });

  // ── Timer UI ──────────────────────────────────────────────────────────────

  const RING_CIRCUMFERENCE = 2 * Math.PI * 88; // ≈ 553

  function updateTimerUI() {
    const mins = Math.floor(timer.remainingSeconds / 60);
    const secs = timer.remainingSeconds % 60;
    $('#timer-display').textContent =
      String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function updateRingProgress(fraction) {
    const ring = $('#ring-progress');
    const offset = RING_CIRCUMFERENCE * (1 - fraction);
    ring.style.strokeDashoffset = offset;
  }

  function animateRing() {
    if (timer.state !== 'running') {
      ringAnimFrame = null;
      return;
    }
    const fraction = timer.getProgressMs();
    updateRingProgress(fraction);
    ringAnimFrame = requestAnimationFrame(animateRing);
  }

  timer.onTick = (remaining) => {
    updateTimerUI();
    if (!ringAnimFrame) {
      // Ensure ring is in sync on first tick
      updateRingProgress(timer.getProgress());
      ringAnimFrame = requestAnimationFrame(animateRing);
    }
  };

  timer.onComplete = (mode) => {
    if (ringAnimFrame) { cancelAnimationFrame(ringAnimFrame); ringAnimFrame = null; }
    updateRingProgress(1);
    updateTimerUI();
    onSessionComplete(mode);
  };

  // ── Timer Controls ───────────────────────────────────────────────────────

  function startFocusSession() {
    if (timer.state === 'paused') {
      timer.resume();
    } else {
      timer.stop();
      sessionCount = getTodayFocusCount() % settings.longBreakInterval;
      timer.start('focus', settings.focusDuration);
    }
    updateControlsVisibility();
    updateTimerModeUI();
    updateSessionIndicator();
    ringAnimFrame = requestAnimationFrame(animateRing);
  }

  function startBreakSession(type) {
    timer.stop();
    timer.start(type, type === 'longBreak' ? settings.longBreakDuration : settings.shortBreakDuration);
    updateControlsVisibility();
    updateTimerModeUI();
    updateSessionIndicator();
    ringAnimFrame = requestAnimationFrame(animateRing);
  }

  function togglePause() {
    if (timer.state === 'running') {
      timer.pause();
      if (ringAnimFrame) { cancelAnimationFrame(ringAnimFrame); ringAnimFrame = null; }
    } else if (timer.state === 'paused') {
      timer.resume();
      ringAnimFrame = requestAnimationFrame(animateRing);
    }
    updateControlsVisibility();
  }

  function stopTimer() {
    timer.stop();
    if (ringAnimFrame) { cancelAnimationFrame(ringAnimFrame); ringAnimFrame = null; }
    updateRingProgress(0);
    updateTimerUI();
    updateTimerModeUI();
    updateSessionIndicator();
    updateControlsVisibility();
  }

  function skipSession() {
    if (timer.state === 'idle') return;
    timer.stop();
    if (ringAnimFrame) { cancelAnimationFrame(ringAnimFrame); ringAnimFrame = null; }
    updateRingProgress(1);
    updateTimerUI();
    onSessionComplete(timer.mode);
  }

  function updateTimerModeUI() {
    const mode = timer.mode;
    const labels = { focus: '专注', shortBreak: '短休息', longBreak: '长休息' };
    const colors = { focus: 'var(--accent-focus)', shortBreak: 'var(--accent-break)', longBreak: 'var(--accent-long)' };
    const ring = $('#ring-progress');

    $('#timer-mode').textContent = labels[mode] || '专注';
    $('#timer-mode').style.color = colors[mode] || colors.focus;
    ring.style.stroke = colors[mode] || colors.focus;

    // Update ring gradient
    if (mode === 'focus') {
      ring.style.stroke = 'url(#ring-gradient-focus)';
    } else {
      ring.style.stroke = 'url(#ring-gradient-break)';
    }
  }

  function updateSessionIndicator() {
    if (timer.mode === 'focus' || (timer.mode === 'focus' && timer.state === 'idle')) {
      const current = (sessionCount % settings.longBreakInterval) + 1;
      $('#session-indicator').textContent = `第 ${current} / ${settings.longBreakInterval} 轮`;
    } else {
      $('#session-indicator').textContent = timer.mode === 'longBreak' ? '长休息' : '短休息';
    }
  }

  function updateControlsVisibility() {
    const running = timer.state === 'running';
    const paused = timer.state === 'paused';
    const idle = timer.state === 'idle';
    const isBreak = timer.mode !== 'focus' && !idle;

    // Start button: show when idle or paused
    $('#btn-start').classList.toggle('hidden', running);
    $('#btn-start').textContent = paused ? '继续' : (idle && (timer.mode === 'shortBreak' || timer.mode === 'longBreak') ? '开始休息' : '开始专注');
    $('#btn-pause').classList.toggle('hidden', !running);
    $('#btn-stop').classList.toggle('hidden', idle);
    $('#btn-skip').classList.toggle('hidden', idle);
  }

  function updateActiveTaskLabel() {
    if (timer.mode === 'focus' && activeTaskId && (timer.state === 'running' || timer.state === 'paused')) {
      const task = tasks.find(t => t.id === activeTaskId);
      if (task) {
        $('#active-task-label').textContent = `正在: ${task.title}`;
        return;
      }
    }
    $('#active-task-label').textContent = '';
  }

  // ── Session Completion ────────────────────────────────────────────────────

  async function onSessionComplete(mode) {
    updateTimerModeUI();
    updateSessionIndicator();
    updateControlsVisibility();

    // Play sound
    playBeep();

    // Notify
    const titles = { focus: '专注完成！', shortBreak: '休息结束', longBreak: '长休息结束' };
    const bodies = { focus: '休息一下吧~', shortBreak: '继续加油！', longBreak: '继续加油！' };
    if (settings.notificationEnabled) {
      api.showNotification(titles[mode] || '', bodies[mode] || '', settings.soundEnabled);
    }

    // Record statistics
    if (mode === 'focus') {
      recordSession('focus', settings.focusDuration);
      sessionCount++;

      // Increment task pomodoro count
      if (activeTaskId) {
        const task = tasks.find(t => t.id === activeTaskId);
        if (task) {
          task.completedPomodoros = (task.completedPomodoros || 0) + 1;
          if (task.completedPomodoros >= task.estimatedPomodoros) {
            task.completed = true;
            activeTaskId = null;
          }
          await saveTasks();
          renderTasks();
        }
      }
    } else {
      recordSession(mode, mode === 'longBreak' ? settings.longBreakDuration : settings.shortBreakDuration);
    }

    updateActiveTaskLabel();

    // Auto-switch
    if (mode === 'focus') {
      if (sessionCount >= settings.longBreakInterval) {
        sessionCount = 0;
        if (settings.autoStartBreaks) startBreakSession('longBreak');
        else startBreakSession('longBreak');
      } else {
        if (settings.autoStartBreaks) startBreakSession('shortBreak');
        else startBreakSession('shortBreak');
      }
    } else {
      // Break ended
      if (settings.autoStartPomodoros) {
        startFocusSession();
      } else {
        timer.stop();
        updateRingProgress(0);
        updateTimerUI();
        $('#timer-mode').textContent = '专注';
        $('#timer-mode').style.color = 'var(--accent-focus)';
        $('#ring-progress').style.stroke = 'url(#ring-gradient-focus)';
        updateSessionIndicator();
        updateControlsVisibility();
      }
    }

    renderStats();
  }

  // ── Button Events ─────────────────────────────────────────────────────────

  $('#btn-start').addEventListener('click', () => {
    if (timer.mode === 'focus' || (timer.state === 'idle' && timer.mode !== 'shortBreak' && timer.mode !== 'longBreak')) {
      startFocusSession();
    } else if (timer.mode === 'shortBreak' || timer.mode === 'longBreak') {
      startBreakSession(timer.mode);
    }
    updateActiveTaskLabel();
  });

  $('#btn-pause').addEventListener('click', togglePause);
  $('#btn-stop').addEventListener('click', stopTimer);
  $('#btn-skip').addEventListener('click', skipSession);

  // ── Sound ─────────────────────────────────────────────────────────────────

  function playBeep() {
    if (!settings.soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch { /* ignore audio errors */ }
  }

  // ── Data Persistence ──────────────────────────────────────────────────────

  async function saveSettings() {
    await api.storeSet('settings', settings);
  }

  async function saveTasks() {
    await api.storeSet('tasks', { tasks, activeTaskId });
  }

  async function saveStatistics() {
    await api.storeSet('statistics', statistics);
  }

  // ── Tasks ─────────────────────────────────────────────────────────────────

  function addTask(title, estimated) {
    const task = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      title: title.trim(),
      completed: false,
      estimatedPomodoros: estimated,
      completedPomodoros: 0,
      createdAt: new Date().toISOString()
    };
    tasks.unshift(task);
    saveTasks();
    renderTasks();
  }

  function deleteTask(id) {
    tasks = tasks.filter(t => t.id !== id);
    if (activeTaskId === id) {
      activeTaskId = null;
      updateActiveTaskLabel();
    }
    saveTasks();
    renderTasks();
  }

  function toggleTaskComplete(id) {
    const task = tasks.find(t => t.id === id);
    if (!task) return;
    task.completed = !task.completed;
    if (task.completed && activeTaskId === id) {
      activeTaskId = null;
      updateActiveTaskLabel();
    }
    saveTasks();
    renderTasks();
  }

  function setActiveTask(id) {
    if (activeTaskId === id) {
      activeTaskId = null;
    } else {
      const task = tasks.find(t => t.id === id);
      if (task && !task.completed) {
        activeTaskId = id;
      }
    }
    updateActiveTaskLabel();
    saveTasks();
    renderTasks();
  }

  function renderTasks() {
    const list = $('#task-list');
    if (tasks.length === 0) {
      list.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:24px;font-size:13px">暂无任务，在上方添加一个吧！</div>';
      return;
    }
    list.innerHTML = tasks.map(t => `
      <li class="task-item ${activeTaskId === t.id ? 'active-track' : ''}">
        <button class="task-check ${t.completed ? 'done' : ''}" data-action="toggle" data-id="${t.id}" title="Mark done"></button>
        <span class="task-title ${t.completed ? 'done' : ''}" data-action="select" data-id="${t.id}">${escapeHtml(t.title)}</span>
        <span class="task-pomos">${t.completedPomodoros}/${t.estimatedPomodoros}</span>
        <button class="task-delete" data-action="delete" data-id="${t.id}" title="Delete">&times;</button>
      </li>
    `).join('');
  }

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  // Task list events (delegated)
  $('#task-list').addEventListener('click', (e) => {
    const action = e.target.dataset.action || e.target.closest('[data-action]')?.dataset?.action;
    const id = e.target.dataset.id || e.target.closest('[data-id]')?.dataset?.id;
    if (!id) return;
    if (action === 'toggle') toggleTaskComplete(id);
    else if (action === 'delete') deleteTask(id);
    else if (action === 'select') setActiveTask(id);
  });

  // Task form
  $('#task-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#task-input');
    const estimate = parseInt($('#task-estimate').value) || 1;
    const title = input.value.trim();
    if (!title) return;
    addTask(title, estimate);
    input.value = '';
    $('#task-estimate').value = 1;
  });

  // ── Statistics ────────────────────────────────────────────────────────────

  function getTodaySessions() {
    const today = new Date().toISOString().slice(0, 10);
    return statistics.sessions.filter(s => s.date === today);
  }

  function getTodayFocusCount() {
    return getTodaySessions().filter(s => s.type === 'focus').length;
  }

  function getDailyCounts(days) {
    const counts = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      counts.push({
        date: key,
        count: statistics.sessions.filter(s => s.date === key && s.type === 'focus').length
      });
    }
    return counts;
  }

  function getStreak() {
    let streak = 0;
    const today = new Date();
    // If no sessions today, check from yesterday
    const hasToday = getTodayFocusCount() > 0;
    if (!hasToday && statistics.sessions.length === 0) return 0;

    for (let i = hasToday ? 0 : 1; ; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      if (statistics.sessions.some(s => s.date === key && s.type === 'focus')) {
        streak++;
      } else {
        break;
      }
    }
    return streak;
  }

  function recordSession(type, duration) {
    statistics.sessions.push({
      date: new Date().toISOString().slice(0, 10),
      type,
      duration,
      completedAt: new Date().toISOString(),
      taskId: type === 'focus' ? activeTaskId : null
    });
    // Keep last 365 days max
    if (statistics.sessions.length > 2000) {
      statistics.sessions = statistics.sessions.slice(-1000);
    }
    saveStatistics();
  }

  function renderStats() {
    const todayFocus = getTodayFocusCount();
    const todayMinutes = getTodaySessions()
      .filter(s => s.type === 'focus')
      .reduce((sum, s) => sum + s.duration, 0);

    $('#stat-today-count').textContent = todayFocus;
    $('#stat-today-minutes').textContent = todayMinutes;
    $('#stat-streak').textContent = getStreak();

    // Chart
    drawChart();

    // History
    renderHistory();
  }

  function drawChart() {
    const canvas = $('#stats-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const dailyCounts = getDailyCounts(7);
    const max = Math.max(...dailyCounts.map(d => d.count), 1);
    const padding = { top: 20, right: 16, bottom: 30, left: 30 };
    const chartW = W - padding.left - padding.right;
    const chartH = H - padding.top - padding.bottom;
    const barW = Math.min(32, (chartW / dailyCounts.length) - 10);
    const gap = (chartW - barW * dailyCounts.length) / (dailyCounts.length + 1);

    // Grid lines
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padding.top + (chartH / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(W - padding.right, y);
      ctx.stroke();
      ctx.fillStyle = '#999';
      ctx.font = '10px -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(Math.round(max * (4 - i) / 4), padding.left - 8, y + 3);
    }

    // Bars
    dailyCounts.forEach((d, i) => {
      const x = padding.left + gap + i * (barW + gap);
      const barH = max > 0 ? (d.count / max) * chartH : 0;
      const y = padding.top + chartH - barH;

      const grad = ctx.createLinearGradient(x, y, x, padding.top + chartH);
      grad.addColorStop(0, '#4CAF50');
      grad.addColorStop(1, '#81C784');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, [4, 4, 0, 0]);
      ctx.fill();

      // Date label (MM/DD)
      const parts = d.date.split('-');
      ctx.fillStyle = '#999';
      ctx.font = '10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${parts[1]}/${parts[2]}`, x + barW / 2, padding.top + chartH + 16);

      // Count label on top
      if (d.count > 0) {
        ctx.fillStyle = '#333';
        ctx.font = 'bold 11px -apple-system, sans-serif';
        ctx.fillText(d.count, x + barW / 2, y - 6);
      }
    });
  }

  function renderHistory() {
    const list = $('#history-list');
    const recent = [...statistics.sessions].reverse().slice(0, 30);
    if (recent.length === 0) {
      list.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:16px;font-size:13px">还没有记录，开始你的第一个番茄吧！</div>';
      return;
    }
    list.innerHTML = recent.map(s => `
      <li class="history-item">
        <span class="history-type ${s.type}">${typeLabel(s.type)}</span>
        <span style="color:var(--text-muted);font-size:11px">${s.date}</span>
        <span class="history-time">${s.duration} min</span>
      </li>
    `).join('');
  }

  function typeLabel(t) {
    return t === 'focus' ? '专注' : t === 'shortBreak' ? '短休息' : '长休息';
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  function renderSettings() {
    $('#set-focus').value = settings.focusDuration;
    $('#val-focus').textContent = settings.focusDuration;
    $('#set-shortBreak').value = settings.shortBreakDuration;
    $('#val-shortBreak').textContent = settings.shortBreakDuration;
    $('#set-longBreak').value = settings.longBreakDuration;
    $('#val-longBreak').textContent = settings.longBreakDuration;
    $('#set-interval').value = settings.longBreakInterval;
    $('#val-interval').textContent = settings.longBreakInterval;
    $('#set-goal').value = statistics.dailyGoal;
    $('#val-goal').textContent = statistics.dailyGoal;
    $('#set-sound').checked = settings.soundEnabled;
    $('#set-notifications').checked = settings.notificationEnabled;
    $('#set-ontop').checked = settings.alwaysOnTop;
    $('#set-autoBreaks').checked = settings.autoStartBreaks;
    $('#set-autoFocus').checked = settings.autoStartPomodoros;
  }

  function applySettings() {
    updateTimerModeUI();
    updateSessionIndicator();
  }

  // Slider inputs
  $$('.settings-group input[type="range"]').forEach(slider => {
    slider.addEventListener('input', function() {
      const val = parseInt(this.value);
      const id = this.id;
      const labelMap = {
        'set-focus': ['val-focus', 'focusDuration'],
        'set-shortBreak': ['val-shortBreak', 'shortBreakDuration'],
        'set-longBreak': ['val-longBreak', 'longBreakDuration'],
        'set-interval': ['val-interval', 'longBreakInterval'],
        'set-goal': ['val-goal', 'goal']
      };
      const [labelId, key] = labelMap[id] || [];
      if (labelId) $(`#${labelId}`).textContent = val;

      if (key === 'goal') {
        statistics.dailyGoal = val;
        saveStatistics();
      } else if (key) {
        settings[key] = val;
        saveSettings();
        if (timer.state === 'idle') {
          applySettings();
          updateTimerUI();
        }
      }
    });
  });

  // Toggle inputs
  $$('.settings-group input[type="checkbox"]').forEach(toggle => {
    toggle.addEventListener('change', function() {
      const keyMap = {
        'set-sound': 'soundEnabled',
        'set-notifications': 'notificationEnabled',
        'set-ontop': 'alwaysOnTop',
        'set-autoBreaks': 'autoStartBreaks',
        'set-autoFocus': 'autoStartPomodoros'
      };
      const key = keyMap[this.id];
      if (key) {
        settings[key] = this.checked;
        saveSettings();
        if (key === 'alwaysOnTop') {
          api.setAlwaysOnTop(this.checked);
        }
      }
    });
  });

  // ── Keyboard Shortcuts ────────────────────────────────────────────────────

  document.addEventListener('keydown', (e) => {
    // Space: toggle pause
    if (e.code === 'Space' && e.target === document.body) {
      e.preventDefault();
      if (timer.state === 'running' || timer.state === 'paused') togglePause();
      else if (timer.state === 'idle') startFocusSession();
    }
    // Escape: stop
    if (e.code === 'Escape' && timer.state !== 'idle') {
      stopTimer();
    }
  });

  // ── Start ─────────────────────────────────────────────────────────────────

  init();
})();