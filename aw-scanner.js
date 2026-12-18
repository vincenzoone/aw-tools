(function () {
  'use strict';

  // --- CONFIGURAZIONE ---
  const CONFIG = {
    apiBase: 'https://astrowars.games/api/v1/Player',
    delayMs: 350, // Pausa tra le chiamate API per singolo giocatore
    panelId: 'aw-science-panel',
    modalId: 'aw-intel-modal',
  };

  // Pulisce eventuali istanze già aperte
  document.getElementById(CONFIG.panelId)?.remove();
  document.getElementById(CONFIG.modalId)?.remove();

  // Stato locale
  let ultimiRisultati = [];

  // --- UTILITY ---
  function pausa(ms) {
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

  async function fetchJSON(url) {
    const response = await fetch(url, { credentials: 'include' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return await response.json();
  }

  function log(messaggio) {
    const logBox = document.getElementById('aw-log-box');
    if (!logBox) return;
    logBox.innerHTML += messaggio + '<br>';
    logBox.scrollTop = logBox.scrollHeight;
  }

  // --- INTERFACCIA GRAFICA (UI) ---
  function creaPannello() {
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
        Avvia Scansione Classifica
      </button>

      <div style="margin:12px 0;">
        <div id="aw-status-text" style="margin-bottom:6px; text-align:center; font-size:0.85rem;">Pronto.</div>
        <progress id="aw-progress-bar" value="0" max="100" style="width:100%; height:18px;"></progress>
      </div>

      <div id="aw-log-box" style="background:#0a0a0a; border:1px solid #222; border-radius:4px; padding:8px; height:90px; overflow-y:auto; font-family:monospace; font-size:0.8rem; color:#00ff66; margin-bottom:12px;">
        In attesa...<br>
      </div>

      <div id="aw-table-container" style="display:none;">
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:8px;">
          <select id="aw-ally-filter" style="background:#1e1e1e; color:#e0e0e0; border:1px solid #444; border-radius:4px; padding:5px 8px; font-size:0.85rem;">
            <option value="__ALL__">Tutte le alleanze</option>
            <option value="__NONE__">Senza alleanza</option>
          </select>

          <select id="aw-sort-by" style="background:#1e1e1e; color:#e0e0e0; border:1px solid #444; border-radius:4px; padding:5px 8px; font-size:0.85rem;">
            <option value="science">Ordina: Science Level</option>
            <option value="alliance">Ordina: Alleanza (A-Z)</option>
            <option value="intel">Ordina: Intel prima</option>
            <option value="rank">Ordina: Rank</option>
            <option value="points">Ordina: Punti</option>
            <option value="level">Ordina: Player Level</option>
          </select>

          <input id="aw-search" type="text" placeholder="Cerca nome..." style="flex:1; min-width:120px; background:#1e1e1e; color:#e0e0e0; border:1px solid #444; border-radius:4px; padding:5px 8px; font-size:0.85rem;">
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <h4 id="aw-table-title" style="font-size:0.95rem; color:#4da6ff; margin:0;">Classifica</h4>
          <span id="aw-count-label" style="font-size:0.8rem; color:#aaa;"></span>
        </div>

        <table style="width:100%; border-collapse:collapse; background:#181818; font-size:0.85rem;">
          <thead>
            <tr style="background:#252525; color:#4da6ff;">
              <th style="padding:6px; text-align:left;">Pos</th>
              <th style="padding:6px; text-align:left;">Giocatore</th>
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

  function creaModaleIntel() {
    const modal = document.createElement('div');
    modal.id = CONFIG.modalId;
    modal.style.cssText = `
      display: none;
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 440px;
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

  const panel = creaPannello();
  const modal = creaModaleIntel();

  const closeModal = () => { modal.style.display = 'none'; };
  document.getElementById('aw-intel-close').onclick = closeModal;
  document.getElementById('aw-close-btn').onclick = () => {
    closeModal();
    panel.remove();
  };

  // --- MODALE INTEL ---
  function openIntelModal(item) {
    const intel = item.intel;
    if (!intel) return;

    const art = intel.activeArtefact;
    const artLabel = art
      ? (art.shortName || art.name || art.type || 'Artefatto') +
        (art.name && art.shortName && art.shortName !== art.name ? ' - ' + art.name : '')
      : 'Nessuno';

    const capBy = intel.capturedByPlayerName
      ? intel.capturedByPlayerName + (intel.capturedByPlayerId ? ' (#' + intel.capturedByPlayerId + ')' : '')
      : '-';

    document.getElementById('aw-intel-title').textContent =
      item.nome + (item.alliance ? ' [' + item.alliance + ']' : '') + ' — Intel';

    document.getElementById('aw-intel-body').innerHTML = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; background:#0d1117; padding:10px; border-radius:6px; border:1px solid #30363d; margin-bottom:10px;">
        <div><b>Biology:</b> ${intel.biologyLevel ?? '-'}</div>
        <div><b>Mathematics:</b> ${intel.mathematicsLevel ?? '-'}</div>
        <div><b>Physics:</b> ${intel.physicsLevel ?? '-'}</div>
        <div><b>Social:</b> ${intel.socialLevel ?? '-'}</div>
        <div><b>Energy:</b> ${intel.energyLevel ?? '-'}</div>
        <div><b>Economy:</b> ${intel.economyLevel ?? '-'}</div>
      </div>
      <div style="background:#0d1117; padding:10px; border-radius:6px; border:1px solid #30363d;">
        <div><b>Ricerca attiva:</b> ${escapeHTML(intel.currentResearch || '-')}</div>
        <div><b>Artefatto:</b> ${escapeHTML(artLabel)}</div>
        <div><b>Catturato da:</b> ${escapeHTML(capBy)}</div>
        <div style="margin-top:6px; border-top:1px solid #222; padding-top:6px; color:#9da7b3;">
          <b>Origine:</b> ${escapeHTML(item.originName || '-')} |
          <b>Pianeti:</b> ${item.planetsCount ?? 0} |
          <b>Culture:</b> ${item.cultureLevel ?? '-'}
        </div>
      </div>
    `;

    modal.style.display = 'block';
  }

  // --- FILTRI, ORDINAMENTO E TABELLA ---
  function popolaFiltroAlleanze(dati) {
    const sel = document.getElementById('aw-ally-filter');
    const prev = sel.value;
    const tags = new Set();

    dati.forEach((d) => {
      if (d.alliance) tags.add(d.alliance);
    });

    sel.innerHTML = `
      <option value="__ALL__">Tutte le alleanze</option>
      <option value="__NONE__">Senza alleanza</option>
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

  function renderTabella() {
    const rb = document.getElementById('aw-ranking-body');
    const allyFilter = document.getElementById('aw-ally-filter').value;
    const sortBy = document.getElementById('aw-sort-by').value;
    const search = document.getElementById('aw-search').value.trim().toLowerCase();

    const filtrati = ultimiRisultati.filter((item) => {
      if (allyFilter === '__NONE__' && item.alliance) return false;
      if (allyFilter !== '__ALL__' && allyFilter !== '__NONE__' && item.alliance !== allyFilter) return false;
      if (
        search &&
        !item.nome.toLowerCase().includes(search) &&
        !item.alliance.toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });

    filtrati.sort((a, b) => {
      if (sortBy === 'alliance') {
        const cmp = (a.alliance || 'zzz').localeCompare(b.alliance || 'zzz');
        return cmp !== 0 ? cmp : b.scienceLevel - a.scienceLevel;
      }
      if (sortBy === 'intel') {
        const ia = a.intel ? 1 : 0;
        const ib = b.intel ? 1 : 0;
        return ib !== ia ? ib - ia : b.scienceLevel - a.scienceLevel;
      }
      if (sortBy === 'rank') return (a.rank ?? 999999) - (b.rank ?? 999999);
      if (sortBy === 'points') return (b.pointsScored ?? -1) - (a.pointsScored ?? -1);
      if (sortBy === 'level') return (b.playerLevel ?? -1) - (a.playerLevel ?? -1);
      return b.scienceLevel - a.scienceLevel;
    });

    const sortLabels = {
      science: 'Science Level',
      alliance: 'Alleanza',
      intel: 'Intel',
      rank: 'Rank',
      points: 'Punti',
      level: 'Player Level',
    };

    const colLabels = {
      science: 'Science',
      alliance: 'Science',
      intel: 'Science',
      rank: 'Rank',
      points: 'Punti',
      level: 'Level',
    };

    document.getElementById('aw-table-title').textContent = 'Classifica (' + (sortLabels[sortBy] || 'Science Level') + ')';
    document.getElementById('aw-metric-col').textContent = colLabels[sortBy] || 'Science';
    document.getElementById('aw-count-label').textContent = filtrati.length + '/' + ultimiRisultati.length + ' player';

    rb.innerHTML = '';
    filtrati.forEach((item, index) => {
      const tr = document.createElement('tr');
      tr.style.borderBottom = '1px solid #2a2a2a';

      const labelNome = item.alliance ? item.nome + ' [' + item.alliance + ']' : item.nome;
      const badgeHtml = item.intel
        ? `<button type="button" data-idx="${item._idx}" class="aw-intel-btn" style="background:#00d084; color:#06120c; border:none; border-radius:4px; padding:2px 7px; font-size:0.75rem; font-weight:bold; cursor:pointer;" title="Apri report intel">intel</button>`
        : `<span style="color:#555; font-size:0.75rem;">-</span>`;

      const metricVal =
        sortBy === 'rank'
          ? item.rank ?? '-'
          : sortBy === 'points'
          ? item.pointsScored ?? '-'
          : sortBy === 'level'
          ? item.playerLevel ?? '-'
          : item.scienceLevel;

      tr.innerHTML = `
        <td style="padding:6px; font-weight:bold; color:#ffcc00;">#${index + 1}</td>
        <td style="padding:6px;">
          <a href="${escapeHTML(item.url)}" style="color:#e0e0e0; text-decoration:none;" target="_blank">${escapeHTML(labelNome)}</a>
        </td>
        <td style="padding:6px; text-align:center;">${badgeHtml}</td>
        <td style="padding:6px; text-align:right; font-weight:bold; color:#00ff66;">${escapeHTML(metricVal)}</td>
      `;
      rb.appendChild(tr);
    });

    rb.querySelectorAll('.aw-intel-btn').forEach((btn) => {
      btn.onclick = function () {
        const idx = parseInt(this.getAttribute('data-idx'), 10);
        if (ultimiRisultati[idx]) openIntelModal(ultimiRisultati[idx]);
      };
    });
  }

  document.getElementById('aw-ally-filter').onchange = renderTabella;
  document.getElementById('aw-sort-by').onchange = renderTabella;
  document.getElementById('aw-search').oninput = renderTabella;

  // --- SCANSIONE API ---
  document.getElementById('aw-start-btn').onclick = async function () {
    this.disabled = true;
    closeModal();

    const pb = document.getElementById('aw-progress-bar');
    const st = document.getElementById('aw-status-text');
    const tc = document.getElementById('aw-table-container');

    pb.value = 0;
    document.getElementById('aw-log-box').innerHTML = '';
    tc.style.display = 'none';

    try {
      log('Caricamento lista API...');
      st.textContent = 'Lettura /api/v1/Player...';

      const raw = await fetchJSON(CONFIG.apiBase);
      if (!Array.isArray(raw)) throw new Error('Formato API non atteso');

      const tutti = raw
        .filter((g) => g && g.id != null && g.isActivePlayer !== false)
        .map((g) => ({
          id: g.id,
          nome: g.name || 'Player #' + g.id,
          url: '/Game/Players/Profile/' + g.id,
          alliance: g.allianceTag || '',
          rank: g.rank ?? null,
          playerLevel: g.playerLevel ?? null,
          pointsScored: g.pointsScored ?? null,
        }));

      log('Trovati <strong>' + tutti.length + '</strong> giocatori. Lettura dettagli API...');

      const res = [];
      for (let i = 0; i < tutti.length; i++) {
        const itemG = tutti[i];
        await pausa(CONFIG.delayMs);

        const perc = Math.round(((i + 1) / tutti.length) * 100);
        pb.value = perc;
        st.textContent = `API ${i + 1}/${tutti.length} (${perc}%) - ${itemG.nome}`;

        try {
          const det = await fetchJSON(`${CONFIG.apiBase}/${itemG.id}`);
          const sci = typeof det.scienceLevel === 'number' ? det.scienceLevel : 0;
          const ally = det.allianceTag || itemG.alliance || '';
          const nome = det.name || itemG.nome;

          res.push({
            id: itemG.id,
            nome,
            url: itemG.url,
            scienceLevel: sci,
            alliance: ally,
            rank: det.rank ?? itemG.rank,
            playerLevel: det.playerLevel ?? itemG.playerLevel,
            pointsScored: det.pointsScored ?? itemG.pointsScored,
            cultureLevel: det.cultureLevel ?? null,
            originName: det.originName || '',
            planetsCount: Array.isArray(det.planets) ? det.planets.length : 0,
            intel: det.intelligenceReport || null,
          });

          const labelNome = ally ? `${nome} [${ally}]` : nome;
          log(`[${i + 1}/${tutti.length}] ${escapeHTML(labelNome)} &rarr; Science: <strong>${sci}</strong>${det.intelligenceReport ? ' (intel)' : ''}`);
        } catch (e) {
          log(`<span style="color:red">Errore ${escapeHTML(itemG.nome)}</span>`);
        }
      }

      res.sort((a, b) => b.scienceLevel - a.scienceLevel);
      ultimiRisultati = res.map((item, idx) => ({ ...item, _idx: idx }));

      popolaFiltroAlleanze(ultimiRisultati);
      tc.style.display = 'block';
      renderTabella();

      st.textContent = 'Completato!';
      log('<strong>--- FINITO ---</strong>');
    } catch (err) {
      log('<span style="color:red">Errore: ' + escapeHTML(err.message || 'Sconosciuto') + '</span>');
      st.textContent = 'Errore.';
    } finally {
      this.disabled = false;
    }
  };
})();
