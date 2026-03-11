// ── State ──────────────────────────────────────────────────
const state = {
  devices: [],
  filter: 'all',
  search: '',
  loading: false,
};

// ── Boot ───────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  loadDevices();
  document.getElementById('refresh-btn').addEventListener('click', () => loadDevices(true));
  document.getElementById('search').addEventListener('input', e => {
    state.search = e.target.value.toLowerCase();
    renderDevices();
  });
  setInterval(() => loadDevices(false, true), 30_000);
});

// ── API ────────────────────────────────────────────────────
async function loadDevices(showSpinner = true, silent = false) {
  if (showSpinner) setLoading(true);
  try {
    const res = await fetch('/api/devices');
    const data = await res.json();

    if (!data.success) {
      if (!silent) {
        const code = data.code;
        if (code === 28841002 || code === 28841106) {
          showError(
            '⚠️ Tuya API subscription expired. ' +
            'Go to iot.tuya.com → your project → "API" tab → subscribe to "IoT Core" (free trial available). ' +
            `(code ${code})`
          );
        } else {
          showError(`API error [${code}]: ${data.msg || data.error || JSON.stringify(data)}`);
        }
      }
      return;
    }

    hideError();
    state.devices = (data.result?.devices || data.result?.list || []).map(normalise);
    updateStats();
    buildRoomFilters();
    renderDevices();
  } catch (e) {
    if (!silent) showError(`Network error: ${e.message}`);
  } finally {
    if (showSpinner) setLoading(false);
  }
}

async function sendCommand(deviceId, commands) {
  const res = await fetch(`/api/devices/${deviceId}/commands`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commands }),
  });
  return res.json();
}

// ── Normalise device from API ──────────────────────────────
function normalise(d) {
  const status = {};
  (d.status || []).forEach(s => { status[s.code] = s.value; });

  const isOn = status.switch_led ?? status.switch_1 ?? status.switch ?? false;
  const brightness = status.bright_value_v2 ?? status.bright_value ?? null;
  const colorTemp = status.temp_value_v2 ?? status.temp_value ?? null;
  const colorData = status.colour_data_v2 ?? status.colour_data ?? null;
  const workMode = status.work_mode ?? null;
  const temp = status.temp_current ?? status.va_temperature ?? null;
  const humidity = status.humidity_value ?? status.va_humidity ?? null;
  const power = status.cur_power ?? null;
  const current = status.cur_current ?? null;
  const voltage = status.cur_voltage ?? null;

  return { ...d, _status: status, _isOn: isOn, _brightness: brightness, _colorTemp: colorTemp,
    _colorData: colorData, _workMode: workMode, _temp: temp, _humidity: humidity,
    _power: power, _current: current, _voltage: voltage };
}

// ── Stats ──────────────────────────────────────────────────
function updateStats() {
  const total = state.devices.length;
  const online = state.devices.filter(d => d.online).length;
  const active = state.devices.filter(d => d.online && d._isOn).length;
  const offline = total - online;
  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-online').textContent = online;
  document.getElementById('stat-active').textContent = active;
  document.getElementById('stat-offline').textContent = offline;
}

// ── Room Filters ───────────────────────────────────────────
function buildRoomFilters() {
  const rooms = new Set(['all']);
  state.devices.forEach(d => { if (d.room_name) rooms.add(d.room_name); });

  const container = document.getElementById('room-filters');
  container.innerHTML = '';
  rooms.forEach(room => {
    const btn = document.createElement('button');
    btn.className = 'filter-btn' + (room === state.filter ? ' active' : '');
    btn.dataset.room = room;
    btn.textContent = room === 'all' ? 'All' : room;
    btn.addEventListener('click', () => {
      state.filter = room;
      container.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.room === room));
      renderDevices();
    });
    container.appendChild(btn);
  });
}

// ── Render all device cards ────────────────────────────────
function renderDevices() {
  const grid = document.getElementById('device-grid');

  let devices = state.devices;
  if (state.filter !== 'all') devices = devices.filter(d => d.room_name === state.filter);
  if (state.search) devices = devices.filter(d => d.name?.toLowerCase().includes(state.search));

  if (!devices.length) {
    grid.innerHTML = `<div class="empty-state">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/>
        <line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
      <p>${state.search ? 'No devices match your search.' : 'No devices found. Make sure you linked your Tuya app account.'}</p>
    </div>`;
    return;
  }

  // Sort: online first, then by name
  devices.sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0) || a.name?.localeCompare(b.name));

  grid.innerHTML = devices.map(buildCard).join('');
  attachCardHandlers();
}

// ── Build card HTML ────────────────────────────────────────
function buildCard(d) {
  const isOn = d._isOn;
  const online = d.online;
  const cls = ['device-card', isOn && online ? 'is-on' : '', !online ? 'is-offline' : ''].filter(Boolean).join(' ');

  return `<div class="${cls}" data-id="${d.id}" data-category="${d.category}">
    <div class="card-top">
      <div class="device-icon-wrap">${getIcon(d.category)}</div>
      <div class="device-meta">
        <div class="device-name" title="${escHtml(d.name)}">${escHtml(d.name)}</div>
        <div class="device-room">${escHtml(d.room_name || d.product_name || d.category)}</div>
      </div>
      ${canToggle(d) ? `
        <label class="toggle" title="${isOn ? 'Turn off' : 'Turn on'}">
          <input type="checkbox" class="toggle-input" ${isOn ? 'checked' : ''} ${!online ? 'disabled' : ''} />
          <span class="toggle-track"></span>
        </label>` : ''}
    </div>

    <div class="status-badge">
      <span class="status-dot"></span>
      ${!online ? 'Offline' : isOn ? 'On' : 'Off'}
    </div>

    <div class="card-controls">
      ${buildControls(d)}
    </div>
  </div>`;
}

function buildControls(d) {
  const parts = [];
  const online = d.online;
  const disabled = !online ? 'disabled' : '';

  // Brightness
  if (d._brightness !== null && d._brightness !== undefined) {
    const pct = Math.round((d._brightness - 10) / 990 * 100);
    parts.push(`<div class="control-row">
      <span class="control-label">${pct}%</span>
      <input type="range" class="bright-slider" min="10" max="1000" value="${d._brightness}" ${disabled} />
    </div>`);
  }

  // Color temp
  if (d._colorTemp !== null && d._colorTemp !== undefined && (d._workMode === 'white' || d._workMode === null)) {
    parts.push(`<div class="control-row">
      <span class="control-label" style="font-size:15px">☀</span>
      <input type="range" class="ct-slider" min="0" max="1000" value="${d._colorTemp}" ${disabled} />
    </div>`);
  }

  // Color (RGB mode)
  if (d._colorData) {
    const hex = hsvToHex(d._colorData.h, d._colorData.s, d._colorData.v);
    parts.push(`<div class="control-row color-control">
      <span class="control-label" style="font-size:15px">🎨</span>
      <div class="color-swatch" style="background:${hex}" title="Change color"></div>
      <input type="color" class="color-input" value="${hex}" ${disabled} />
      ${d._workMode !== undefined ? buildModeBtns(d._workMode) : ''}
    </div>`);
  }

  // Temperature + humidity sensor
  if (d._temp !== null || d._humidity !== null) {
    parts.push(`<div class="sensor-grid">
      ${d._temp !== null ? `<div class="sensor-value">
        <div class="sensor-val">${(d._temp / 10).toFixed(1)}</div>
        <div class="sensor-unit">°C</div>
      </div>` : ''}
      ${d._humidity !== null ? `<div class="sensor-value">
        <div class="sensor-val">${d._humidity}</div>
        <div class="sensor-unit">% RH</div>
      </div>` : ''}
    </div>`);
  }

  // Power monitoring
  if (d._power !== null) {
    const w = (d._power / 10).toFixed(1);
    parts.push(`<div class="sensor-grid">
      <div class="sensor-value"><div class="sensor-val">${w}</div><div class="sensor-unit">W</div></div>
      ${d._voltage !== null ? `<div class="sensor-value">
        <div class="sensor-val">${(d._voltage / 10).toFixed(0)}</div>
        <div class="sensor-unit">V</div>
      </div>` : ''}
    </div>`);
  }

  // Curtain / cover
  if (['cl', 'clkg', 'ckmkzq'].includes(d.category)) {
    parts.push(`<div class="cover-btns">
      <button class="cover-btn cover-open" title="Open" ${disabled}>⬆</button>
      <button class="cover-btn cover-stop" title="Stop" ${disabled}>⏹</button>
      <button class="cover-btn cover-close" title="Close" ${disabled}>⬇</button>
    </div>`);
  }

  return parts.join('') || '';
}

function buildModeBtns(current) {
  return `<div class="mode-btns">
    <button class="mode-btn ${current === 'white' ? 'active' : ''}" data-mode="white">White</button>
    <button class="mode-btn ${current === 'colour' ? 'active' : ''}" data-mode="colour">Color</button>
  </div>`;
}

// ── Attach event handlers after render ─────────────────────
function attachCardHandlers() {
  document.querySelectorAll('.device-card').forEach(card => {
    const id = card.dataset.id;

    // Toggle
    card.querySelector('.toggle-input')?.addEventListener('change', async e => {
      const on = e.target.checked;
      updateCardState(id, on);
      const code = getSwitchCode(id);
      await sendCommand(id, [{ code, value: on }]);
    });

    // Brightness
    const bSlider = card.querySelector('.bright-slider');
    if (bSlider) {
      let bTimer;
      bSlider.addEventListener('input', e => {
        const val = +e.target.value;
        const pct = Math.round((val - 10) / 990 * 100);
        e.target.closest('.control-row').querySelector('.control-label').textContent = pct + '%';
        clearTimeout(bTimer);
        bTimer = setTimeout(() => sendCommand(id, [{ code: 'bright_value_v2', value: val }]), 300);
      });
    }

    // Color temp
    const ctSlider = card.querySelector('.ct-slider');
    if (ctSlider) {
      let ctTimer;
      ctSlider.addEventListener('input', e => {
        clearTimeout(ctTimer);
        ctTimer = setTimeout(() => sendCommand(id, [{ code: 'temp_value_v2', value: +e.target.value }]), 300);
      });
    }

    // Color
    const swatch = card.querySelector('.color-swatch');
    const colorInput = card.querySelector('.color-input');
    if (swatch && colorInput) {
      swatch.addEventListener('click', () => colorInput.click());
      let cTimer;
      colorInput.addEventListener('input', e => {
        swatch.style.background = e.target.value;
        clearTimeout(cTimer);
        cTimer = setTimeout(async () => {
          const hsv = hexToHsv(e.target.value);
          await sendCommand(id, [
            { code: 'work_mode', value: 'colour' },
            { code: 'colour_data_v2', value: hsv },
          ]);
        }, 300);
      });
    }

    // Mode buttons
    card.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        card.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        await sendCommand(id, [{ code: 'work_mode', value: btn.dataset.mode }]);
        setTimeout(() => loadDevices(false, true), 600);
      });
    });

    // Cover buttons
    card.querySelector('.cover-open')?.addEventListener('click', () =>
      sendCommand(id, [{ code: 'control', value: 'open' }]));
    card.querySelector('.cover-stop')?.addEventListener('click', () =>
      sendCommand(id, [{ code: 'control', value: 'stop' }]));
    card.querySelector('.cover-close')?.addEventListener('click', () =>
      sendCommand(id, [{ code: 'control', value: 'close' }]));
  });
}

// ── Optimistic UI update ───────────────────────────────────
function updateCardState(id, isOn) {
  const d = state.devices.find(x => x.id === id);
  if (!d) return;
  d._isOn = isOn;
  const card = document.querySelector(`.device-card[data-id="${id}"]`);
  if (!card) return;
  card.classList.toggle('is-on', isOn);
  card.querySelector('.status-badge').innerHTML =
    `<span class="status-dot"></span>${isOn ? 'On' : 'Off'}`;
}

function getSwitchCode(id) {
  const d = state.devices.find(x => x.id === id);
  if (!d) return 'switch_1';
  if ('switch_led' in d._status) return 'switch_led';
  if ('switch_1' in d._status) return 'switch_1';
  return 'switch';
}

// ── UI helpers ─────────────────────────────────────────────
function setLoading(on) {
  state.loading = on;
  const btn = document.getElementById('refresh-btn');
  btn.classList.toggle('spinning', on);
  if (on) {
    document.getElementById('device-grid').innerHTML =
      `<div class="loading-grid">${'<div class="skeleton-card"></div>'.repeat(6)}</div>`;
  }
}

function showError(msg) {
  const el = document.getElementById('error-banner');
  el.textContent = msg;
  el.classList.remove('hidden');
}
function hideError() { document.getElementById('error-banner').classList.add('hidden'); }

function escHtml(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Device type helpers ────────────────────────────────────
function getIcon(cat) {
  const map = {
    dj: '💡', dd: '💡', dc: '🔆', xdd: '💡', tyndj: '💡', fwd: '💡',
    cz: '🔌', pc: '🔌', kg: '🔘', tdq: '🔘',
    wk: '🌡️', wkf: '🌡️', mkj: '🌡️',
    fs: '💨', fsd: '💨',
    ms: '🔒', jtmspro: '🔒',
    cl: '🪟', clkg: '🪟', ckmkzq: '🪟',
    lyj: '📷', sp: '📷',
    wsdcg: '🌡️', mcs: '🚪', pir: '👁️', hps: '👁️', ldcg: '☀️',
    gyd: '🔔', sj: '🔔',
    kj: '🌬️', jsq: '💧',
    bh: '🍳', kfj: '☕',
  };
  return map[cat] ?? '📡';
}

function canToggle(d) {
  const s = d._status;
  return 'switch_led' in s || 'switch_1' in s || 'switch' in s;
}

// ── Color conversion ───────────────────────────────────────
function hexToHsv(hex) {
  const r = parseInt(hex.slice(1,3), 16) / 255;
  const g = parseInt(hex.slice(3,5), 16) / 255;
  const b = parseInt(hex.slice(5,7), 16) / 255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g-b)/d + (g<b?6:0)) / 6;
    else if (max === g) h = ((b-r)/d + 2) / 6;
    else h = ((r-g)/d + 4) / 6;
  }
  return { h: Math.round(h*360), s: Math.round((max?d/max:0)*1000), v: Math.round(max*1000) };
}

function hsvToHex(h, s, v) {
  s /= 1000; v /= 1000;
  const c = v*s, x = c*(1 - Math.abs((h/60)%2 - 1)), m = v-c;
  let r,g,b;
  if (h<60) [r,g,b]=[c,x,0];
  else if (h<120) [r,g,b]=[x,c,0];
  else if (h<180) [r,g,b]=[0,c,x];
  else if (h<240) [r,g,b]=[0,x,c];
  else if (h<300) [r,g,b]=[x,0,c];
  else [r,g,b]=[c,0,x];
  const h2 = n => Math.round((n+m)*255).toString(16).padStart(2,'0');
  return `#${h2(r)}${h2(g)}${h2(b)}`;
}
