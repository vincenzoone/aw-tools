(function () {
  'use strict';

  // --- CONFIGURATION ---
  const CONFIG = {
    playerApiBase: 'https://astrowars.games/api/v1/Player',
    solarSystemApi: 'https://astrowars.games/api/v1/SolarSystem',
    delayMs: 350, // Delay between per-player API calls
    panelId: 'aw-science-panel',
    modalId: 'aw-intel-modal',
  };

  // Remove any existing instances
  document.getElementById(CONFIG.panelId)?.remove();
  document.getElementById(CONFIG.modalId)?.remove();

  // Local state
  let latestResults = [];
  let unresolvedDebugList = [];
  let solarSystemsList = [];
  let solarSystemsByName = new Map();
  let solarSystemsByFullName = new Map();
  let solarSystemsById = new Map();
  let solarSystemsByCoord = new Map();

  // --- UTILITIES ---
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function escapeHTML(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[c]);
  }

  function coordKey(x, y) {
    if (typeof x !== 'number' || typeof y !== 'number' || Number.isNaN(x) || Number.isNaN(y)) {
      return null;
    }
    return `${x},${y}`;
  }

  function formatValue(value) {
    if (value === null || value === undefined || value === '') return '-';
    const num = Number(value);
    if (Number.isNaN(num)) return escapeHTML(value);
    return num > 0 ? `+${num}` : `${num}`;
  }

  function hasUsableIntel(intel) {
    if (!intel || typeof intel !== 'object') return false;
    const race = intel.race;
    if (!race || typeof race !== 'object') return false;

    const raceKeys = [
      'attackPick',
      'defencePick',
      'growthPick',
      'productionPick',
      'sciencePick',
      'speedPick',
      'culturePick',
      'startUpLabPick',
      'traderPick',
    ];
    const hasRaceData = raceKeys.some((k) => race[k] !== null && race[k] !== undefined);

    const techKeys = [
      'biologyLevel',
      'mathematicsLevel',
      'physicsLevel',
      'socialLevel',
      'energyLevel',
      'economyLevel',
    ];
    const hasTechData = techKeys.some((k) => intel[k] !== null && intel[k] !== undefined);

    return hasRaceData || hasTechData || Boolean(intel.currentResearch) || Boolean(intel.activeArtefact);
  }

  function itemHasIntel(item) {
    return hasUsableIntel(item.intel);
  }

  async function fetchJSON(url) {
    const response = await fetch(url, { credentials: 'include' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return await response.json();
  }

  function inferSystemFromPlanets(planets) {
    if (!Array.isArray(planets) || planets.length === 0) return null;

    let bestSys = null;
    let bestPop = -Infinity;

    for (const pl of planets) {
      const pName = pl?.name;
      if (typeof pName !== 'string' || !pName.includes('#')) continue;
      const sysName = pName.split('#')[0].trim().toLowerCase();
      if (!sysName) continue;
      const sys = solarSystemsByName.get(sysName);
      if (!sys) continue;

      const pop = typeof pl.populationLevel === 'number' && !Number.isNaN(pl.populationLevel)
        ? pl.populationLevel
        : -Infinity;

      if (pop > bestPop) {
        bestPop = pop;
        bestSys = sys;
      }
    }

    return bestSys;
  }

  function resolveSolarSystem(originName, origin, originId, planets) {
    if (origin && typeof origin === 'object') {
      const key = coordKey(Number(origin.x), Number(origin.y));
      if (key && solarSystemsByCoord.has(key)) {
        return { system: solarSystemsByCoord.get(key), estimated: false };
      }
    }

    if (originName) {
      const raw = String(originName).trim().toLowerCase();

      const idMatch = raw.match(/\[(\d+)\]/);
      if (idMatch && solarSystemsById.has(Number(idMatch[1]))) {
        return { system: solarSystemsById.get(Number(idMatch[1])), estimated: false };
      }

      if (solarSystemsByFullName.has(raw)) {
        return { system: solarSystemsByFullName.get(raw), estimated: false };
      }
      if (solarSystemsByName.has(raw)) {
        return { system: solarSystemsByName.get(raw), estimated: false };
      }

      const coordMatch = raw.match(/\((-?\d+)\s*\/\s*(-?\d+)\)/);
      if (coordMatch) {
        const key = coordKey(Number(coordMatch[1]), Number(coordMatch[2]));
        if (key && solarSystemsByCoord.has(key)) {
          return { system: solarSystemsByCoord.get(key), estimated: false };
        }
      }

      const nameOnly = raw.replace(/\s*\[[^\]]*\]/g, '').replace(/\s*\([^)]*\)/g, '').trim();
      if (nameOnly && solarSystemsByName.has(nameOnly)) {
        return { system: solarSystemsByName.get(nameOnly), estimated: false };
      }
    }

    const candidates = [originId];
    if (Array.isArray(planets)) {
      for (const pl of planets) {
        if (!pl) continue;
        if (pl.solarSystemId != null) candidates.push(pl.solarSystemId);
        if (pl.systemId != null) candidates.push(pl.systemId);
        if (pl.solarSystem?.id != null) candidates.push(pl.solarSystem.id);
      }
    }

    for (const cand of candidates) {
      if (cand != null && solarSystemsById.has(Number(cand))) {
        return { system: solarSystemsById.get(Number(cand)), estimated: false };
      }
    }

    const planetSystem = inferSystemFromPlanets(planets);
    if (planetSystem) {
      return { system: planetSystem, estimated: true };
    }

    return { system: null, estimated: false };
  }

  function getOriginCoords(item) {
    if (
      item.originSystem &&
      typeof item.originSystem.x === 'number' &&
      typeof item.originSystem.y === 'number'
    ) {
      return { x: item.originSystem.x, y: item.originSystem.y };
    }
    if (
      item.originCoords &&
      typeof item.originCoords.x === 'number' &&
      typeof item.originCoords.y === 'number'
    ) {
      return item.originCoords;
    }
    return null;
  }

  function getEffectiveBio(item) {
    const intelBio = item.intel?.biologyLevel;
    if (typeof intelBio === 'number' && !Number.isNaN(intelBio)) {
      return intelBio;
    }
    return typeof item.scienceLevel === 'number' && !Number.isNaN(item.scienceLevel)
      ? item.scienceLevel
      : 0;
  }

  function getSystemDistance(item, targetSys) {
    const originCoords = getOriginCoords(item);
    if (
      !originCoords ||
      !targetSys ||
      typeof targetSys.x !== 'number' ||
      typeof targetSys.y !== 'number'
    ) {
      return null;
    }
    return Math.hypot(originCoords.x - targetSys.x, originCoords.y - targetSys.y);
  }

  function canPlayerSeeSystem(item, targetSys) {
    if (!targetSys) return true;
    const bio = getEffectiveBio(item);
    if (bio >= 25) return true;
    const dist = getSystemDistance(item, targetSys);
    if (dist === null) return false;
    return dist <= bio;
  }

  function log(message) {
    const logBox = document.getElementById('aw-log-box');
    if (!logBox) return;
    logBox.innerHTML += message + '<br>';
    logBox.scrollTop = logBox.scrollHeight;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  // --- UI ---
  function createPanel() {
    const panel = document.createElement('div');
    panel.id = CONFIG.panelId;
    panel.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      width: 580px;
      max-width: calc(100vw - 40px);
      max-height: 85vh;
      background: #121212;
      color: #e0e0e0;
      border: 2px solid #4da6ff;
      border-radius: 8px;
      padding: 15px;
      z-index: 999999;
      box-shadow: 0 0 25px rgba(0, 0, 0, 0.85);
      font-family: Arial, sans-serif;
      overflow-y: auto;
    `;

    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <h3 style="margin:0; color:#4da6ff; font-size:1.2rem;">Science Ranking Scanner</h3>
        <button id="aw-close-btn" style="background:#ff4d4d; color:white; border:none; padding:4px 10px; border-radius:4px; cursor:pointer; font-weight:bold;">X</button>
      </div>

      <button id="aw-start-btn" style="background-color:#007bff; color:white; border:none; padding:10px; font-size:1rem; border-radius:4px; cursor:pointer; font-weight:bold; width:100%;">
        Start Ranking Scan
      </button>

      <div style="margin:12px 0;">
        <div id="aw-status-text" style="margin-bottom:6px; text-align:center; font-size:0.85rem;">Ready.</div>
        <progress id="aw-progress-bar" value="0" max="100" style="width:100%; height:18px;"></progress>
      </div>

      <div id="aw-log-box" style="background:#0a0a0a; border:1px solid #222; border-radius:4px; padding:8px; height:90px; overflow-y:auto; font-family:monospace; font-size:0.8rem; color:#00ff66; margin-bottom:8px;">
        Waiting...<br>
      </div>

      <div id="aw-debug-bar" style="display:none; justify-content:space-between; align-items:center; gap:8px; margin-bottom:12px; font-size:0.78rem; color:#ffaa00;">
        <span id="aw-debug-summary"></span>
        <button id="aw-copy-unresolved-btn" type="button" style="background:#332900; color:#ffcc00; border:1px solid #665200; border-radius:4px; padding:3px 8px; cursor:pointer; font-weight:bold; white-space:nowrap;">Copy unresolved JSON</button>
      </div>

      <div id="aw-table-container" style="display:none;">
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:8px;">
          <select id="aw-ally-filter" style="background:#1e1e1e; color:#e0e0e0; border:1px solid #444; border-radius:4px; padding:5px 8px; font-size:0.85rem;">
            <option value="__ALL__">All alliances</option>
            <option value="__NONE__">No alliance</option>
          </select>

          <select id="aw-sort-by" style="background:#1e1e1e; color:#e0e0e0; border:1px solid #444; border-radius:4px; padding:5px 8px; font-size:0.85rem;">
            <option value="science">Sort: Science Level</option>
            <option value="alliance">Sort: Alliance (A-Z)</option>
            <option value="intel">Sort: Intel first</option>
            <option value="rank">Sort: Rank</option>
            <option value="points">Sort: Points</option>
            <option value="level">Sort: Player Level</option>
          </select>

          <input id="aw-search" type="text" placeholder="Search name / system..." style="flex:1; min-width:130px; background:#1e1e1e; color:#e0e0e0; border:1px solid #444; border-radius:4px; padding:5px 8px; font-size:0.85rem;">
        </div>

        <div style="display:flex; gap:8px; align-items:center; margin-bottom:10px; background:#181818; padding:7px 9px; border-radius:6px; border:1px solid #2b2b2b;">
          <label for="aw-system-filter" style="font-size:0.83rem; color:#4da6ff; font-weight:bold; white-space:nowrap;">system to be seen</label>
          <select id="aw-system-filter" style="flex:1; background:#1e1e1e; color:#e0e0e0; border:1px solid #444; border-radius:4px; padding:5px 8px; font-size:0.85rem;">
            <option value="__NONE__">no-filter</option>
          </select>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <h4 id="aw-table-title" style="font-size:0.95rem; color:#4da6ff; margin:0;">Ranking</h4>
          <span id="aw-count-label" style="font-size:0.8rem; color:#aaa;"></span>
        </div>

        <table style="width:100%; border-collapse:collapse; background:#181818; font-size:0.85rem;">
          <thead>
            <tr style="background:#252525; color:#4da6ff;">
              <th style="padding:6px; text-align:left;">Pos</th>
              <th style="padding:6px; text-align:left;">Player</th>
              <th style="padding:6px; text-align:center;">Intel</th>
              <th style="padding:6px; text-align:right;" id="aw-metric-col">Science</th>
            </tr>
          </thead>
          <tbody id="aw-ranking-body"></tbody>
        </table>
      </div>
    `;

    document.body.appendChild(panel);
    return panel;
  }

  function createIntelModal() {
    const modal = document.createElement('div');
    modal.id = CONFIG.modalId;
    modal.style.cssText = `
      display: none;
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 460px;
      max-width: calc(100vw - 32px);
      max-height: 80vh;
      background: #161b22;
      color: #e6edf3;
      border: 2px solid #00d084;
      border-radius: 8px;
      padding: 14px;
      z-index: 1000000;
      box-shadow: 0 0 35px rgba(0, 0, 0, 0.92);
      font-family: Arial, sans-serif;
      overflow-y: auto;
    `;

    modal.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #30363d; padding-bottom:8px; margin-bottom:10px;">
        <h4 id="aw-intel-title" style="margin:0; color:#00d084; font-size:1rem;">Intelligence Report</h4>
        <button id="aw-intel-close" style="background:#ff4d4d; color:white; border:none; padding:3px 9px; border-radius:4px; cursor:pointer; font-weight:bold;">X</button>
      </div>
      <div id="aw-intel-body" style="font-size:0.85rem; line-height:1.45;"></div>
    `;

    document.body.appendChild(modal);
    return modal;
  }

  const panel = createPanel();
  const modal = createIntelModal();

  const closeModal = () => {
    modal.style.display = 'none';
  };
  document.getElementById('aw-intel-close').onclick = closeModal;
  document.getElementById('aw-close-btn').onclick = () => {
    closeModal();
    panel.remove();
  };

  document.getElementById('aw-copy-unresolved-btn').onclick = async function () {
    const ok = await copyText(JSON.stringify(unresolvedDebugList, null, 2));
    const prev = this.textContent;
    this.textContent = ok ? 'Copied!' : 'Copy failed';
    setTimeout(() => {
      this.textContent = prev;
    }, 1500);
  };

  // --- INTEL MODAL ---
  function openIntelModal(item) {
    const intel = item.intel;
    if (!hasUsableIntel(intel)) {
      closeModal();
      return;
    }

    const art = intel.activeArtefact;
    const artLabel = art
      ? (art.shortName || art.name || art.type || 'Artefact') +
        (art.name && art.shortName && art.shortName !== art.name ? ' - ' + art.name : '')
      : 'None';

    const capBy = intel.capturedByPlayerName
      ? intel.capturedByPlayerName + (intel.capturedByPlayerId ? ' (#' + intel.capturedByPlayerId + ')' : '')
      : '-';

    const race = intel.race || {};
    const raceEntries = [
      ['Attack', race.attackPick],
      ['Defence', race.defencePick],
      ['Growth', race.growthPick],
      ['Production', race.productionPick],
      ['Science', race.sciencePick],
      ['Speed', race.speedPick],
      ['Culture', race.culturePick],
      ['Start-Up Lab', race.startUpLabPick],
      ['Trader', race.traderPick],
    ];

    const raceGridHtml = raceEntries
      .map(([label, val]) => `<div><b>${label}:</b> ${escapeHTML(formatValue(val))}</div>`)
      .join('');

    const sys = item.originSystem;
    const coords = getOriginCoords(item);
    const estTag = item.originEstimated ? ' (estimated from top pop planet)' : '';
    const originText = sys
      ? `${sys.fullName || sys.name} (pop ${sys.populationLevel ?? '-'})${estTag}`
      : item.originName || (coords ? `(${coords.x}/${coords.y})` : '-');

    document.getElementById('aw-intel-title').textContent =
      item.name + (item.alliance ? ' [' + item.alliance + ']' : '') + ' — Intel';

    document.getElementById('aw-intel-body').innerHTML = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; background:#0d1117; padding:10px; border-radius:6px; border:1px solid #30363d; margin-bottom:10px;">
        <div><b>Biology:</b> ${intel.biologyLevel ?? '-'}</div>
        <div><b>Mathematics:</b> ${intel.mathematicsLevel ?? '-'}</div>
        <div><b>Physics:</b> ${intel.physicsLevel ?? '-'}</div>
        <div><b>Social:</b> ${intel.socialLevel ?? '-'}</div>
        <div><b>Energy:</b> ${intel.energyLevel ?? '-'}</div>
        <div><b>Economy:</b> ${intel.economyLevel ?? '-'}</div>
      </div>

      <div style="margin-bottom:4px; color:#4da6ff; font-weight:bold; font-size:0.82rem;">Race</div>
      <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; background:#0d1117; padding:10px; border-radius:6px; border:1px solid #30363d; margin-bottom:10px; font-size:0.8rem;">
        ${raceGridHtml}
      </div>

      <div style="background:#0d1117; padding:10px; border-radius:6px; border:1px solid #30363d;">
        <div><b>Active Research:</b> ${escapeHTML(intel.currentResearch || '-')}</div>
        <div><b>Artefact:</b> ${escapeHTML(artLabel)}</div>
        <div><b>Captured by:</b> ${escapeHTML(capBy)}</div>
        <div style="margin-top:6px; border-top:1px solid #222; padding-top:6px; color:#9da7b3;">
          <b>Origin:</b> ${escapeHTML(originText)} |
          <b>Planets:</b> ${item.planetsCount ?? 0} |
          <b>Culture:</b> ${item.cultureLevel ?? '-'}
        </div>
      </div>
    `;

    modal.style.display = 'block';
  }

  // --- FILTERS, SORTING & TABLE ---
  function populateAllianceFilter(data) {
    const sel = document.getElementById('aw-ally-filter');
    const prev = sel.value;
    const tags = new Set();

    data.forEach((d) => {
      if (d.alliance) tags.add(d.alliance);
    });

    sel.innerHTML = `
      <option value="__ALL__">All alliances</option>
      <option value="__NONE__">No alliance</option>
    `;

    Array.from(tags)
      .sort((a, b) => a.localeCompare(b))
      .forEach((tag) => {
        const opt = document.createElement('option');
        opt.value = tag;
        opt.textContent = tag;
        sel.appendChild(opt);
      });

    if ([...sel.options].some((o) => o.value === prev)) {
      sel.value = prev;
    }
  }

  function populateSystemFilter() {
    const sel = document.getElementById('aw-system-filter');
    const prev = sel.value;

    sel.innerHTML = `<option value="__NONE__">no-filter</option>`;

    solarSystemsList.forEach((sys) => {
      const opt = document.createElement('option');
      opt.value = String(sys.id);
      opt.textContent = sys.fullName || sys.name || `System #${sys.id}`;
      sel.appendChild(opt);
    });

    if ([...sel.options].some((o) => o.value === prev)) {
      sel.value = prev;
    } else {
      sel.value = '__NONE__';
    }
  }

  function renderTable() {
    const rb = document.getElementById('aw-ranking-body');
    const allyFilter = document.getElementById('aw-ally-filter').value;
    const sortBy = document.getElementById('aw-sort-by').value;
    const search = document.getElementById('aw-search').value.trim().toLowerCase();
    const systemFilter = document.getElementById('aw-system-filter').value;
    const targetSys =
      systemFilter !== '__NONE__' ? solarSystemsById.get(Number(systemFilter)) || null : null;

    const filtered = latestResults.filter((item) => {
      if (allyFilter === '__NONE__' && item.alliance) return false;
      if (allyFilter !== '__ALL__' && allyFilter !== '__NONE__' && item.alliance !== allyFilter) return false;
      if (search) {
        const originMatch = (item.originSystem?.fullName || item.originName || '')
          .toLowerCase()
          .includes(search);
        if (
          !item.name.toLowerCase().includes(search) &&
          !item.alliance.toLowerCase().includes(search) &&
          !originMatch
        ) {
          return false;
        }
      }
      if (targetSys && !canPlayerSeeSystem(item, targetSys)) return false;
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'alliance') {
        const cmp = (a.alliance || 'zzz').localeCompare(b.alliance || 'zzz');
        return cmp !== 0 ? cmp : b.scienceLevel - a.scienceLevel;
      }
      if (sortBy === 'intel') {
        const ia = itemHasIntel(a) ? 1 : 0;
        const ib = itemHasIntel(b) ? 1 : 0;
        return ib !== ia ? ib - ia : b.scienceLevel - a.scienceLevel;
      }
      if (sortBy === 'rank') return (a.rank ?? 999999) - (b.rank ?? 999999);
      if (sortBy === 'points') return (b.pointsScored ?? -1) - (a.pointsScored ?? -1);
      if (sortBy === 'level') return (b.playerLevel ?? -1) - (a.playerLevel ?? -1);
      return b.scienceLevel - a.scienceLevel;
    });

    const sortLabels = {
      science: 'Science Level',
      alliance: 'Alliance',
      intel: 'Intel',
      rank: 'Rank',
      points: 'Points',
      level: 'Player Level',
    };

    const colLabels = {
      science: 'Science',
      alliance: 'Science',
      intel: 'Science',
      rank: 'Rank',
      points: 'Points',
      level: 'Level',
    };

    const sysSuffix = targetSys ? ` · sees ${targetSys.name}` : '';
    document.getElementById('aw-table-title').textContent =
      'Ranking (' + (sortLabels[sortBy] || 'Science Level') + ')' + sysSuffix;
    document.getElementById('aw-metric-col').textContent = colLabels[sortBy] || 'Science';
    document.getElementById('aw-count-label').textContent = filtered.length + '/' + latestResults.length + ' players';

    rb.innerHTML = '';
    filtered.forEach((item, index) => {
      const tr = document.createElement('tr');
      tr.style.borderBottom = '1px solid #2a2a2a';

      const nameLabel = item.alliance ? item.name + ' [' + item.alliance + ']' : item.name;
      const badgeHtml = itemHasIntel(item)
        ? `<button type="button" data-idx="${item._idx}" class="aw-intel-btn" style="background:#00d084; color:#06120c; border:none; border-radius:4px; padding:2px 7px; font-size:0.75rem; font-weight:bold; cursor:pointer;" title="Open intel report">intel</button>`
        : `<span style="color:#555; font-size:0.75rem;">-</span>`;

      const metricVal =
        sortBy === 'rank'
          ? item.rank ?? '-'
          : sortBy === 'points'
          ? item.pointsScored ?? '-'
          : sortBy === 'level'
          ? item.playerLevel ?? '-'
          : item.scienceLevel;

      const dist = targetSys ? getSystemDistance(item, targetSys) : null;
      const bio = getEffectiveBio(item);
      const bioTag = item.intel ? `bio:${bio}` : `sci:${bio}`;
      const estMark = item.originEstimated ? ' ~' : '';
      const distHint = targetSys
        ? bio >= 25
          ? ` <span style="color:#8b949e; font-size:0.75rem;">(${bioTag}≥25${estMark})</span>`
          : dist !== null
          ? ` <span style="color:#8b949e; font-size:0.75rem;">(d:${dist.toFixed(1)}/${bioTag}${estMark})</span>`
          : ` <span style="color:#8b949e; font-size:0.75rem;">(no-orig)</span>`
        : '';

      tr.innerHTML = `
        <td style="padding:6px; font-weight:bold; color:#ffcc00;">#${index + 1}</td>
        <td style="padding:6px;">
          <a href="${escapeHTML(item.url)}" style="color:#e0e0e0; text-decoration:none;" target="_blank">${escapeHTML(nameLabel)}</a>${distHint}
        </td>
        <td style="padding:6px; text-align:center;">${badgeHtml}</td>
        <td style="padding:6px; text-align:right; font-weight:bold; color:#00ff66;">${escapeHTML(metricVal)}</td>
      `;
      rb.appendChild(tr);
    });

    rb.querySelectorAll('.aw-intel-btn').forEach((btn) => {
      btn.onclick = function () {
        const idx = parseInt(this.getAttribute('data-idx'), 10);
        if (latestResults[idx]) openIntelModal(latestResults[idx]);
      };
    });
  }

  document.getElementById('aw-ally-filter').onchange = renderTable;
  document.getElementById('aw-sort-by').onchange = renderTable;
  document.getElementById('aw-search').oninput = renderTable;
  document.getElementById('aw-system-filter').onchange = renderTable;

  // --- API SCAN ---
  document.getElementById('aw-start-btn').onclick = async function () {
    this.disabled = true;
    closeModal();

    const pb = document.getElementById('aw-progress-bar');
    const st = document.getElementById('aw-status-text');
    const tc = document.getElementById('aw-table-container');
    const debugBar = document.getElementById('aw-debug-bar');

    pb.value = 0;
    document.getElementById('aw-log-box').innerHTML = '';
    debugBar.style.display = 'none';
    unresolvedDebugList = [];
    tc.style.display = 'none';

    try {
      log('Loading solar systems & player list...');
      st.textContent = 'Reading /api/v1/SolarSystem & /api/v1/Player...';

      const [systemsRaw, playersRaw] = await Promise.all([
        fetchJSON(CONFIG.solarSystemApi).catch(() => []),
        fetchJSON(CONFIG.playerApiBase),
      ]);

      solarSystemsById = new Map();
      solarSystemsByName = new Map();
      solarSystemsByFullName = new Map();
      solarSystemsByCoord = new Map();
      solarSystemsList = [];

      if (Array.isArray(systemsRaw)) {
        systemsRaw.forEach((sys) => {
          if (!sys) return;
          solarSystemsList.push(sys);
          if (sys.id != null) solarSystemsById.set(Number(sys.id), sys);
          if (sys.name) solarSystemsByName.set(String(sys.name).trim().toLowerCase(), sys);
          if (sys.fullName) solarSystemsByFullName.set(String(sys.fullName).trim().toLowerCase(), sys);
          const key = coordKey(Number(sys.x), Number(sys.y));
          if (key) solarSystemsByCoord.set(key, sys);
        });
        solarSystemsList.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
        log('Indexed <strong>' + solarSystemsById.size + '</strong> solar systems.');
      }

      if (!Array.isArray(playersRaw)) throw new Error('Unexpected API format');

      const allPlayers = playersRaw
        .filter((g) => g && g.id != null && g.isActivePlayer !== false)
        .map((g) => ({
          id: g.id,
          name: g.name || 'Player #' + g.id,
          url: '/Game/Players/Profile/' + g.id,
          alliance: g.allianceTag || '',
          rank: g.rank ?? null,
          playerLevel: g.playerLevel ?? null,
          pointsScored: g.pointsScored ?? null,
        }));

      log('Found <strong>' + allPlayers.length + '</strong> players. Reading API details...');

      const results = [];
      let estimatedOrigins = 0;

      for (let i = 0; i < allPlayers.length; i++) {
        const player = allPlayers[i];
        await sleep(CONFIG.delayMs);

        const pct = Math.round(((i + 1) / allPlayers.length) * 100);
        pb.value = pct;
        st.textContent = `API ${i + 1}/${allPlayers.length} (${pct}%) - ${player.name}`;

        try {
          const det = await fetchJSON(`${CONFIG.playerApiBase}/${player.id}`);
    		  const planets = Array.isArray(det.planets) ? det.planets : [];
    		  
    		  if (planets.length === 0) {
    		    log(`[${i + 1}/${allPlayers.length}] ${escapeHTML(player.name)} &rarr; skipped (no planets)`);
    		    continue;
    		  }		  
          const sci = typeof det.scienceLevel === 'number' ? det.scienceLevel : 0;
          const ally = det.allianceTag || player.alliance || '';
          const name = det.name || player.name;
          const intel = hasUsableIntel(det.intelligenceReport) ? det.intelligenceReport : null;
          const originName = det.originName || '';
          const origin = det.origin && typeof det.origin === 'object' ? det.origin : null;
          const originCoords =
            origin && typeof origin.x === 'number' && typeof origin.y === 'number'
              ? { x: origin.x, y: origin.y }
              : null;
          const originId = det.originSolarSystemId ?? det.originSystemId ?? null;
          const resolvedOrigin = resolveSolarSystem(originName, origin, originId, det.planets);
          const originSystem = resolvedOrigin.system;
          const originEstimated = resolvedOrigin.estimated;

          if (originEstimated) estimatedOrigins++;

          if (!originSystem && !originCoords) {
            unresolvedDebugList.push({
              id: det.id ?? player.id,
              name,
              origin: det.origin ?? null,
              originName: det.originName ?? null,
              planetsCount: Array.isArray(det.planets) ? det.planets.length : 0,
              samplePlanetNames: Array.isArray(det.planets)
                ? det.planets.slice(0, 3).map((p) => p?.name)
                : [],
              resignedAt: det.resignedAt ?? null,
            });
          }

          const resolvedLevel = det.playerLevelDetails?.level ?? det.playerLevel ?? player.playerLevel;

          results.push({
            id: player.id,
            name,
            url: player.url,
            scienceLevel: sci,
            alliance: ally,
            rank: det.rank ?? player.rank,
            playerLevel: resolvedLevel,
            pointsScored: det.pointsScored ?? player.pointsScored,
            cultureLevel: det.cultureLevel ?? null,
            originName,
            originCoords,
            originSystem,
            originEstimated,
            planetsCount: Array.isArray(det.planets) ? det.planets.length : 0,
            intel,
          });

          const nameLabel = ally ? `${name} [${ally}]` : name;
          log(`[${i + 1}/${allPlayers.length}] ${escapeHTML(nameLabel)} &rarr; Science: <strong>${sci}</strong>${intel ? ' (intel)' : ''}${originEstimated ? ' (~origin)' : ''}`);
        } catch (e) {
          log(`<span style="color:red">Error ${escapeHTML(player.name)}</span>`);
        }
      }

      if (estimatedOrigins > 0) {
        log(`<span style="color:#66d9ff">Info: ${estimatedOrigins} origins estimated from top pop planet.</span>`);
      }

      if (unresolvedDebugList.length > 0) {
        const preview = unresolvedDebugList
          .slice(0, 5)
          .map((u) => `#${u.id} ${u.name} (${u.originName || 'no originName'})`)
          .join(', ');
        log(`<span style="color:#ffaa00">Warning: ${unresolvedDebugList.length} players with unresolved origin system. Sample: ${escapeHTML(preview)}</span>`);
        console.warn('[AW Scanner] Unresolved origins:', unresolvedDebugList);
        document.getElementById('aw-debug-summary').textContent =
          `${unresolvedDebugList.length} unresolved origins (also in console)`;
        debugBar.style.display = 'flex';
      }

      results.sort((a, b) => b.scienceLevel - a.scienceLevel);
      latestResults = results.map((item, idx) => ({ ...item, _idx: idx }));

      populateAllianceFilter(latestResults);
      populateSystemFilter();
      tc.style.display = 'block';
      renderTable();

      st.textContent = 'Completed!';
      log('<strong>--- DONE ---</strong>');
    } catch (err) {
      log('<span style="color:red">Error: ' + escapeHTML(err.message || 'Unknown') + '</span>');
      st.textContent = 'Error.';
    } finally {
      this.disabled = false;
    }
  };
})();
