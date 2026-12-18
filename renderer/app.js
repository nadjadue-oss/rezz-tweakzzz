(() => {
  'use strict';

  // ---------------------------------------------------------------- helpers
  const $ = (sel, root = document) => root.querySelector(sel);

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    const add = (k) => {
      if (k == null || k === false) return;
      if (Array.isArray(k)) return k.forEach(add);
      el.append(k.nodeType ? k : document.createTextNode(String(k)));
    };
    kids.forEach(add);
    return el;
  }

  const PATHS = {
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    mouse: '<rect x="6.5" y="3" width="11" height="18" rx="5.5"/><path d="M12 7v4"/>',
    power: '<path d="M12 3v9"/><path d="M6.6 6.6a8 8 0 1 0 10.8 0"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
    cpu: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9.5 3v2M14.5 3v2M9.5 19v2M14.5 19v2M3 9.5h2M3 14.5h2M19 9.5h2M19 14.5h2"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/><circle cx="12" cy="16" r="1.2"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    undo: '<path d="M4 9h11a5 5 0 0 1 0 10H8"/><path d="M8 5L4 9l4 4"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/>',
    warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.5v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    restart: '<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4v5h-5"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    disk: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    ram: '<rect x="3" y="8" width="18" height="8" rx="1.5"/><path d="M7 8v8M12 8v8M17 8v8M6 19v-3M18 19v-3"/>',
    gpu: '<rect x="3" y="7" width="18" height="10" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M15 10h3M15 14h3M3 17v2"/>',
    laptop: '<rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M3 19h18"/>',
    windows: '<path d="M3 5.5l7-1v7H3zM11 4.3l10-1.5v8.7H11zM3 12.5h7v7l-7-1zM11 12.5h10v8.7l-10-1.4z"/>',
    dash: '<path d="M6 12h12"/>',
  };
  const CAT_ICON = { gaming: 'bolt', input: 'mouse', power: 'power', network: 'globe', system: 'cpu', cleanup: 'trash' };
  const GAIN_LABEL = { fps: 'FPS', latency: 'Input lag', stutter: 'Smoothness', network: 'Ping', ram: 'RAM', storage: 'Disk' };
  const RISK_LABEL = { safe: 'Safe', low: 'Low risk', medium: 'Medium risk', high: 'High risk' };

  function icon(name, size = 18, stroke = 1.8) {
    const span = document.createElement('span');
    span.style.display = 'inline-flex';
    span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ''}</svg>`;
    return span.firstChild;
  }

  async function api(name, ...args) {
    const res = await window.rezz[name](...args);
    if (!res || !res.ok) throw new Error((res && res.error) || 'Something went wrong.');
    return res.data;
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

  // ---------------------------------------------------------------- state
  const S = {
    init: null,
    tweaks: [],
    page: 'optimize',
    view: 'recommended',
    cat: 'all',
    q: '',
    busy: new Set(),
    expanded: new Set(),
    needsRestart: new Map(), // id -> {name, kind}
    batch: false,
  };

  // ---------------------------------------------------------------- toast & modal
  function toast(msg, kind = 'good') {
    const el = h('div', { class: 'toast ' + kind }, icon(kind === 'good' ? 'check' : 'warn', 17), h('span', { text: msg }));
    $('#toasts').append(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 260);
    }, kind === 'good' ? 3200 : 5500);
  }

  function modal(initial) {
    let opts = initial;
    const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true' });
    const panel = h('div', { class: 'modal' });
    overlay.append(panel);
    const handle = {
      el: panel,
      close() {
        overlay.remove();
        document.removeEventListener('keydown', onKey);
      },
      update(patch) {
        opts = { ...opts, ...patch };
        render();
      },
    };
    function onKey(e) {
      if (e.key === 'Escape' && opts.dismissable !== false) handle.close();
    }
    function render() {
      panel.replaceChildren(
        h(
          'div',
          { class: 'modal-head' },
          opts.icon ? h('div', { class: 'big-icon ' + (opts.iconKind || '') }, icon(opts.icon, 26)) : null,
          h('h2', { text: opts.title }),
          opts.sub ? h('p', { text: opts.sub }) : null
        ),
        opts.body ? h('div', { class: 'modal-body' }, opts.body) : null,
        h(
          'div',
          { class: 'modal-foot' },
          (opts.actions || []).map((a) =>
            h(
              'button',
              { class: 'btn ' + (a.kind || ''), disabled: a.disabled, onclick: () => (a.onClick ? a.onClick(handle) : handle.close()) },
              a.label
            )
          )
        )
      );
    }
    render();
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay && opts.dismissable !== false) handle.close();
    });
    document.addEventListener('keydown', onKey);
    $('#modal-root').append(overlay);
    setTimeout(() => {
      const first = panel.querySelector('.btn.primary') || panel.querySelector('.btn:last-child');
      if (first) first.focus();
    }, 30);
    return handle;
  }

  // ---------------------------------------------------------------- derived data
  function stats() {
    const recs = S.tweaks.filter((t) => !t.advanced && !t.oneShot && t.recommended.ok && t.supported);
    const done = recs.filter((t) => t.state === 'applied').length;
    const pending = recs.length - done;
    return { recs, done, pending, pct: recs.length ? Math.round((done / recs.length) * 100) : 100 };
  }

  function shortCpu(name) {
    return String(name || '')
      .replace(/\((R|TM)\)/gi, '')
      .replace(/\s+(\d+-Core Processor|Processor|CPU)\b.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const diskLabel = (d) => ({ NVMe: 'NVMe SSD', SSD: 'SSD', HDD: 'Hard drive' }[d] || 'Unknown drive');

  // ---------------------------------------------------------------- shell: nav, banners, logo
  const NAV = [
    { id: 'optimize', label: 'Optimize', icon: 'gauge' },
    { id: 'pc', label: 'My PC', icon: 'monitor' },
    { id: 'activity', label: 'Activity', icon: 'list' },
    { id: 'settings', label: 'Settings', icon: 'sliders' },
  ];

  function buildShell() {
    $('#logo').innerHTML =
      '<svg viewBox="0 0 40 40" width="34" height="34"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9ff85"/><stop offset="1" stop-color="#7bd10a"/></linearGradient></defs>' +
      '<rect width="40" height="40" rx="11" fill="#12141b" stroke="#2e3447"/>' +
      '<path d="M20 8a12 12 0 1 0 12 12" fill="none" stroke="url(#lg)" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M20 14a6 6 0 1 0 6 6" fill="none" stroke="url(#lg)" stroke-width="3" stroke-linecap="round"/>' +
      '<circle cx="20" cy="20" r="1.8" fill="#b6ff3b"/></svg>';
    $('#version').textContent = 'v' + S.init.version;
    const nav = $('#nav');
    nav.replaceChildren(
      ...NAV.map((n) =>
        h('button', { class: 'nav-item' + (n.id === S.page ? ' active' : ''), 'data-page': n.id, onclick: () => go(n.id) }, icon(n.icon, 18), n.label)
      )
    );
    const pill = $('#adminPill');
    pill.className = 'pill ' + (S.init.isAdmin ? 'ok' : 'warn');
    pill.replaceChildren(h('span', { class: 'dot' }), S.init.demo ? 'Demo mode' : S.init.isAdmin ? 'Administrator' : 'Not administrator');
    if (S.init.platform === 'darwin') document.body.classList.add('mac');
  }

  function renderBanners() {
    const out = [];
    if (S.init.demo) {
      out.push(
        h('div', { class: 'banner info' }, icon('info', 18), h('div', { class: 'grow' }, h('b', { text: 'Demo mode. ' }), 'This is a simulated Windows, so nothing on your computer is changed. Run it on Windows to optimise a real PC.'))
      );
    } else if (!S.init.isAdmin) {
      out.push(
        h(
          'div',
          { class: 'banner warn' },
          icon('shield', 18),
          h('div', { class: 'grow' }, h('b', { text: 'Administrator access needed. ' }), 'Most tweaks change system settings, which Windows only allows as admin.'),
          h('button', { class: 'btn sm primary', onclick: relaunchAdmin }, 'Restart as admin')
        )
      );
    }
    if (S.needsRestart.size) {
      const items = [...S.needsRestart.values()];
      const needsFull = items.some((i) => i.kind === 'restart');
      out.push(
        h(
          'div',
          { class: 'banner good' },
          icon('restart', 18),
          h(
            'div',
            { class: 'grow' },
            h('b', { text: needsFull ? 'Restart to finish. ' : 'Sign out and back in to finish. ' }),
            items.map((i) => i.name).join(', ')
          ),
          needsFull ? h('button', { class: 'btn sm primary', onclick: restartFlow }, 'Restart now') : null,
          h('button', { class: 'btn sm ghost', onclick: () => { S.needsRestart.clear(); renderBanners(); } }, 'Dismiss')
        )
      );
    }
    $('#banners').replaceChildren(...out);
  }

  function go(page) {
    S.page = page;
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
    document.querySelectorAll('.page').forEach((p) => (p.hidden = p.id !== 'page-' + page));
    $('#scroll').scrollTop = 0;
    if (page === 'pc') renderPC();
    if (page === 'activity') renderActivity();
    if (page === 'settings') renderSettings();
  }

  // ---------------------------------------------------------------- optimize page
  const hostHero = h('div');
  const hostSeg = h('div', { class: 'toolbar' });
  const hostCats = h('div', { class: 'cats' });
  const hostList = h('div');

  function buildOptimize() {
    const seg = h('div', { class: 'seg', role: 'tablist' });
    const views = [
      ['recommended', 'Recommended'],
      ['all', 'All'],
      ['applied', 'Applied'],
      ['advanced', 'Advanced'],
    ];
    views.forEach(([id, label]) =>
      seg.append(
        h('button', { 'data-view': id, role: 'tab', onclick: () => { S.view = id; renderToolbar(); renderList(); } }, label, h('span', { class: 'count' }))
      )
    );
    const input = h('input', { type: 'text', placeholder: 'Search tweaks', 'aria-label': 'Search tweaks', value: S.q });
    input.addEventListener('input', () => {
      S.q = input.value;
      renderList();
    });
    hostSeg.replaceChildren(seg, h('label', { class: 'search' }, icon('search', 16), input));
    $('#page-optimize').replaceChildren(hostHero, hostSeg, hostCats, hostList);
  }

  function renderHero() {
    const { pending, pct, recs, done } = stats();
    const hw = S.init.hw;
    const C = 2 * Math.PI * 62;
    const headline =
      pct === 100 ? 'Your PC is fully tuned' : pct >= 50 ? 'Almost there. A few tweaks left' : 'Your PC is leaving performance on the table';
    const planned = pending + 1; // + one-time cleanup
    const sub =
      pending === 0
        ? `All ${recs.length} recommended tweaks for your ${shortCpu(hw.cpu)} and ${hw.gpuName} are active. Add the optional ones below if you like.`
        : `${plural(pending, 'tweak')} picked for your ${hw.gpuName} and ${shortCpu(hw.cpu)}. One click applies them all, and every change can be undone.`;

    const ring = h(
      'div',
      { class: 'ring' },
      h('div', { class: 'num' }, h('b', { text: pct + '%' }), h('span', { text: 'optimised' }))
    );
    ring.insertAdjacentHTML(
      'afterbegin',
      `<svg width="150" height="150" viewBox="0 0 150 150"><circle class="track" cx="75" cy="75" r="62" fill="none" stroke-width="11"/><circle class="bar" cx="75" cy="75" r="62" fill="none" stroke-width="11" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg>`
    );
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = ring.querySelector('.bar');
      if (bar) bar.style.strokeDashoffset = String(C * (1 - pct / 100));
    }));

    const chip = (ic, text) => h('span', { class: 'chip-hw' }, icon(ic, 14), text);
    const allDone = pending === 0;
    const applyBtn = h(
      'button',
      { class: 'btn xl ' + (allDone ? '' : 'primary'), id: 'applyAll', disabled: S.batch || allDone, onclick: applyAllFlow },
      icon(allDone ? 'check' : 'bolt', 20),
      allDone ? 'Everything applied' : 'Apply All'
    );
    const undoBtn = h('button', { class: 'btn ghost', onclick: undoAllFlow, disabled: S.batch || !S.tweaks.some((t) => t.hasBackup) }, icon('undo', 16), 'Undo all');

    hostHero.replaceChildren(
      h(
        'section',
        { class: 'hero card' },
        ring,
        h(
          'div',
          null,
          h('div', { class: 'eyebrow', text: 'Optimisation score' }),
          h('h1', { text: headline }),
          h('p', { text: sub }),
          h('div', { class: 'hero-actions' }, applyBtn, undoBtn, allDone ? null : h('span', { class: 'chip-hw' }, `${planned} actions · ${done}/${recs.length} done`)),
          h('div', { class: 'chips' }, chip('cpu', shortCpu(hw.cpu)), chip('gpu', hw.gpuName), chip('ram', hw.ramGB + ' GB RAM'), chip('disk', diskLabel(hw.systemDisk)), chip(hw.isLaptop ? 'laptop' : 'monitor', hw.isLaptop ? 'Laptop' : 'Desktop'))
        )
      )
    );
  }

  function viewCounts() {
    return {
      recommended: S.tweaks.filter((t) => !t.advanced && t.recommended.ok).length,
      all: S.tweaks.length,
      applied: S.tweaks.filter((t) => t.state === 'applied' || t.state === 'partial').length,
      advanced: S.tweaks.filter((t) => t.advanced).length,
    };
  }

  function renderToolbar() {
    const counts = viewCounts();
    hostSeg.querySelectorAll('[data-view]').forEach((b) => {
      b.classList.toggle('on', b.dataset.view === S.view);
      b.setAttribute('aria-selected', b.dataset.view === S.view);
      b.querySelector('.count').textContent = counts[b.dataset.view];
    });
    const cats = [{ id: 'all', name: 'All categories' }, ...S.init.categories];
    hostCats.replaceChildren(
      ...cats.map((c) =>
        h(
          'button',
          { class: 'cat' + (S.cat === c.id ? ' on' : ''), onclick: () => { S.cat = c.id; renderToolbar(); renderList(); } },
          c.id === 'all' ? null : icon(CAT_ICON[c.id], 14),
          c.name
        )
      )
    );
  }

  function visibleTweaks() {
    const q = S.q.trim().toLowerCase();
    return S.tweaks.filter((t) => {
      if (S.cat !== 'all' && t.category !== S.cat) return false;
      if (q && !(t.name + ' ' + t.short).toLowerCase().includes(q)) return false;
      if (S.view === 'recommended') return !t.advanced && t.recommended.ok;
      if (S.view === 'applied') return t.state === 'applied' || t.state === 'partial';
      if (S.view === 'advanced') return t.advanced;
      return true;
    });
  }

  function renderList() {
    const list = visibleTweaks();
    if (!list.length) {
      hostList.replaceChildren(
        h('div', { class: 'empty card' }, S.view === 'applied' ? 'Nothing applied yet. Hit Apply All to get started.' : 'No tweaks match your filters.')
      );
      return;
    }
    const groups = S.init.categories.map((c) => ({ c, items: list.filter((t) => t.category === c.id) })).filter((g) => g.items.length);
    hostList.replaceChildren(
      ...groups.map((g) =>
        h(
          'div',
          null,
          S.cat === 'all' ? h('h3', { class: 'section-title', text: g.c.name }) : null,
          h('div', { class: 'grid' }, g.items.map(tweakCard))
        )
      )
    );
  }

  function tweakCard(t) {
    const on = t.state === 'applied';
    const open = S.expanded.has(t.id);
    const busy = S.busy.has(t.id);
    const skipped = !t.advanced && !t.recommended.ok && S.view !== 'recommended';

    let control;
    if (t.oneShot) {
      control = h('button', { class: 'btn sm', disabled: busy || S.batch, onclick: () => setTweak(t, true) }, busy ? 'Working' : 'Run now');
    } else {
      control = h('button', {
        class: 'switch' + (busy ? ' busy' : ''),
        role: 'switch',
        'aria-checked': String(on),
        'aria-label': t.name,
        title: t.supported ? '' : t.unsupportedReason || 'Not supported',
        disabled: !t.supported || S.batch,
        onclick: (e) => setTweak(t, !on, e.currentTarget),
      });
    }

    const meta = h('div', { class: 't-meta' });
    t.gains.forEach((g) => meta.append(h('span', { class: 'tag ' + g, text: GAIN_LABEL[g] || g })));
    if (t.recommended.ok && !t.advanced) meta.append(h('span', { class: 'tag rec' }, icon('check', 11, 2.4), 'Recommended'));
    if (t.advanced) meta.append(h('span', { class: 'tag adv', text: 'Advanced' }));
    if (t.state === 'partial') meta.append(h('span', { class: 'tag partial', text: 'Partly applied' }));
    meta.append(h('span', { class: 'tag' + (t.risk === 'high' ? ' risk-high' : ''), text: RISK_LABEL[t.risk] }));
    if (t.restart) meta.append(h('span', { class: 'tag restart', text: t.restart === 'restart' ? 'Restart' : 'Sign-out' }));
    meta.append(
      h('span', { class: 'impact', title: 'Typical impact' }, [0, 1, 2].map((i) => h('i', { class: i < t.impact ? 'lit' : '' })), ['Small', 'Medium', 'Big'][t.impact - 1] + ' effect')
    );

    const detail = open
      ? h(
          'div',
          { class: 'detail' },
          t.warning ? h('div', { class: 'warn-box', text: t.warning }) : null,
          h('div', null, t.long),
          h('div', null, h('h4', { text: 'Why it ' + (t.recommended.ok ? 'fits' : 'is skipped for') + ' your PC' }), t.recommended.reason),
          h('div', null, h('h4', { text: 'Exactly what it changes' }), (t.details && t.details.length ? t.details : ['Adapter-specific registry values']).map((d) => h('code', { text: d }))),
          t.admin ? h('div', { text: 'Requires administrator rights.' }) : null
        )
      : null;

    return h(
      'article',
      { class: 'tweak' + (on ? ' on' : '') + (skipped ? ' muted-card' : ''), 'data-id': t.id },
      h(
        'div',
        { class: 't-top' },
        h('div', { class: 't-icon' }, icon(CAT_ICON[t.category] || 'bolt', 19)),
        h('div', { class: 't-body' }, h('div', { class: 't-name', text: t.name }), h('div', { class: 't-short', text: t.short })),
        control
      ),
      meta,
      t.oneShot && t.lastRun ? h('div', { class: 'skip-note' }, icon('check', 14), `Last run: ${t.lastRun.message}`) : null,
      !t.supported ? h('div', { class: 'skip-note' }, icon('info', 14), t.unsupportedReason) : null,
      skipped && t.supported ? h('div', { class: 'skip-note' }, icon('info', 14), 'Skipped by Apply All: ' + t.recommended.reason) : null,
      h(
        'button',
        { class: 'more', 'aria-expanded': String(open), onclick: () => { open ? S.expanded.delete(t.id) : S.expanded.add(t.id); renderList(); } },
        icon('chevron', 13, 2.4),
        open ? 'Hide details' : 'Details & what it changes'
      ),
      detail
    );
  }

  // ---------------------------------------------------------------- actions
  async function refresh() {
    S.tweaks = await api('listTweaks');
    renderAll();
  }

  function renderAll() {
    renderBanners();
    renderHero();
    renderToolbar();
    renderList();
    if (S.page === 'pc') renderPC();
    if (S.page === 'settings') renderSettings();
  }

  function adminModal() {
    modal({
      icon: 'shield',
      iconKind: 'warn',
      title: 'Administrator access needed',
      sub: 'Windows only lets administrators change these system settings. Rezz Tweaks will relaunch with a UAC prompt.',
      actions: [
        { label: 'Not now', kind: 'ghost' },
        { label: 'Restart as administrator', kind: 'primary', onClick: (m) => { m.close(); relaunchAdmin(); } },
      ],
    });
  }

  async function relaunchAdmin() {
    try {
      await api('relaunchAdmin');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function setTweak(t, on, switchEl) {
    if (S.busy.has(t.id) || S.batch) return;
    if (t.admin && !S.init.isAdmin) return adminModal();
    if (on && t.risk === 'high') {
      const ok = await new Promise((resolve) =>
        modal({
          icon: 'warn',
          iconKind: 'warn',
          title: t.name,
          sub: t.warning,
          dismissable: false,
          actions: [
            { label: 'Cancel', kind: 'ghost', onClick: (m) => { m.close(); resolve(false); } },
            { label: 'I understand, turn it on', kind: 'danger', onClick: (m) => { m.close(); resolve(true); } },
          ],
        })
      );
      if (!ok) return;
    }
    S.busy.add(t.id);
    if (switchEl) {
      switchEl.classList.add('busy');
      switchEl.setAttribute('aria-checked', String(on));
    }
    try {
      const r = await api('setTweak', t.id, on);
      if (r.ok) {
        toast(t.oneShot ? `${t.name}: ${r.message}` : on ? `${t.name} is on` : `${t.name} restored`);
        if (t.restart && !t.oneShot) S.needsRestart.set(t.id, { name: t.name, kind: t.restart });
      } else {
        toast(r.message, 'bad');
      }
    } catch (e) {
      toast(e.message, 'bad');
    }
    S.busy.delete(t.id);
    await refresh();
  }

  // Shared progress dialog for Apply All / Undo all.
  async function runBatch({ title, sub, rows, restorePoint, call }) {
    S.batch = true;
    renderHero();
    const list = h('div', { class: 'list' });
    const bar = h('i');
    const rowEls = new Map();
    const addRow = (id, name, detail) => {
      const status = h('span', { class: 'status' }, icon('dash', 14));
      const text = h('span', { text: detail || '' });
      list.append(h('div', { class: 'row' }, status, h('div', { class: 'rt' }, h('b', { text: name }), text)));
      rowEls.set(id, { status, text });
    };
    const mark = (id, kind, msg) => {
      const r = rowEls.get(id);
      if (!r) return;
      r.status.className = 'status ' + (kind === 'ok' ? 'ok' : kind === 'fail' ? 'fail' : '');
      r.status.replaceChildren(kind === 'run' ? h('span', { class: 'spinner' }) : icon(kind === 'ok' ? 'check' : kind === 'fail' ? 'x' : 'dash', 15, 2.2));
      if (msg != null) {
        r.text.textContent = msg;
        r.text.className = kind === 'fail' ? 'err' : '';
      }
    };

    if (restorePoint) addRow('__rp', 'Create restore point', 'Waiting');
    rows.forEach((r) => addRow(r.id, r.name, 'Waiting'));
    const total = rows.length + (restorePoint ? 1 : 0);
    let finished = 0;
    const tick = () => { bar.style.width = Math.round((++finished / total) * 100) + '%'; };

    const m = modal({
      icon: 'bolt',
      title,
      sub,
      dismissable: false,
      body: h('div', null, h('div', { class: 'progress' }, bar), list),
      actions: [{ label: 'Working…', disabled: true }],
    });

    if (restorePoint) {
      mark('__rp', 'run', 'Creating… this can take up to a minute');
      try {
        const rp = await api('restorePoint');
        mark('__rp', rp.ok ? 'ok' : 'fail', rp.message);
      } catch (e) {
        mark('__rp', 'fail', e.message);
      }
      tick();
    }

    const off = window.rezz.onProgress((p) => {
      if (p.type === 'start') mark(p.id, 'run', 'Working…');
      if (p.type === 'done') {
        mark(p.id, p.ok ? 'ok' : 'fail', p.message);
        tick();
      }
    });
    let results = [];
    let failure = null;
    try {
      results = await call();
    } catch (e) {
      failure = e;
    }
    off();
    S.batch = false;
    await refresh();
    return { m, results, failure };
  }

  async function applyAllFlow() {
    if (S.batch) return;
    if (!S.init.isAdmin) return adminModal();
    let plan;
    try {
      plan = await api('plan');
    } catch (e) {
      return toast(e.message, 'bad');
    }
    if (!plan.items.length) return toast('Everything recommended is already applied.');

    const rp = h('input', { type: 'checkbox', checked: true });
    const body = h(
      'div',
      null,
      h('div', { class: 'list' }, plan.items.map((i) => h('div', { class: 'row' }, h('span', { class: 'status ok' }, icon('check', 15, 2.2)), h('div', { class: 'rt' }, h('b', { text: i.name }), h('span', { text: i.short }))))),
      h('label', { class: 'check' }, rp, h('div', null, h('b', { text: 'Create a restore point first' }), h('span', { text: 'A Windows safety net. Rezz Tweaks also keeps its own one-click undo.' }))),
      plan.skipped.length
        ? h('details', { class: 'fold' }, h('summary', { text: `${plan.skipped.length} left out for your PC` }), h('ul', null, plan.skipped.map((s) => h('li', null, h('b', { text: s.name + ': ' }), s.reason))))
        : null
    );

    modal({
      icon: 'bolt',
      title: `Apply ${plural(plan.items.length, 'tweak')}?`,
      sub: 'These are the safe, recommended tweaks for your hardware. Risky and optional ones are never included.',
      body,
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Apply all', kind: 'primary', onClick: (cm) => { cm.close(); startApply(plan, rp.checked); } },
      ],
    });
  }

  async function startApply(plan, restorePoint) {
    const ids = plan.items.map((i) => i.id);
    const { m, results, failure } = await runBatch({
      title: 'Optimising your PC',
      sub: 'Keep this window open. It only takes a moment.',
      rows: plan.items,
      restorePoint,
      call: () => api('applyMany', ids),
    });
    summarise(m, results, failure, 'applied');
  }

  function summarise(m, results, failure, verb) {
    const ok = results.filter((r) => r.ok);
    const bad = results.filter((r) => !r.ok);
    results.forEach((r) => {
      if (r.ok && r.restart && verb === 'applied') S.needsRestart.set(r.id, { name: r.name, kind: r.restart });
      if (r.ok && r.restart && verb === 'restored') S.needsRestart.set(r.id, { name: r.name, kind: r.restart });
    });
    renderBanners();
    const needFull = results.some((r) => r.ok && r.restart === 'restart');
    const body = h(
      'div',
      null,
      failure ? h('p', { text: failure.message }) : null,
      bad.length
        ? h('div', { class: 'list' }, bad.map((r) => h('div', { class: 'row' }, h('span', { class: 'status fail' }, icon('x', 15, 2.2)), h('div', { class: 'rt' }, h('b', { text: r.name }), h('span', { class: 'err', text: r.message })))))
        : null,
      needFull ? h('p', { text: 'Some tweaks, like GPU scheduling, only take effect after a restart.' }) : null
    );
    m.update({
      icon: bad.length || failure ? 'warn' : 'check',
      iconKind: bad.length || failure ? 'warn' : '',
      title: failure ? 'Something went wrong' : bad.length ? `${ok.length} ${verb}, ${bad.length} failed` : `${plural(ok.length, 'tweak')} ${verb}`,
      sub: failure || bad.length ? 'Details below. Nothing is left half-changed.' : verb === 'applied' ? 'Your PC is tuned. Undo any of it whenever you like.' : 'Your original settings are back.',
      body: failure || bad.length || needFull ? body : null,
      dismissable: true,
      actions: needFull
        ? [{ label: 'Later', kind: 'ghost' }, { label: 'Restart now', kind: 'primary', onClick: (mm) => { mm.close(); restartFlow(); } }]
        : [{ label: 'Done', kind: 'primary' }],
    });
  }

  async function undoAllFlow() {
    if (S.batch) return;
    if (!S.init.isAdmin) return adminModal();
    const targets = S.tweaks.filter((t) => t.hasBackup && !t.oneShot);
    if (!targets.length) return toast('Nothing to undo. Rezz Tweaks has not changed anything yet.');
    modal({
      icon: 'undo',
      title: `Undo ${plural(targets.length, 'tweak')}?`,
      sub: 'Every setting Rezz Tweaks changed goes back to exactly what your PC had before.',
      body: h('div', { class: 'list' }, targets.map((t) => h('div', { class: 'row' }, h('span', { class: 'status' }, icon('undo', 14)), h('div', { class: 'rt' }, h('b', { text: t.name }))))),
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: 'Undo everything',
          kind: 'danger',
          onClick: async (cm) => {
            cm.close();
            const { m, results, failure } = await runBatch({
              title: 'Restoring your settings',
              sub: 'Putting everything back the way it was.',
              rows: targets,
              restorePoint: false,
              call: () => api('undoAll'),
            });
            summarise(m, results, failure, 'restored');
          },
        },
      ],
    });
  }

  async function restartFlow() {
    const m = modal({
      icon: 'restart',
      iconKind: 'warn',
      title: 'Restarting in 15 seconds',
      sub: 'Save your work. Your PC will restart to finish applying tweaks.',
      dismissable: false,
      actions: [
        {
          label: 'Cancel restart',
          kind: 'ghost',
          onClick: async (mm) => {
            try { await api('cancelRestart'); } catch (e) { /* ignore */ }
            mm.close();
            toast('Restart cancelled.');
          },
        },
      ],
    });
    try {
      const r = await api('restart');
      if (r && r.demo) {
        m.close();
        toast('Demo mode: a real PC would restart now.');
      }
    } catch (e) {
      m.close();
      toast(e.message, 'bad');
    }
  }

  // ---------------------------------------------------------------- My PC
  function renderPC() {
    const hw = S.init.hw;
    const card = (ic, k, v, s) =>
      h('div', { class: 'card stat' }, h('div', { class: 'k' }, icon(ic, 16), k), h('div', { class: 'v', text: v }), s ? h('div', { class: 's', text: s }) : null);
    const fits = S.tweaks.filter((t) => !t.advanced);
    $('#page-pc').replaceChildren(
      h('h2', { class: 'page-title', text: 'My PC' }),
      h('p', { class: 'page-sub', text: 'What Rezz Tweaks found, and how it shapes your recommendations.' }),
      h(
        'div',
        { class: 'stat-grid' },
        card('cpu', 'Processor', shortCpu(hw.cpu), hw.cores ? `${hw.cores} cores · ${hw.threads} threads` : ''),
        card('gpu', 'Graphics', hw.gpuName, hw.hasDiscreteGpu ? 'Dedicated GPU' : 'Integrated graphics'),
        card('ram', 'Memory', hw.ramGB ? hw.ramGB + ' GB' : 'Unknown', hw.ramGB <= 8 ? 'Tight for modern games' : hw.ramGB <= 16 ? 'Good' : 'Plenty'),
        card('disk', 'Windows drive', diskLabel(hw.systemDisk), hw.systemDisk === 'HDD' ? 'An SSD would help far more than any tweak' : ''),
        card('windows', 'System', hw.osName.replace(/^Microsoft\s+/i, ''), hw.build ? 'Build ' + hw.build : ''),
        card(hw.isLaptop ? 'laptop' : 'monitor', 'Form factor', hw.isLaptop ? 'Laptop' : 'Desktop', hw.model)
      ),
      h('h3', { class: 'section-title', text: 'How Apply All is tailored to this PC' }),
      h(
        'div',
        { class: 'card fit' },
        fits.map((t) =>
          h(
            'div',
            { class: 'row' },
            h('span', { class: 'status ' + (t.recommended.ok ? 'ok' : '') }, icon(t.recommended.ok ? 'check' : 'dash', 15, 2.2)),
            h('div', { class: 'rt' }, h('b', { text: t.name }), h('span', { text: t.recommended.reason }))
          )
        )
      )
    );
  }

  // ---------------------------------------------------------------- Activity
  async function renderActivity() {
    const host = $('#page-activity');
    let items = [];
    try {
      items = await api('activity');
    } catch (e) {
      toast(e.message, 'bad');
    }
    const fmt = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const label = { apply: 'Applied', revert: 'Restored', 'apply-all': 'Apply All', 'undo-all': 'Undo all', 'restore-point': 'Restore point' };
    host.replaceChildren(
      h('h2', { class: 'page-title', text: 'Activity' }),
      h('p', { class: 'page-sub', text: 'Everything Rezz Tweaks has done on this PC.' }),
      items.length
        ? h(
            'div',
            { class: 'card fit' },
            items.map((a) =>
              h(
                'div',
                { class: 'row' },
                h('span', { class: 'status ' + (a.ok ? 'ok' : 'fail') }, icon(a.ok ? 'check' : 'x', 15, 2.2)),
                h('div', { class: 'rt' }, h('b', { text: `${label[a.action] || a.action}: ${a.name}` }), h('span', { class: a.ok ? '' : 'err', text: a.message || '' })),
                h('span', { class: 'log-time', text: fmt(a.t) })
              )
            )
          )
        : h('div', { class: 'card empty', text: 'Nothing yet. Your changes will show up here.' }),
      items.length
        ? h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn ghost sm', onclick: async () => { await api('clearActivity'); renderActivity(); } }, 'Clear history'))
        : null
    );
  }

  // ---------------------------------------------------------------- Settings
  function renderSettings() {
    const rpBtn = h('button', { class: 'btn' }, icon('shield', 16), 'Create restore point');
    rpBtn.addEventListener('click', async () => {
      rpBtn.disabled = true;
      rpBtn.textContent = 'Creating…';
      try {
        const r = await api('restorePoint');
        toast(r.message, r.ok ? 'good' : 'bad');
      } catch (e) {
        toast(e.message, 'bad');
      }
      renderSettings();
    });
    const row = (title, desc, ...controls) =>
      h('div', { class: 'setting' }, h('div', { class: 'sx' }, h('b', { text: title }), h('span', { text: desc })), ...controls);

    $('#page-settings').replaceChildren(
      h('h2', { class: 'page-title', text: 'Settings' }),
      h('p', { class: 'page-sub', text: 'Safety nets, permissions and a few honest notes.' }),
      h(
        'div',
        { class: 'card' },
        row('Windows restore point', 'A full system snapshot you can roll back from Windows itself. Apply All offers to make one automatically.', rpBtn),
        row('Undo everything', 'Restore every setting Rezz Tweaks changed to its original value.', h('button', { class: 'btn danger', onclick: undoAllFlow }, icon('undo', 16), 'Undo all')),
        row('Administrator access', S.init.isAdmin ? 'Rezz Tweaks has the permissions it needs.' : 'Not running as administrator. Most tweaks will be blocked.', S.init.isAdmin ? null : h('button', { class: 'btn primary', onclick: relaunchAdmin }, 'Restart as admin')),
        row('Backup data', S.init.dataDir, h('button', { class: 'btn', onclick: () => api('openDataDir').catch(() => {}) }, icon('folder', 16), 'Open folder'))
      ),
      h('h3', { class: 'section-title', text: 'What to expect' }),
      h(
        'div',
        { class: 'card prose' },
        h('b', { text: 'These are real Windows settings, not magic. ' }),
        'Expect smoother frame pacing and snappier input, not a doubled frame rate. The biggest wins are always a current GPU driver, sensible in-game settings and closing heavy background apps.',
        h('ul', null,
          h('li', null, h('b', { text: 'Left out on purpose: ' }), 'registry "cleaners", disabling Windows Defender or Update, and timer-resolution / bcdedit hacks. They have no reliable benefit and can hurt.'),
          h('li', null, h('b', { text: 'Fully reversible: ' }), 'before every change, the original value is saved. Undo puts back what your PC had, not a guess.'),
          h('li', null, h('b', { text: 'Honest recommendations: ' }), 'a hard-drive PC will not be told to switch off SysMain, and a laptop will not be told to run flat out on battery.')
        )
      )
    );
  }

  // ---------------------------------------------------------------- boot
  async function boot() {
    if (!window.rezz) {
      document.body.replaceChildren(h('div', { class: 'empty', text: 'Open Rezz Tweaks through Electron (npm start).' }));
      return;
    }
    try {
      S.init = await api('init');
      buildShell();
      buildOptimize();
      await refresh();
      go('optimize');
    } catch (e) {
      document.body.replaceChildren(h('div', { class: 'empty', text: 'Could not start: ' + e.message }));
    }
  }

  boot();
})();
