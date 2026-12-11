/* Meal prep planner — UI. Data and calculations live in core.js. */
(() => {
  'use strict';
  const C = window.Core;
  const KEY = 'mealprep-v2', PREV = 'mealprep-v2-prev', PRE_UPDATE = 'mealprep-v2-preupdate', HINT = 'mealprep-install-hint', TIP = 'mealprep-tipoff';
  const VERSION = '2.1.1';
  const FMT_ORDER = ['Rice bowl', 'Curry', 'Pasta', 'Soup & chili', 'Burrito', 'Sandwich & wrap', 'Potato plate', 'Salad & noodles', 'Breakfast', 'Smoothie', 'Snack', 'Side'];
  const KIND = { night: 'Night before', long: 'Long cook', oven: 'Oven', rice: 'Rice', pasta: 'Pasta', stove: 'Stovetop', simmer: 'Simmer', cold: 'No-cook prep', pack: 'Portion & store', fresh: 'Cook' };
  const TITLES = { plan: 'Plan', have: 'Pantry check', buy: 'Shopping list', cook: 'Prep day', more: 'More' };
  const HEAT = ['Mild', 'Mild–medium', 'Medium', 'Medium–hot'];
  const STORE_SHORT = { F: 'Freezer', E: 'Early-week', C: 'Cook fresh' };
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n0 = x => Math.round(x).toLocaleString('en-US');
  const carbLabel = c => ({ 0.5: '½×', 0.75: '¾×', 1: '1×', 1.25: '1¼×', 1.5: '1½×', 2: '2×' }[c]);

  let lib, S, tab = 'plan', swReg = null, notices = [];
  const ui = { q: '', store: '', fmt: '', protein: '', exact: false, hideDone: false, sheet: null, preview: {}, open: {}, haveOpen: {} };

  // ---------------- persistence
  let saveTimer = null;
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 120); }
  function saveNow() {
    clearTimeout(saveTimer);
    try {
      const json = JSON.stringify(S);
      const day = new Date().toDateString();
      // Once a day, keep the data as it was before today's first change (a safety copy, separate from backups).
      if (localStorage.getItem(PREV + '-day') !== day) {
        const before = localStorage.getItem(KEY);
        if (before) { localStorage.setItem(PREV, before); localStorage.setItem(PREV + '-t', String(Date.now())); }
        localStorage.setItem(PREV + '-day', day);
      }
      localStorage.setItem(KEY, json);
    } catch (e) { toast('Couldn’t save on this device. Export a backup from More.'); }
  }
  function load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); }
    catch (e) { try { raw = JSON.parse(localStorage.getItem(PREV) || 'null'); notices.push('Your saved data was damaged, so yesterday’s safety copy was restored.'); } catch (e2) { raw = null; } }
    if (raw) return C.normalize(raw, lib);
    return C.defaultState();
  }
  function commit(opts = {}) { save(); if (opts.sheet !== false && ui.sheet) renderSheet(); render(); }

  // ---------------- helpers
  let toastTimer;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600); }
  const entries = () => C.planEntries(S, lib);
  const carbOf = id => (S.plan[id] ? S.plan[id].c : (ui.preview[id] && ui.preview[id].c) || S.settings.carbDefault);
  const riceOf = id => (S.plan[id] ? S.plan[id].rice : (ui.preview[id] && ui.preview[id].rice) || 'plain');
  const servOf = id => (S.plan[id] ? S.plan[id].n : (ui.preview[id] && ui.preview[id].n) || lib.byId[id].serv);
  const I = {
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.6 2.55 5.2 5.7.83-4.13 4.02.98 5.68L12 16.65l-5.1 2.68.98-5.68L3.75 9.63l5.7-.83z"/></svg>',
    starFill: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.6 2.55 5.2 5.7.83-4.13 4.02.98 5.68L12 16.65l-5.1 2.68.98-5.68L3.75 9.63l5.7-.83z"/></svg>'
  };
  // The app font has ½ ¼ ¾ but not ⅓ ⅔ ⅛ etc.; build those from digits with the font's own fraction feature
  // so every amount renders in one typeface. Form controls keep the plain glyph.
  const FRAC = { '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
  function fracify(root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => /[⅓⅔⅛⅜⅝⅞]/.test(n.nodeValue) && !n.parentElement.closest('textarea,option,select,input,script,style') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) {
      const frag = document.createDocumentFragment();
      n.nodeValue.split(/([⅓⅔⅛⅜⅝⅞])/).forEach(part => {
        if (FRAC[part]) { const sp = document.createElement('span'); sp.className = 'fr'; sp.textContent = FRAC[part]; sp.setAttribute('aria-label', part); frag.appendChild(sp); }
        else if (part) frag.appendChild(document.createTextNode(part));
      });
      n.replaceWith(frag);
    }
  }
  const storeTag = s => `<span class="tag ${s}">${STORE_SHORT[s]}</span>`;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const dateStr = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  function sortedRecipes() {
    return [...lib.recipes].sort((a, b) => (FMT_ORDER.indexOf(a.fmt) - FMT_ORDER.indexOf(b.fmt)) || a.name.localeCompare(b.name));
  }
  function mainCount() { return entries().filter(e => !C.MAIN_FMTS_EXCLUDED.includes(e.r.fmt)).reduce((a, e) => a + e.n, 0); }
  function backupOverdue() {
    const has = Object.keys(S.rate).length || S.combos.length || Object.keys(S.staples).length || Object.keys(S.fav).length;
    return has && Date.now() - Math.max(S.meta.lastBackup || 0, S.meta.created || 0) > 14 * 864e5;
  }

  // ---------------- chrome
  function updateChrome() {
    document.querySelectorAll('nav.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
    const left = C.buyList(S, lib).filter(r => !r.done).length + S.extras.filter(x => !x.d).length;
    const badge = $('buyBadge'); badge.hidden = !left; badge.textContent = left;
    $('moreBadge').hidden = !(backupOverdue() || (swReg && swReg.waiting));
    const meals = mainCount(), all = entries().reduce((a, e) => a + e.n, 0);
    $('ttl').textContent = TITLES[tab];
    $('subtitle').textContent = all ? `${meals || all} meals, ${left} to buy` : 'No meals picked yet';
    $('newWeekBtn').hidden = !(all || Object.keys(S.bought).length || Object.keys(S.pantry).length);
  }
  function render(keepScroll = true) {
    const y = window.scrollY;
    $('view').innerHTML = { plan: planView, have: haveView, buy: buyView, cook: cookView, more: moreView }[tab]();
    $('view').querySelectorAll('details[data-key]').forEach(d => { const k = tab + d.dataset.key; if (k in ui.open) d.open = ui.open[k]; });
    fracify($('view'));
    document.body.dataset.view = tab;
    updateChrome();
    if (keepScroll) window.scrollTo(0, y);
  }
  function go(t) { tab = t; render(false); window.scrollTo(0, 0); }

  // ---------------- PLAN
  function planSummary() {
    const es = entries();
    if (!es.length) {
      const starts = [...lib.presets.map((p, i) => `<button class="btn small" data-act="load-preset" data-i="${i}">${esc(p.name)}</button>`),
        ...S.combos.map((c, i) => `<button class="btn small" data-act="load-combo" data-i="${i}">${esc(c.name)}</button>`)];
      return `<div class="list"><div class="empty"><h3>Pick this week’s meals</h3><p class="small" style="margin:0 auto;max-width:34ch">Add recipes from the list, or start from a ready-made week. The shopping list and prep-day plan build themselves.</p></div>
        <div class="pad" style="padding-top:0"><div class="btns" style="justify-content:center">${starts.join('')}</div></div></div>`;
    }
    const pn = C.planNutrition(S, lib), t = pn.targets, d = pn.perDay, sp = C.storagePlan(S, lib);
    const meter = (label, val, lo, hi, unit) => {
      const max = hi * 1.2, pct = x => Math.max(0, Math.min(100, x / max * 100));
      return `<div class="meter"><div class="lbl"><span>${label}</span><span><b>${n0(val)}${unit}</b> <span class="muted">of ${n0(lo)}–${n0(hi)}${unit}</span></span></div>
        <div class="track" role="img" aria-label="${label}: ${n0(val)}${unit} a day from prepped food; target ${n0(lo)} to ${n0(hi)}${unit}"><div class="band" style="left:${pct(lo)}%;width:${pct(hi) - pct(lo)}%"></div><div class="val" style="width:${pct(val)}%"></div></div></div>`;
    };
    return `<h2 class="sec">This week<button class="btn ghost small act" data-act="save-combo">Save</button><button class="btn ghost small" data-act="clear-plan">Clear</button></h2>
      <div class="list"><div class="wk-meta"><div><b>${mainCount()}</b><span>meals</span></div><div><b>${sp.days ? (Math.round(sp.days * 2) / 2) : 0}</b><span>days at ${S.settings.mealsPerDay} a day</span></div><div><b>${es.length}</b><span>recipes</span></div></div>
      <div class="fuel">${meter('Energy', d.kcal, t.kcal[0], t.kcal[1], ' kcal')}${meter('Carbs', d.c, t.carbP[0], t.carbP[1], ' g')}${meter('Protein', d.p, t.prot[0], t.prot[1], ' g')}
      <p class="foot">Per practice day from prepped food alone, over ${S.settings.days} days. Breakfast, snacks and extra carbs fill the rest. Targets are in More.</p></div></div>
      ${sp.warn ? `<div class="note warn">${esc(sp.warn)}</div>` : ''}
      <div class="list" style="margin-top:12px">${es.map(e => weekRow(e.r)).join('')}</div>
      ${combosRow()}`;
  }
  function weekRow(r) {
    const p = S.plan[r.id], hasCarb = r.comps.some(c => c.carb);
    const sel = (act, opts, cur, label) => `<select class="mini" data-act="${act}" data-id="${r.id}" aria-label="${label} for ${esc(r.name)}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    return `<div class="li top recipe sel"><span class="dot ${r.store}" title="${STORE_SHORT[r.store]}"></span><div class="grow">
      <button class="rname" data-act="open" data-id="${r.id}">${esc(r.name)}</button>
      <div class="ctl"><span class="stepper"><button data-act="dec" data-id="${r.id}" aria-label="Fewer servings of ${esc(r.name)}">−</button><output aria-live="polite">${p.n}</output><button data-act="inc" data-id="${r.id}" aria-label="More servings of ${esc(r.name)}">+</button></span>
      ${hasCarb ? sel('carb-sel', C.CARB_STEPS.map(v => [v, carbLabel(v) + ' carbs']), p.c, 'Carb portion') : ''}
      ${r.coconut ? sel('rice-sel', [['plain', 'Plain rice'], ['coconut', 'Coconut rice']], p.rice, 'Rice') : ''}
      ${r.creatine ? `<label class="switch small"><input type="checkbox" data-act="creatine" ${S.creatine ? 'checked' : ''}>3 g creatine</label>` : ''}</div></div></div>`;
  }
  function combosRow() {
    const items = [...lib.presets.map((p, i) => `<button class="chip" data-act="load-preset" data-i="${i}">${esc(p.name)}</button>`),
      ...S.combos.map((c, i) => `<button class="chip" data-act="load-combo" data-i="${i}">${esc(c.name)}</button>`)];
    return `<details class="plain noprint" data-key="wk"><summary>Load a saved week</summary><div class="chips">${items.join('')}</div></details>`;
  }
  function filterBar() {
    const st = [['', 'All'], ['F', 'Freezer'], ['E', 'Early-week'], ['C', 'Cook fresh'], ['fav', 'Favorites'], ['sel', 'This week']];
    const fmts = FMT_ORDER.filter(f => lib.recipes.some(r => r.fmt === f));
    const prots = [...new Set(lib.recipes.map(r => r.protein))].sort();
    const active = (ui.fmt ? 1 : 0) + (ui.protein ? 1 : 0);
    return `<div class="search-wrap noprint"><input type="search" id="search" placeholder="Search recipes or ingredients" aria-label="Search recipes" value="${esc(ui.q)}" autocomplete="off">
      <div class="chips" style="margin-top:8px">${st.map(([v, l]) => `<button class="chip" data-act="filter-store" data-v="${v}" aria-pressed="${ui.store === v}">${['F', 'E', 'C'].includes(v) ? `<span class="dot ${v}"></span>` : ''}${l}</button>`).join('')}</div></div>
      <details class="plain noprint" data-key="flt" ${active ? 'open' : ''}><summary>Meal type and protein${active ? ` (${active})` : ''}</summary><div class="filters"><select id="fFmt" aria-label="Meal type"><option value="">All meal types</option>${fmts.map(f => `<option ${ui.fmt === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
      <select id="fProt" aria-label="Protein"><option value="">All proteins</option>${prots.map(p => `<option ${ui.protein === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div></details>`;
  }
  function matches(r) {
    if (ui.store === 'fav' && !S.fav[r.id]) return false;
    if (ui.store === 'sel' && !S.plan[r.id]) return false;
    if (['F', 'E', 'C'].includes(ui.store) && r.store !== ui.store) return false;
    if (ui.fmt && r.fmt !== ui.fmt) return false;
    if (ui.protein && r.protein !== ui.protein) return false;
    if (ui.q) {
      const hay = [r.name, r.cuisine, r.protein, r.fmt, ...r.comps.flatMap(c => c.parsed.map(p => p.k))].join(' ').toLowerCase();
      return ui.q.toLowerCase().split(/\s+/).every(w => hay.includes(w));
    }
    return true;
  }
  function segCarb(id, attrs = '') {
    const c = carbOf(id);
    return `<span class="seg" role="group" aria-label="Carb portion">${C.CARB_STEPS.map(v => `<button data-act="carb" data-id="${id}" data-v="${v}" ${attrs} aria-pressed="${v === c}">${carbLabel(v)}</button>`).join('')}</span>`;
  }
  function segRice(id, attrs = '') {
    const r = riceOf(id);
    return `<span class="seg" role="group" aria-label="Rice style">${[['plain', 'Plain'], ['coconut', 'Coconut']].map(([v, l]) => `<button data-act="rice" data-id="${id}" data-v="${v}" ${attrs} aria-pressed="${v === r}">${l}</button>`).join('')}</span>`;
  }
  function recipeCard(r) {
    const p = S.plan[r.id], ns = C.perServing(r, carbOf(r.id), riceOf(r.id), lib), rate = S.rate[r.id];
    return `<div class="li recipe ${p ? 'sel' : ''}"><span class="dot ${r.store}" title="${STORE_SHORT[r.store]}"></span><div class="grow">
      <button class="rname" data-act="open" data-id="${r.id}">${esc(r.name)}${S.fav[r.id] ? `<span class="favmark" aria-label="favorite">${I.starFill}</span>` : ''}</button>
      <div class="m"><span>${r.time.t} min</span><span>${n0(ns.p)} g protein</span><span>${n0(ns.c)} g carbs</span>${rate && rate.s ? `<span>${rate.s}/5</span>` : ''}</div></div>
      ${p ? `<button class="icon added" data-act="open" data-id="${r.id}" aria-label="${esc(r.name)} is in this week, ${p.n} servings">${I.check}</button>`
        : `<button class="icon add" data-act="add" data-id="${r.id}" aria-label="Add ${esc(r.name)}, ${r.serv} servings">${I.plus}</button>`}</div>`;
  }
  function recipeList() {
    const list = sortedRecipes().filter(matches);
    if (!list.length) return `<div class="list"><div class="empty">No recipes match. <button class="btn ghost small" data-act="filter-clear">Clear search and filters</button></div></div>`;
    const grouped = !ui.q && !ui.fmt;
    let html = '', cur = null, open = false;
    for (const r of list) {
      if (grouped && r.fmt !== cur) { if (open) html += '</div>'; cur = r.fmt; html += `<div class="group-head">${esc(cur)}</div><div class="list">`; open = true; }
      else if (!grouped && !open) { html += '<div class="list" style="margin-top:8px">'; open = true; }
      html += recipeCard(r);
    }
    return html + (open ? '</div>' : '');
  }
  function recsCard() {
    const recs = C.recommend(S, lib, 3);
    if (!recs.length) return '';
    return `<h2 class="sec">Goes well with this week</h2><div class="list">
      ${recs.map(x => `<div class="li recipe"><span class="dot ${x.r.store}" title="${STORE_SHORT[x.r.store]}"></span><div class="grow"><button class="rname" data-act="open" data-id="${x.r.id}">${esc(x.r.name)}</button>
        <div class="m"><span>${x.shared.length} shared ingredient${x.shared.length === 1 ? '' : 's'}</span>${x.uses.length ? `<span>uses up ${esc(x.uses.slice(0, 2).map(k => k.toLowerCase()).join(' and '))}</span>` : ''}</div></div>
        <button class="icon add" data-act="add" data-id="${x.r.id}" aria-label="Add ${esc(x.r.name)}">${I.plus}</button></div>`).join('')}</div>`;
  }
  function installHint() {
    if (isStandalone() || localStorage.getItem(HINT)) return '';
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return `<div class="note info noprint"><div class="grow"><b>Install the app</b>
      ${ios ? 'In Safari, tap Share, then Add to Home Screen. Use the Home Screen icon from then on: it works offline and keeps your data.'
        : 'iPhone: Safari → Share → Add to Home Screen. Mac: Safari → File → Add to Dock, or the install button in Chrome’s address bar.'}</div>
      <button class="icon" data-act="dismiss-hint" aria-label="Dismiss">${I.x}</button></div>`;
  }
  function planView() {
    const n = notices.splice(0).map(m => `<div class="note warn">${esc(m)}</div>`).join('');
    const count = lib.recipes.filter(matches).length;
    return `${n}${updateBanner()}${installHint()}<div class="plan-grid"><section class="week" aria-label="This week">${planSummary()}</section>
      <section class="browse" aria-label="Recipes">${recsCard()}<h2 class="sec">Recipes<span class="act tiny muted" id="count">${count}</span></h2>${filterBar()}<div id="list">${recipeList()}</div></section></div>`;
  }

  // ---------------- HAVE
  function haveView() {
    const rows = C.needs(S, lib).filter(s => s.total > C.EPS);
    const carry = Object.entries(S.carry).filter(([k]) => lib.items[k]);
    const staples = rows.filter(s => s.staple && !s.out), active = rows.filter(s => !s.staple || s.out);
    const recheck = active.filter(s => s.recheck);
    const suggestable = active.filter(s => lib.items[s.k].staple && !s.staple).length;
    const ready = active.filter(s => s.enough || s.have >= s.total - C.EPS).length;
    let html = rows.length ? `<p class="lead">Tick anything already in the kitchen so it stays off the shopping list. <b>${ready}</b> of ${active.length} covered.</p>`
      : `<div class="list"><div class="empty"><h3>Nothing to check yet</h3><p class="small" style="margin:0">Pick meals on the Plan tab. Only the ingredients they need show up here.</p><p style="margin-bottom:0"><button class="btn primary" data-tab="plan">Choose meals</button></p></div></div>`;
    if (carry.length) html += `<h2 class="sec">Maybe left from last week</h2><p class="lead">Only use these if they’re still good.</p><div class="list">
      ${carry.map(([k, c]) => { const it = lib.items[k], g = C.KEEP[it.keep] || C.KEEP.shelf; return `<div class="li top"><div class="grow"><div class="t">${esc(k)}, about ${esc(C.fmtBase(c.q, it))}</div>
        <div class="m"><span>${esc(g.text)} Saved ${dateStr(c.d)}.</span></div></div><button class="btn small primary" data-act="carry-yes" data-k="${esc(k)}">I have it</button>
        <button class="icon" data-act="carry-no" data-k="${esc(k)}" aria-label="Not available">${I.x}</button></div>`; }).join('')}</div>`;
    if (recheck.length) html += `<div class="note warn">Your plan grew since you marked these as enough. Check again: ${esc(recheck.map(s => s.k).join(', '))}.</div>`;
    if (suggestable) html += `<div class="note info noprint"><span class="grow">${suggestable} of these are spices, oils and pantry basics you probably keep in stock.</span><button class="btn small" data-act="suggest-staples">Mark as stocked</button></div>`;
    for (const [cat, list] of C.groupByCat(active, lib)) {
      html += `<div class="group-head">${esc(cat)}</div><div class="list">` + list.map(s => {
        const it = s.item, open = ui.haveOpen[s.k] || s.have > 0;
        return `<div class="li item hv" style="flex-wrap:wrap"><div class="grow"><div class="t">${esc(s.k)}${it.d ? ` <small>${esc(it.d)}</small>` : ''}</div>
          <div class="m"><span>need ${esc(C.fmtBase(s.total, it))}</span>${s.have > 0 && !s.enough ? `<span>have ${esc(C.fmtBase(s.have, it))}</span>` : ''}</div>
          ${s.recheck ? `<div class="flag">Need went up. Still enough?</div>` : ''}</div>
          <button class="btn ghost small" data-act="have-more" data-k="${esc(s.k)}" aria-expanded="${open}" aria-label="Partial amount or always stocked: ${esc(s.k)}">Some</button>
          <button class="toggle" data-act="enough" data-k="${esc(s.k)}" aria-pressed="${s.enough}">Have it</button>
          ${open ? `<div class="have-more" style="flex-basis:100%;padding:8px 0 0"><label class="row small" style="gap:8px">I have <input type="number" inputmode="decimal" min="0" step="any" data-have="${esc(s.k)}" value="${s.have || ''}" placeholder="0" aria-label="Amount of ${esc(s.k)} you have, in ${esc(it.unit)}" ${s.enough ? 'disabled' : ''}> ${esc(it.unit)}</label>
          <button class="toggle quiet" data-act="staple" data-k="${esc(s.k)}" aria-pressed="${s.staple}" style="margin-left:auto">Always stocked</button></div>` : ''}</div>`;
      }).join('') + '</div>';
    }
    if (staples.length) html += `<details data-key="d1" class="list" style="margin-top:24px"><summary>Always stocked<span class="sum">${staples.length} items, not on your list</span></summary>
      <div class="body"><p class="tiny muted" style="margin-top:0">Running low on one? Tap it to put it on the shopping list.</p><div class="btns">${staples.map(s => `<button class="chip" data-act="out" data-k="${esc(s.k)}">${esc(s.k)}</button>`).join('')}</div></div></details>`;
    return html;
  }

  // ---------------- BUY
  function spareList(rows) {
    const out = [];
    for (const r of rows) {
      if (!r.buy || !r.item.buy || !r.item.buy.pk) continue;
      const total = r.done ? r.buy.total : r.bought + r.buy.total;
      const spare = total - r.remaining;
      const perish = ['herb', 'produce', 'dairy'].includes(r.item.keep);
      if (perish && spare > r.item.buy.pk * 0.35) out.push(`${C.fmtBase(spare, r.item)} ${r.k.toLowerCase()}`);
    }
    return out;
  }
  function buyView() {
    const rows = C.buyList(S, lib), left = rows.filter(r => !r.done), done = rows.filter(r => r.done);
    const recheck = C.needs(S, lib).filter(s => s.recheck);
    const outStaples = Object.keys(S.staples).filter(k => !S.out[k]).sort();
    if (!rows.length && !S.extras.length) return `<div class="list"><div class="empty"><h3>${entries().length ? 'Nothing left to buy' : 'No list yet'}</h3><p class="small" style="margin:0">${entries().length ? 'You have everything this week’s meals need.' : 'Pick meals on the Plan tab and the list builds itself.'}</p></div></div>${extrasCard()}`;
    const total = rows.length + S.extras.length, got = done.length + S.extras.filter(x => x.d).length;
    let html = `<div class="toolbar noprint"><span class="grow"><b>${got}</b> of ${total} in the cart</span><button class="btn small" data-act="copy-list">Copy</button><button class="btn small" data-act="print">Print</button></div>
      <div class="progress noprint" aria-hidden="true"><div style="width:${total ? got / total * 100 : 0}%"></div></div>
      <div class="toolbar noprint"><button class="toggle" data-act="toggle-exact" aria-pressed="${ui.exact}">Recipe amounts</button><button class="toggle" data-act="toggle-hide" aria-pressed="${ui.hideDone}">Hide checked</button></div>
      <p class="tiny muted noprint" style="margin:0 0 4px">Amounts are rounded up to whole packages. Recipe amounts shows exactly what the meals use.</p>`;
    if (recheck.length) html += `<div class="note warn">Re-check at home: ${esc(recheck.map(s => s.k).join(', '))}. You marked them as enough before the plan grew.</div>`;
    const basics = left.filter(r => lib.items[r.k].staple && !r.staple).length;
    if (basics >= 3) html += `<div class="note info noprint"><span class="grow">${basics} items are pantry basics you probably already have.</span><button class="btn small" data-act="suggest-staples">Mark as stocked</button></div>`;
    const visible = ui.hideDone ? left : rows;
    for (const [cat, list] of C.groupByCat(visible, lib)) {
      list.sort((a, b) => (a.done - b.done) || a.k.localeCompare(b.k));
      html += `<div class="group-head">${esc(cat)}</div><div class="list">` + list.map(r => {
        const it = r.item, spare = (r.done ? r.buy.total : r.bought + r.buy.total) - r.remaining;
        const exact = ui.exact ? `<div class="exact">Recipes need ${esc(C.fmtBase(r.total, it))}${r.have ? `, you have ${esc(C.fmtBase(r.have, it))}` : ''}${spare > C.EPS && it.buy ? `, about ${esc(C.fmtBase(spare, it))} extra` : ''}</div>` : '';
        const partial = r.partial ? `<div class="flag">Plan grew: buy ${esc(r.buy.text)} more</div>` : '';
        return `<label class="li item ${r.done ? 'done' : ''}"><input type="checkbox" data-act="buy" data-k="${esc(r.k)}" ${r.done ? 'checked' : ''} aria-label="${esc(r.k)}">
          <div class="grow"><div class="t"><span class="nm">${esc(r.k)}</span>${it.d ? ` <small>${esc(it.d)}</small>` : ''}${r.out && r.total < C.EPS ? ' <small>restock</small>' : ''}</div>${exact}${partial}</div>
          <div class="q"><span class="nm">${esc(r.buy.text)}</span>${r.buy.detail ? `<small>${esc(r.buy.detail)}</small>` : ''}</div></label>`;
      }).join('') + '</div>';
    }
    html += extrasCard();
    const spare = spareList(rows);
    if (spare.length) html += `<div class="note info noprint"><span class="grow"><b>You’ll have extra</b>${esc(spare.join(', '))}. Recipes that use them up show on the Plan tab.</span></div>`;
    if (outStaples.length) html += `<details data-key="d2" class="list noprint" style="margin-top:24px"><summary>Always stocked<span class="sum">${outStaples.length} items, not on the list</span></summary><div class="body"><p class="tiny muted" style="margin-top:0">Out of one? Tap it to add it.</p>
      <div class="btns">${outStaples.map(k => `<button class="chip" data-act="out" data-k="${esc(k)}">${esc(k)}</button>`).join('')}</div></div></details>`;
    return html;
  }
  function extrasCard() {
    return `<div class="group-head">Other items</div><div class="list">${S.extras.map((x, i) => `<label class="li item ${x.d ? 'done' : ''}"><input type="checkbox" data-act="extra" data-i="${i}" ${x.d ? 'checked' : ''} aria-label="${esc(x.t)}">
      <div class="grow"><div class="t"><span class="nm">${esc(x.t)}</span></div></div><button class="icon noprint" data-act="extra-del" data-i="${i}" aria-label="Remove ${esc(x.t)}">${I.x}</button></label>`).join('')}
      <div class="li noprint"><input type="text" id="extraInput" placeholder="Add an item, like paper towels" aria-label="Add an item" enterkeyhint="done">
      <button class="btn small" data-act="extra-add">Add</button></div></div>`;
  }
  function listText() {
    const rows = C.buyList(S, lib).filter(r => !r.done);
    const parts = C.groupByCat(rows, lib).map(([cat, list]) => cat + '\n' + list.map(r => `- ${r.k}: ${r.buy.text}${r.buy.detail ? ` (${r.buy.detail})` : ''}`).join('\n'));
    const ex = S.extras.filter(x => !x.d).map(x => '- ' + x.t);
    if (ex.length) parts.push('Other\n' + ex.join('\n'));
    return parts.join('\n\n');
  }

  // ---------------- COOK
  const taskKey = (r, t) => `${r.id}:${r.steps.findIndex(s => s.t === t.t)}`;
  function taskRow(key, title, text, minutes) {
    const done = !!S.done[key];
    return `<label class="li top task ${done ? 'done' : ''}"><input type="checkbox" data-act="task" data-key="${esc(key)}" ${done ? 'checked' : ''} aria-label="${esc(title)}">
      <div class="grow"><div class="t">${esc(title)}${minutes ? ` <span class="muted" style="font-weight:400;white-space:nowrap">${minutes} min</span>` : ''}</div><div class="x">${text}</div></div></label>`;
  }
  const stepRow = t => taskRow(taskKey(t.r, t), t.r.name, esc(t.t), t.m);
  function riceRows(sc) {
    const out = [];
    const per = { plain: [], coconut: [] };
    for (const e of entries()) if (e.r.store !== 'C') for (const l of C.recipeLines(e.r, e.n, e.c, e.rice)) if (l.k === C.RICE && !sc.riceBatches.special.some(x => x.r.id === e.r.id)) per[e.rice === 'coconut' ? 'coconut' : 'plain'].push(`${esc(e.r.name)} ${esc(C.fmtAmount(l.q, 'cup'))}`);
    if (sc.riceBatches.plain > C.EPS) out.push(taskRow('rice:plain', 'Rice cooker or pot', `Rinse and cook <b>${esc(C.fmtAmount(sc.riceBatches.plain, 'cup'))} dry jasmine rice</b> (plain). Split it: ${per.plain.join(', ')}. Cook in batches if it’s more than your cooker holds.`, 30));
    if (sc.riceBatches.coconut > C.EPS) {
      const coco = sc.riceBatches.coconut * 6.75;
      out.push(taskRow('rice:coconut', 'Coconut rice', `Rinse well, then cook <b>${esc(C.fmtAmount(sc.riceBatches.coconut, 'cup'))} dry rice</b> with <b>${esc(C.fmtAmount(coco, 'oz'))} light coconut milk</b> (about ${Math.round(coco / 13.5 * 10) / 10} cans) plus water to your cooker’s normal liquid level, and a pinch of salt; finish with lime. For ${per.coconut.join(', ')}.`, 35));
    }
    for (const t of sc.riceNotes) if (!/^Rinse the rice and cook it in a rice cooker or covered pot\.$/.test(t.t)) out.push(stepRow(t));
    return out.join('');
  }
  function cookView() {
    const sc = C.schedule(S, lib), sp = C.storagePlan(S, lib), es = entries();
    if (!es.length) return `<div class="list"><div class="empty"><h3>No prep day yet</h3><p class="small" style="margin:0">Pick meals on the Plan tab. The cooking order, oven groups and fridge/freezer split appear here.</p></div></div>`;
    let html = '';
    if (!sc.empty) {
      const h = m => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : `${m} min`;
      const doneN = Object.keys(S.done).length;
      html += `<div class="time-head"><b>${h(Math.round(sc.elapsed / 5) * 5)}</b><span class="grow muted small">start to finish, about ${h(Math.round(sc.handsOn / 5) * 5)} hands-on</span>${doneN ? '<button class="btn ghost small" data-act="reset-tasks">Untick all</button>' : ''}</div>`;
      const phase = (title, hint, body) => body ? `<li><h3>${title}<span>${hint}</span></h3><div class="list">${body}</div></li>` : '';
      let start = sc.long.map(stepRow).join('');
      sc.ovens.forEach((g, i) => { start += `<div class="oven">${i ? 'Then set' : 'Preheat'} the oven to ${g.temp}°F, about ${g.minutes} min${g.tasks.length > 2 ? '. Use two racks and rotate halfway' : ''}</div>` + g.tasks.map(stepRow).join(''); });
      start += riceRows(sc);
      const pasta = Object.entries(sc.pastaTotal);
      if (pasta.length) start += taskRow('pasta', 'Pasta pot', `Boil one big pot of well-salted water and cook the pasta in turn: ${pasta.map(([n, q]) => `${esc(n)} ${esc(C.fmtAmount(q, 'oz'))}`).join(', ')}.`, 15) + sc.pastaNotes.map(stepRow).join('');
      html += `<ol class="phases">${phase('Night before', 'marinate and soak', sc.night.map(stepRow).join(''))}${phase('Start first', 'long cooks, oven, rice', start)}
        ${phase('While that cooks', 'stovetop', [...sc.simmer, ...sc.stove].map(stepRow).join(''))}${phase('In the gaps', 'no-cook prep', sc.cold.map(stepRow).join(''))}
        ${phase('Portion and store', 'within 2 hours', sc.pack.map(stepRow).join('') + taskRow('label', 'Everything', 'Cool in shallow containers, label with recipe and date, then refrigerate or freeze within 2 hours (1 hour above 90°F).', 10))}</ol>`;
    }
    const lines = arr => arr.map(x => `${esc(x.r.name)} ×${x.n}`).join(', ');
    const srow = (cls, title, body, foot) => `<div class="li top"><span class="dot ${cls}"></span><div class="grow"><div class="t">${title}</div><div class="x small">${body}</div>${foot ? `<div class="tiny muted" style="margin-top:4px">${foot}</div>` : ''}</div></div>`;
    if (sp.early.length || sp.fridge.length || sp.freeze.length) html += `<h2 class="sec">Fridge or freezer</h2><div class="list">
      ${sp.early.length ? srow('E', 'Eat first', lines(sp.early)) : ''}${sp.fridge.length ? srow('', `Fridge, days 1–${S.settings.fridgeDays}`, lines(sp.fridge)) : ''}
      ${sp.freeze.length ? srow('F', 'Freeze now', lines(sp.freeze), 'Each evening, move the next day’s meals to the fridge to thaw.') : ''}</div>${sp.warn ? `<div class="note warn">${esc(sp.warn)}</div>` : ''}`;
    if (sc.fresh.length) html += `<h2 class="sec">Cook fresh during the week</h2><div class="list">${sc.fresh.map(e => `<div class="li"><span class="dot C"></span><div class="grow"><button class="rname" data-act="open" data-id="${e.r.id}">${esc(e.r.name)}</button><div class="m"><span>${e.n} servings</span><span>${e.r.time.t} min</span></div></div></div>`).join('')}</div>`;
    html += `<h2 class="sec">This week’s recipes</h2><div class="list">${es.map(e => `<div class="li"><span class="dot ${e.r.store}"></span><div class="grow"><button class="rname" data-act="open" data-id="${e.r.id}">${esc(e.r.name)}</button><div class="m"><span>${e.n} servings</span>${e.c !== 1 ? `<span>${carbLabel(e.c)} carbs</span>` : ''}${e.rice === 'coconut' ? '<span>coconut rice</span>' : ''}</div></div></div>`).join('')}</div>`;
    html += `<div class="note info" style="margin-top:24px"><span class="grow"><b>Food safety</b>Fridge at 40°F or colder, freezer at 0°F. Eat refrigerated cooked food within 3–4 days. Thaw in the fridge and reheat to 165°F (fish just until hot). Pack school meals with an ice pack. <a href="https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts" target="_blank" rel="noopener">Storage charts</a></span></div>`;
    return html;
  }

  // ---------------- MORE
  function gameDay() {
    const tip = localStorage.getItem(TIP) || '18:00', t = C.targets(S.settings);
    const [h, m] = tip.split(':').map(Number);
    const at = off => { const d = new Date(2000, 0, 1, h, m + off); return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
    const row = (when, what) => `<div class="li top" style="padding-left:0;padding-right:0"><div class="q" style="text-align:left;min-width:7.5em;font-size:15px">${when}</div><div class="grow small">${what}</div></div>`;
    return `<label class="field">Tip-off time<input type="time" id="tipoff" value="${esc(tip)}"></label>
      <div style="margin-top:8px">${row(`${at(-240)}–${at(-180)}`, `Carb-rich meal: about ${n0(t.kg * 1.5)}–${n0(t.kg * 2.5)} g carbs (extra rice or pasta), moderate protein, easy on fat and fiber. About 2 cups of fluid.`)}
      ${row(`${at(-90)}–${at(-45)}`, 'Top-up snack if hungry: bagel with honey, a banana, or a peanut butter–banana sandwich (30–60 g carbs). Sip water.')}
      ${row('During', 'Water at breaks. A sports drink (30–60 g carbs an hour) helps if you play more than about an hour or sweat heavily.')}
      ${row(at(120), `Within an hour after: carbs plus ${t.recoveryProt[0]}–${t.recoveryProt[1]} g protein, like chocolate milk or a meal. Playing again within a day? Aim for ~${t.recovery[0]}–${t.recovery[1]} g carbs an hour for the first few hours.`)}</div>
      <p class="tiny muted">Pre-exercise guidance is 1–4 g carbs per kg in the 1–4 hours before (about ${t.preGame[0]}–${t.preGame[1]} g for you). Try new routines at practice, not before a big game.</p>`;
  }
  function moreView() {
    const s = S.settings, t = C.targets(s);
    const num = (key, i, label, step = 'any') => `<label class="field">${label}<input type="number" inputmode="decimal" step="${step}" data-set="${key}" ${i !== null ? `data-i="${i}"` : ''} value="${i !== null ? s[key][i] : s[key]}"></label>`;
    const persisted = ui.persisted === true ? 'protected from automatic cleanup' : ui.persisted === false ? 'may be cleared if the device runs low on space' : 'checking…';
    const sec = (key, title, sum, body, open) => `<details data-key="${key}" class="list" ${open ? 'open' : ''}><summary>${title}${sum ? `<span class="sum">${sum}</span>` : ''}</summary><div class="body">${body}</div></details>`;
    let html = `${updateBanner()}`;
    if (backupOverdue()) html += `<div class="note warn"><span class="grow">It’s been a while since your last backup. Ratings, saved weeks and staples live only on this device.</span><button class="btn small" data-act="export">Back up</button></div>`;
    html += `<h2 class="sec">Nutrition</h2>` + sec('d3', 'Fuel targets', `${n0(t.carbP[0])}–${n0(t.carbP[1])} g carbs`, `
      <p class="tiny muted">Adjustable starting estimates based on body weight (ACSM, Academy of Nutrition and Dietetics and Dietitians of Canada). Watch hunger, energy and weekly weight, and adjust.</p>
      <div class="grid2">${num('wt', null, 'Body weight (lb)', '1')}
      <label class="field">Default carb portion<select data-set="carbDefault">${C.CARB_STEPS.map(v => `<option value="${v}" ${v === s.carbDefault ? 'selected' : ''}>${carbLabel(v)}</option>`).join('')}</select></label>
      ${num('mealsPerDay', null, 'Prepped meals a day', '1')}${num('days', null, 'Days the prep covers', '1')}</div>
      <details data-key="d3a" class="plain"><summary>Adjust the target ranges</summary><div class="grid2">
      ${num('kcal', 0, 'Practice-day kcal, low', '50')}${num('kcal', 1, 'Practice-day kcal, high', '50')}
      ${num('carbP', 0, 'Carbs g/kg practice, low')}${num('carbP', 1, 'Carbs g/kg practice, high')}
      ${num('carbR', 0, 'Carbs g/kg rest day, low')}${num('carbR', 1, 'Carbs g/kg rest day, high')}
      ${num('prot', 0, 'Protein g/kg, low')}${num('prot', 1, 'Protein g/kg, high')}</div></details>
      <div class="kv" style="margin-top:12px"><b>Practice day</b><span>${n0(t.carbP[0])}–${n0(t.carbP[1])} g carbs, ${n0(s.kcal[0])}–${n0(s.kcal[1])} kcal</span><b>Rest day</b><span>${n0(t.carbR[0])}–${n0(t.carbR[1])} g carbs</span><b>Protein</b><span>${t.prot[0]}–${t.prot[1]} g, in 4–5 meals of 25–40 g</span><b>Fiber</b><span>about 38 g</span></div>
      <p class="tiny muted">For ${s.wt} lb (${t.kg} kg). Recipe nutrition is estimated and can be off by 10–20%.</p>`)
      + `<div style="margin-top:12px">` + sec('d4', 'Game-day timing', '', gameDay()) + `</div><div style="margin-top:12px">` + sec('d5', 'Supplements', '', `<div class="small"><p><b>Creatine monohydrate</b> — the strongest evidence of any supplement for repeated sprints and strength. 3–5 g a day, any time, no loading needed. Use a single-ingredient product that’s NSF Certified for Sport. The high school federation (NFHS) opposes performance supplements for high school athletes, so check your school’s rules. <label class="row" style="gap:8px;margin-top:6px"><input type="checkbox" data-act="creatine" ${S.creatine ? 'checked' : ''} style="width:22px;height:22px;accent-color:var(--acc)"> Add 3 g to the smoothie recipe</label></p>
      <p><b>Whey or chocolate milk</b> — convenience protein when meals fall short. Not required.</p>
      <p><b>Vitamin D</b> — only to correct a measured low level; ask for a blood test, especially in winter for an indoor sport.</p>
      <p><b>Omega-3</b> — eat fish twice a week first (salmon bowls, onigiri). Fish-oil pills have emerging, mixed evidence.</p>
      <p><b>Low priority</b> — collagen + vitamin C, tart cherry, beetroot juice: emerging or mostly endurance evidence. <b>Skip</b> magnesium unless your diet is short, BCAAs, testosterone boosters and proprietary blends.</p></div>`) + `</div>`;
    html += `<h2 class="sec">Your data</h2>` + sec('d6', 'Saved weeks', S.combos.length ? String(S.combos.length) : 'none', S.combos.length ? S.combos.map((c, i) => `<div class="li" style="padding-left:0;padding-right:0"><div class="grow"><div class="t">${esc(c.name)}</div><div class="m"><span>${Object.entries(c.plan).map(([id, p]) => `${esc(lib.byId[id].name)} ×${p.n}`).join(', ')}</span></div></div>
        <button class="btn small" data-act="load-combo" data-i="${i}">Load</button><button class="icon" data-act="del-combo" data-i="${i}" aria-label="Delete ${esc(c.name)}">${I.x}</button></div>`).join('') : '<p class="small muted" style="margin:0">On the Plan tab, tap Save next to This week to keep a combination you like.</p>')
      + `<div style="margin-top:12px">` + sec('d7', 'Ratings and notes', Object.keys(S.rate).length ? String(Object.keys(S.rate).length) : 'none', Object.keys(S.rate).length ? Object.entries(S.rate).sort((a, b) => b[1].s - a[1].s).map(([id, v]) => `<div class="li" style="padding-left:0;padding-right:0"><div class="grow"><button class="rname" data-act="open" data-id="${id}">${esc(lib.byId[id].name)}</button><div class="m">${v.s ? `<span>${v.s}/5</span>` : ''}${v.note ? `<span>${esc(v.note)}</span>` : ''}</div></div></div>`).join('') : '<p class="small muted" style="margin:0">Open a recipe to rate it after you’ve made it. Ratings improve the suggestions.</p>') + `</div>`
      + `<div style="margin-top:12px">` + sec('d8', 'Always-stocked items', Object.keys(S.staples).length ? String(Object.keys(S.staples).length) : 'none', Object.keys(S.staples).length ? `<p class="tiny muted" style="margin-top:0">Tap one to put it back on the shopping list each week.</p><div class="btns">${Object.keys(S.staples).sort().map(k => `<button class="chip" data-act="staple-remove" data-k="${esc(k)}" aria-label="Remove ${esc(k)} from always stocked">${esc(k)}</button>`).join('')}</div>` : '<p class="small muted" style="margin:0">Mark items on the Have tab.</p>') + `</div>`
      + `<div style="margin-top:12px">` + sec('d9', 'Backup and other devices', S.meta.lastBackup ? 'backed up ' + dateStr(S.meta.lastBackup) : 'never backed up', `
      <p class="small" style="margin-top:0">Everything stays on this device, ${persisted}. No account, no server.</p>
      <div class="btns"><button class="btn primary" data-act="export">Back up</button><button class="btn" data-act="restore">Restore</button></div>
      <p class="tiny muted">Backups save to Files or iCloud Drive and restore on any device.</p>
      <div class="btns"><button class="btn small" data-act="copy-link" ${entries().length ? '' : 'disabled'}>Copy plan link</button><button class="btn small" data-act="paste-link">Paste plan link</button></div>
      <p class="tiny muted">Send just this week’s meals to another device: copy the link, send it to yourself, then paste it in the app there.</p>${autoCopies()}`, backupOverdue()) + `</div>`;
    html += `<h2 class="sec">About</h2>` + sec('d10', 'About this app', 'version ' + VERSION, `<p class="small" style="margin-top:0">${lib.recipes.length} recipes with complete instructions. Package sizes are typical US sizes; prices aren’t tracked; nutrition is estimated. Sources: ACSM, Academy of Nutrition and Dietetics and Dietitians of Canada position stand (2016); IOC supplement consensus (2018); AIS Supplement Framework; USDA and FoodSafety.gov storage charts.</p>
      <button class="btn small ghost danger" data-act="wipe">Erase all data on this device</button>`);
    return html;
  }
  function autoCopies() {
    const list = [[PRE_UPDATE, 'before the last app update'], [PREV, 'start of the last day you used it']]
      .filter(([k]) => localStorage.getItem(k)).map(([k, label]) => {
        const t = Number(localStorage.getItem(k + '-t')) || 0;
        return `<button class="btn small ghost" data-act="restore-auto" data-k="${k}">Undo to ${label}${t ? ' (' + dateStr(t) + ')' : ''}</button>`;
      });
    return list.length ? `<p class="tiny muted" style="margin:16px 0 4px">Automatic copies on this device</p><div class="btns">${list.join('')}</div>` : '';
  }
  function updateBanner() { return swReg && swReg.waiting ? `<div class="note info"><span class="grow">A new version is ready.</span><button class="btn small primary" data-act="update">Update</button></div>` : ''; }

  // ---------------- recipe sheet
  function openRecipe(id) { ui.sheet = { type: 'recipe', id }; renderSheet(); const d = $('sheet'); if (!d.open) d.showModal(); d.scrollTop = 0; }
  function closeSheet() { ui.sheet = null; const d = $('sheet'); if (d.open) d.close(); }
  function renderSheet() {
    const d = $('sheet');
    if (!ui.sheet) return;
    if (ui.sheet.type === 'reset') { d.innerHTML = resetSheet(); fracify(d); return; }
    const r = lib.byId[ui.sheet.id], p = S.plan[r.id];
    const n = servOf(r.id), c = carbOf(r.id), rice = riceOf(r.id), sc = n / r.serv;
    const ns = C.perServing(r, c, rice, lib), rate = S.rate[r.id] || { s: 0, note: '' };
    const lines = C.recipeLines(r, n, c, rice, { creatine: S.creatine });
    const comps = [];
    for (const l of lines) { let g = comps.find(x => x.name === l.comp); if (!g) comps.push(g = { name: l.comp, carb: l.carb, ls: [] }); g.ls.push(l); }
    const pv = p ? '' : 'data-preview="1"';
    const storeLong = { F: 'Freezer-friendly', E: 'Eat early in the week', C: 'Cook fresh' }[r.store];
    d.innerHTML = `<div class="sheet-head"><button class="btn ghost" data-act="close-sheet" aria-label="Close">${I.back}Back</button><span class="sp"></span>
      <button class="icon fav" data-act="fav" data-id="${r.id}" aria-pressed="${!!S.fav[r.id]}" aria-label="Favorite">${I.star}</button></div>
      <div class="sheet-body">
      <div class="store"><span class="dot ${r.store}"></span>${storeLong}</div>
      <h2 class="sheet-title" id="sheetTitle">${esc(r.name)}</h2>
      <div class="facts"><span>${esc(r.cuisine)} ${esc(r.fmt.toLowerCase())}</span><span>${r.time.a} min active, ${r.time.t} total</span><span>${HEAT[r.heat]}</span></div>
      <div class="list pad">
        <div class="row" style="flex-wrap:wrap"><span class="stepper"><button data-act="dec" data-id="${r.id}" ${pv} aria-label="Fewer servings">−</button><output>${n}</output><button data-act="inc" data-id="${r.id}" ${pv} aria-label="More servings">+</button></span>
          <span class="grow">servings${p ? ' this week' : ''}</span>${p ? `<button class="btn small ghost danger" data-act="remove" data-id="${r.id}">Remove</button>` : `<button class="btn small primary" data-act="add" data-id="${r.id}">Add to week</button>`}</div>
        ${r.comps.some(x => x.carb) ? `<div class="opt-row"><span>Carb portion</span>${segCarb(r.id, pv)}</div><div class="tiny muted" style="margin-top:4px">1× is ${esc(r.carbNote || 'a standard portion')}.</div>` : ''}
        ${r.coconut ? `<div class="opt-row"><span>Rice</span>${segRice(r.id, pv)}</div>` : ''}
        <div class="nutr" aria-label="Per serving, estimated"><div><b>${n0(ns.kcal)}</b><span>kcal</span></div><div><b>${n0(ns.p)} g</b><span>protein</span></div><div><b>${n0(ns.c)} g</b><span>carbs</span></div><div><b>${n0(ns.f)} g</b><span>fat</span></div></div>
        <div class="tiny muted" style="text-align:center;margin-top:6px">Per serving, estimated. ${n0(ns.fib)} g fiber.</div>
      </div>
      ${comps.map(g => `<div class="comp-head">${esc(g.name)}${g.carb ? '<span>scales with carb portion</span>' : ''}</div><ul class="ing list">${g.ls.map(l => {
        const f = l.synthetic ? { amt: C.fmtAmount(l.q, lib.items[l.k].unit), name: l.k, note: l.line.note } : C.fmtLine(l.line, l.scale, lib.items);
        return `<li><span class="amt">${esc(f.amt)}</span><span>${esc(f.name)}${f.note ? ` <span class="inote">${esc(f.note)}</span>` : ''}</span></li>`; }).join('')}</ul>`).join('')}
      <div class="comp-head">Steps</div><ol class="steps list">${r.steps.map((s, i) => `<li><span class="n">${i + 1}</span><div><span class="kind">${KIND[s.k]}${s.o ? ', ' + s.o + '°F' : ''}, ${s.m} min</span>${esc(s.t)}</div></li>`).join('')}</ol>
      ${sc !== 1 ? `<p class="tiny muted">Amounts are scaled to ${n} servings. Counts in the steps, like the number of meatballs, are for the base recipe of ${r.serv}.</p>` : ''}
      <div class="comp-head">Storage and reheating</div><div class="list pad kv"><b>Keeps</b><span>${esc(r.keep)}</span><b>Reheat</b><span>${esc(r.reheat)}</span></div>
      ${r.chg ? `<p class="small muted">${esc(r.chg)}</p>` : ''}<p class="tiny muted">Source: ${esc(r.src || '—')}</p>
      <div class="comp-head">Your rating</div><div class="list pad"><div class="stars" role="group" aria-label="Rating">${[1, 2, 3, 4, 5].map(i => `<button class="${i <= rate.s ? 'on' : ''}" data-act="rate" data-id="${r.id}" data-v="${i}" aria-label="${i} star${i > 1 ? 's' : ''}" aria-pressed="${i === rate.s}">${I.starFill}</button>`).join('')}</div>
        <textarea data-note="${r.id}" placeholder="Notes for next time, like more chipotle or reheats dry" aria-label="Notes" style="margin-top:8px">${esc(rate.note)}</textarea></div></div>`;
    fracify(d);
  }
  function resetSheet() {
    const lo = C.leftovers(S, lib);
    const shelfKinds = new Set(['shelf', 'frozen', 'fridge-condiment', 'shelf-produce', 'egg']);
    const shelf = lo.filter(l => shelfKinds.has(l.keep)), fresh = lo.filter(l => !shelfKinds.has(l.keep));
    return `<div class="sheet-head"><button class="btn ghost" data-act="close-sheet">Cancel</button><span class="sp"></span></div><div class="sheet-body">
      <h2 class="sheet-title" id="sheetTitle">Start a new week</h2>
      <p class="small">Clears meals, pantry checks, the shopping list and prep ticks. Keeps favorites, ratings, saved weeks, always-stocked items and settings.</p>
      ${entries().length ? '<button class="btn" data-act="save-combo">Save this week first</button>' : ''}
      ${lo.length ? `<div class="comp-head">Leftover ingredients</div><p class="tiny muted" style="margin-top:0">Estimated from what you bought minus what the recipes used. Ticked items appear as suggestions on next week’s Have tab; nothing counts until you confirm it there.</p>` : ''}
      ${fresh.length ? `<div class="list">${fresh.map(l => `<label class="li top item"><input type="checkbox" data-carry="${esc(l.k)}" ${l.suggest ? '' : 'disabled'} aria-label="Carry over ${esc(l.k)}">
        <div class="grow"><div class="t">${esc(l.k)}, about ${esc(l.text)}</div><div class="m"><span>${esc(l.guidance.label)}. ${esc(l.guidance.text)}</span></div></div></label>`).join('')}</div>` : ''}
      ${shelf.length ? `<div class="list" style="margin-top:12px"><label class="li top item"><input type="checkbox" data-carry-all="${esc(shelf.map(l => l.k).join('|'))}" checked aria-label="Carry over shelf-stable items">
        <div class="grow"><div class="t">${shelf.length} opened pantry and freezer items</div><div class="m"><span>${esc(shelf.map(l => `${l.k} (${l.text})`).join(', '))}</span></div></div></label></div>` : ''}
      <button class="btn primary block" style="margin-top:24px" data-act="new-week-confirm">Start new week</button></div>`;
  }

  // ---------------- actions
  function setPlan(id, n) {
    const r = lib.byId[id];
    if (n <= 0) { delete S.plan[id]; return; }
    const prev = S.plan[id] || ui.preview[id] || {};
    S.plan[id] = { n: Math.min(60, n), c: prev.c || S.settings.carbDefault, rice: prev.rice === 'coconut' && r.coconut ? 'coconut' : 'plain' };
  }
  function loadPlan(plan, label) {
    if (entries().length && !confirm(`Replace this week’s meals with “${label}”? Pantry checks and the shopping list stay.`)) return;
    S.plan = JSON.parse(JSON.stringify(plan));
    for (const [id, p] of Object.entries(S.plan)) { if (!lib.byId[id]) delete S.plan[id]; else S.plan[id] = { n: p.n || p, c: p.c || S.settings.carbDefault, rice: p.rice || 'plain' }; }
    toast(`Loaded “${label}”`);
    commit();
  }
  async function copyText(text, ok) {
    try { await navigator.clipboard.writeText(text); toast(ok); return; } catch (e) { /* fall back */ }
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); let done = false; try { done = document.execCommand('copy'); } catch (e) { done = false; } ta.remove();
    if (done) toast(ok); else window.prompt('Copy this:', text);
  }
  async function exportBackup() {
    const data = { app: 'mealprep', v: 2, exported: new Date().toISOString(), state: S };
    const name = `meal-prep-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
    const done = () => { S.meta.lastBackup = Date.now(); save(); render(); toast('Backup saved'); };
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Meal prep backup' }); done(); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); done();
  }
  async function restoreBackup(file) {
    try {
      const d = JSON.parse(await file.text());
      let next;
      if (d && d.app === 'mealprep' && d.state) next = C.normalize(d.state, lib);
      else if (d && d.version === 1 && d.state) next = C.migrateV1(d.state, lib);
      else throw new Error('This file isn’t a meal prep backup.');
      if (!confirm('Replace everything on this device with the backup?')) return;
      S = next; S.meta.lastBackup = Date.now(); saveNow(); toast('Backup restored'); render();
    } catch (e) { alert('Couldn’t restore: ' + e.message); }
  }
  function startNewWeek() {
    const keys = [...$('sheet').querySelectorAll('input[data-carry]:checked')].map(i => i.dataset.carry);
    const all = $('sheet').querySelector('input[data-carry-all]:checked');
    if (all) keys.push(...all.dataset.carryAll.split('|'));
    S = C.newWeek(S, keys, lib); closeSheet(); tab = 'plan'; ui.q = ''; ui.store = ''; ui.fmt = ''; ui.protein = '';
    saveNow(); render(false); window.scrollTo(0, 0); toast(keys.length ? `New week started · ${keys.length} leftovers to confirm on Have` : 'New week started');
  }
  function handleClick(e) {
    const el = e.target.closest('[data-act],[data-tab]');
    if (!el || el.disabled) return;
    if (el.dataset.tab) { go(el.dataset.tab); return; }
    if (el.tagName === 'INPUT') return;          // checkboxes are handled on change
    const a = el.dataset.act, id = el.dataset.id, k = el.dataset.k, i = Number(el.dataset.i);
    const preview = !!el.dataset.preview;
    switch (a) {
      case 'open': openRecipe(id); return;
      case 'close-sheet': closeSheet(); return;
      case 'add': { const pv = ui.preview[id]; setPlan(id, pv ? pv.n : lib.byId[id].serv); toast(`Added ${lib.byId[id].name}`); break; }
      case 'remove': delete S.plan[id]; break;
      case 'inc': case 'dec': {
        const d = a === 'inc' ? 1 : -1;
        if (preview) { const pv = ui.preview[id] = ui.preview[id] || { n: lib.byId[id].serv, c: S.settings.carbDefault, rice: 'plain' }; pv.n = Math.max(1, Math.min(60, pv.n + d)); renderSheet(); return; }
        setPlan(id, (S.plan[id] ? S.plan[id].n : 0) + d); break;
      }
      case 'carb': case 'rice': {
        const v = a === 'carb' ? Number(el.dataset.v) : el.dataset.v;
        const key = a === 'carb' ? 'c' : 'rice';
        if (preview) { const pv = ui.preview[id] = ui.preview[id] || { n: lib.byId[id].serv, c: S.settings.carbDefault, rice: 'plain' }; pv[key] = v; renderSheet(); return; }
        if (S.plan[id]) S.plan[id][key] = v; break;
      }
      case 'fav': if (S.fav[id]) delete S.fav[id]; else S.fav[id] = 1; break;
      case 'rate': { const cur = S.rate[id] || { s: 0, note: '' }; cur.s = cur.s === Number(el.dataset.v) ? 0 : Number(el.dataset.v); if (!cur.s && !cur.note) delete S.rate[id]; else S.rate[id] = cur; break; }
      case 'filter-store': ui.store = el.dataset.v; render(); return;
      case 'filter-clear': ui.store = ''; ui.fmt = ''; ui.protein = ''; ui.q = ''; render(); return;
      case 'load-preset': loadPlan(lib.presets[i].plan, lib.presets[i].name); return;
      case 'load-combo': loadPlan(S.combos[i].plan, S.combos[i].name); return;
      case 'del-combo': if (confirm(`Delete “${S.combos[i].name}”?`)) S.combos.splice(i, 1); break;
      case 'save-combo': {
        const name = (prompt('Name this week:', 'Week of ' + dateStr(Date.now())) || '').trim();
        if (!name) return;
        const ex = S.combos.findIndex(c => c.name === name);
        const c = { name, plan: JSON.parse(JSON.stringify(S.plan)), created: Date.now() };
        if (ex >= 0) S.combos[ex] = c; else S.combos.unshift(c);
        toast('Saved'); break;
      }
      case 'clear-plan': if (!confirm('Remove all meals from this week?')) return; S.plan = {}; break;
      case 'enough': C.setEnough(S, lib, k, !(S.pantry[k] && S.pantry[k].e)); break;
      case 'staple': if (S.staples[k]) delete S.staples[k]; else { S.staples[k] = 1; delete S.out[k]; } break;
      case 'staple-remove': delete S.staples[k]; delete S.out[k]; break;
      case 'suggest-staples': {
        const ks = C.needs(S, lib).filter(s => lib.items[s.k].staple && !s.staple).map(s => s.k);
        if (!confirm(`Mark ${ks.length} pantry basics as always stocked?\n\n${ks.join(', ')}\n\nThey’ll stay off your list until you remove them.`)) return;
        ks.forEach(x => { S.staples[x] = 1; }); break;
      }
      case 'out': if (S.out[k]) delete S.out[k]; else S.out[k] = 1; toast(S.out[k] ? `${k} added to the list` : `${k} removed from the list`); break;
      case 'carry-yes': C.acceptCarry(S, k); break;
      case 'carry-no': delete S.carry[k]; break;
      case 'copy-list': copyText(listText(), 'List copied — paste into Notes or Reminders'); return;
      case 'print': window.print(); return;
      case 'toggle-exact': ui.exact = !ui.exact; render(); return;
      case 'toggle-hide': ui.hideDone = !ui.hideDone; render(); return;
      case 'extra-add': { const inp = $('extraInput'); const t = inp && inp.value.trim(); if (!t) return; S.extras.push({ t: t.slice(0, 120), d: false }); break; }
      case 'extra-del': S.extras.splice(i, 1); break;
      case 'reset-tasks': S.done = {}; break;
      case 'new-week': ui.sheet = { type: 'reset' }; renderSheet(); $('sheet').showModal(); return;
      case 'new-week-confirm': startNewWeek(); return;
      case 'export': exportBackup(); return;
      case 'have-more': ui.haveOpen[k] = !ui.haveOpen[k]; render(); if (ui.haveOpen[k]) { const inp = document.querySelector(`input[data-have="${CSS.escape(k)}"]`); if (inp) inp.focus(); } return;
      case 'restore': $('restoreFile').click(); return;
      case 'restore-auto': {
        const k = el.dataset.k; if (k !== PRE_UPDATE && k !== PREV) return;
        let raw = null; try { raw = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { raw = null; }
        if (!raw) { toast('That copy can’t be read'); return; }
        if (!confirm('Replace everything on this device with this copy? Changes made since then will be lost.')) return;
        S = C.normalize(raw, lib); saveNow(); render(); toast('Copy restored'); return;
      }
      case 'paste-link': {
        const t = prompt('Paste the plan link');
        if (!t) return;
        const m = t.trim().match(/#plan=([A-Za-z0-9_-]+)/);
        if (!m) { toast('That isn’t a plan link'); return; }
        loadPlanCode(m[1]); go('plan'); return;
      }
      case 'copy-link': copyText(location.origin + location.pathname + '#plan=' + C.encodePlan(S.plan), 'Plan link copied'); return;
      case 'dismiss-hint': localStorage.setItem(HINT, '1'); render(); return;
      case 'update': applyUpdate(); return;
      case 'wipe': if (!confirm('Erase all meal prep data on this device? This can’t be undone unless you have a backup.')) return;
        for (const k of [KEY, PREV, PREV + '-day', PREV + '-t', PRE_UPDATE, PRE_UPDATE + '-t']) localStorage.removeItem(k); S = C.defaultState(); saveNow(); render(false); toast('Erased'); return;
      default: return;
    }
    commit();
  }
  function handleChange(e) {
    const el = e.target, a = el.dataset.act;
    if (a === 'buy') { C.markBought(S, lib, el.dataset.k, el.checked); return commit(); }
    if (a === 'task') { if (el.checked) S.done[el.dataset.key] = 1; else delete S.done[el.dataset.key]; save(); el.closest('.task').classList.toggle('done', el.checked); return; }
    if (a === 'extra') { const x = S.extras[Number(el.dataset.i)]; if (x) x.d = el.checked; return commit(); }
    if (a === 'creatine') { S.creatine = el.checked; return commit(); }
    if ((a === 'carb-sel' || a === 'rice-sel') && S.plan[el.dataset.id]) { const p = S.plan[el.dataset.id]; if (a === 'carb-sel') p.c = Number(el.value); else p.rice = el.value === 'coconut' ? 'coconut' : 'plain'; return commit(); }
    if ('have' in el.dataset) { C.setHave(S, el.dataset.have, el.value); return commit(); }
    if ('note' in el.dataset) { const id = el.dataset.note, cur = S.rate[id] || { s: 0, note: '' }; cur.note = el.value.slice(0, 500); if (!cur.s && !cur.note) delete S.rate[id]; else S.rate[id] = cur; save(); return; }
    if ('set' in el.dataset) {
      const key = el.dataset.set, v = Number(el.value);
      const tmp = JSON.parse(JSON.stringify(S.settings));
      if ('i' in el.dataset) tmp[key][Number(el.dataset.i)] = v; else tmp[key] = v;
      if (key === 'kcal' || key === 'carbP' || key === 'carbR' || key === 'prot') { tmp[key] = [Math.min(...tmp[key]), Math.max(...tmp[key])]; }
      S.settings = C.normalize({ ...S, settings: tmp }, lib).settings;
      return commit();
    }
    if (el.id === 'fFmt') { ui.fmt = el.value; return render(); }
    if (el.id === 'fProt') { ui.protein = el.value; return render(); }
    if (el.id === 'tipoff') { localStorage.setItem(TIP, el.value || '18:00'); return render(); }
    if (el.id === 'restoreFile') { if (el.files[0]) restoreBackup(el.files[0]); el.value = ''; }
  }
  function handleInput(e) {
    if (e.target.id === 'search') { ui.q = e.target.value; $('list').innerHTML = recipeList(); fracify($('list')); const c = $('count'); if (c) c.textContent = lib.recipes.filter(matches).length; }
  }
  function handleKey(e) { if (e.key === 'Enter' && e.target.id === 'extraInput') { e.preventDefault(); handleClick({ target: document.querySelector('[data-act="extra-add"]') }); } }

  // ---------------- startup
  function checkHash() {
    const m = location.hash.match(/^#plan=([A-Za-z0-9_-]+)$/);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    loadPlanCode(m[1]);
  }
  // A plan link opened from Messages or Mail lands in Safari, whose storage is separate from the Home Screen app,
  // so the app can also take a pasted link (More → Paste plan link).
  function loadPlanCode(code) {
    const plan = C.decodePlan(code, lib);
    if (!plan || !Object.keys(plan).length) { notices.push('That plan link didn’t work.'); return; }
    const names = Object.keys(plan).map(id => lib.byId[id].name).join(', ');
    if (confirm(`Load the shared week?\n\n${names}\n\nThis replaces your current meal selection.`)) { S.plan = plan; saveNow(); notices.push('Shared week loaded.'); }
  }
  function busy() {
    const a = document.activeElement;
    return $('sheet').open || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox');
  }
  function applyUpdate() {
    if (!swReg || !swReg.waiting) return;
    // keep a copy of the data exactly as it was before the update, in addition to the daily safety copy
    try { saveNow(); localStorage.setItem(PRE_UPDATE, localStorage.getItem(KEY) || ''); localStorage.setItem(PRE_UPDATE + '-t', String(Date.now())); sessionStorage.setItem('mealprep-updated', VERSION); } catch (e) {}
    swReg.waiting.postMessage('skipWaiting');
  }
  function registerSW() {
    if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) return;
    navigator.serviceWorker.register('sw.js').then(reg => {
      swReg = reg;
      // New versions install themselves: data is saved first (plus a pre-update copy), then the page reloads.
      // If you're in the middle of typing or reading a recipe, it waits and shows an Update button instead.
      const changed = () => { if (!busy()) return applyUpdate(); updateChrome(); if (tab === 'more' || tab === 'plan') render(); };
      if (reg.waiting) changed();
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) changed(); }); });
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
      // Home Screen apps are often resumed rather than reopened, so also check for updates when brought back.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
        else if (reg.waiting) applyUpdate();   // leaving the app is a safe moment to switch
      });
    }).catch(() => {});
    // Reload only when an update replaces a running version — not on the very first install.
    // The first install also fires controllerchange; only later changes (an update) reload.
    let hadController = !!navigator.serviceWorker.controller, reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) { hadController = true; return; }
      if (reloading) return; reloading = true; saveNow(); location.reload();
    });
  }
  async function start() {
    try {
      const res = await fetch('library.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      lib = C.compile(await res.json());
      if (lib.errors.length) console.warn('Recipe data problems:', lib.errors);
    } catch (e) {
      $('view').innerHTML = `<div class="list pad"><h3>Couldn’t load recipes</h3><p class="small">${esc(e.message)}. If you’re offline, open the app once while online so it can save itself for offline use.</p></div>`;
      $('subtitle').textContent = 'Offline'; return;
    }
    S = load();
    checkHash();
    document.addEventListener('click', handleClick);
    window.addEventListener('scroll', () => document.body.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
    document.addEventListener('change', handleChange);
    document.addEventListener('input', handleInput);
    document.addEventListener('keydown', handleKey);
    $('sheet').addEventListener('close', () => { ui.sheet = null; });
    document.addEventListener('toggle', e => { const d = e.target; if (d.tagName === 'DETAILS' && d.dataset.key) ui.open[tab + d.dataset.key] = d.open; }, true);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
    window.addEventListener('pagehide', saveNow);
    window.addEventListener('storage', ev => { if (ev.key === KEY && ev.newValue) { S = C.normalize(JSON.parse(ev.newValue), lib); render(); } });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(v => { ui.persisted = v; if (tab === 'more') render(); }).catch(() => { ui.persisted = false; });
    saveNow();
    render(false);
    registerSW();
    try { if (sessionStorage.getItem('mealprep-updated')) { sessionStorage.removeItem('mealprep-updated'); setTimeout(() => toast('Updated to the latest version'), 400); } } catch (e) {}
    window.__mealprep = { get state() { return S; }, lib, core: C };   // for testing/debugging
  }
  start();
})();
