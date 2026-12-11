/* Meal prep planner — UI. Data and calculations live in core.js. */
(() => {
  'use strict';
  const C = window.Core;
  const KEY = 'mealprep-v2', PREV = 'mealprep-v2-prev', PRE_UPDATE = 'mealprep-v2-preupdate', HINT = 'mealprep-install-hint', TIP = 'mealprep-tipoff';
  const VERSION = '2.0.2';
  const FMT_ORDER = ['Rice bowl', 'Curry', 'Pasta', 'Soup & chili', 'Burrito', 'Sandwich & wrap', 'Potato plate', 'Salad & noodles', 'Breakfast', 'Smoothie', 'Snack', 'Side'];
  const KIND = { night: 'Night before', long: 'Long cook', oven: 'Oven', rice: 'Rice', pasta: 'Pasta', stove: 'Stovetop', simmer: 'Simmer', cold: 'No-cook prep', pack: 'Portion & store', fresh: 'Cook' };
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
    $('subtitle').textContent = all ? `${meals} meals${all - meals ? ` + ${all - meals} breakfasts/snacks` : ''} · ${left} to buy` : 'Choose this week’s meals';
    $('newWeekBtn').hidden = !(all || Object.keys(S.bought).length || Object.keys(S.pantry).length);
  }
  function render(keepScroll = true) {
    const y = window.scrollY;
    $('view').innerHTML = { plan: planView, have: haveView, buy: buyView, cook: cookView, more: moreView }[tab]();
    $('view').querySelectorAll('details[data-key]').forEach(d => { const k = tab + d.dataset.key; if (k in ui.open) d.open = ui.open[k]; });
    updateChrome();
    if (keepScroll) window.scrollTo(0, y);
  }
  function go(t) { tab = t; render(false); window.scrollTo(0, 0); }

  // ---------------- PLAN
  function planSummary() {
    const es = entries();
    if (!es.length) return `<div class="card"><h3>Pick this week’s meals</h3><p class="muted small" style="margin:6px 0 0">Add recipes and set servings. Everything else — the shopping list, the prep schedule and the fridge/freezer plan — builds itself. Try a saved week below to start.</p></div>`;
    const pn = C.planNutrition(S, lib), t = pn.targets, d = pn.perDay, sp = C.storagePlan(S, lib);
    const bar = (label, val, lo, hi, unit) => {
      const pct = Math.max(2, Math.min(100, val / lo * 100));
      return `<div class="bar"><div class="row"><span class="grow">${label}</span><span class="muted">${n0(val)}${unit} of ~${n0(lo)}–${n0(hi)}${unit}</span></div><div class="track"><div class="fill" style="width:${pct}%"></div></div></div>`;
    };
    return `<div class="card">
      <div class="stats"><div class="stat"><strong>${mainCount()}</strong><span>main meals</span></div>
      <div class="stat"><strong>${sp.days ? (Math.round(sp.days * 2) / 2) : 0}</strong><span>days at ${S.settings.mealsPerDay}/day</span></div>
      <div class="stat"><strong>${es.length}</strong><span>recipes</span></div></div>
      <div class="bars">${bar('Energy per day from prep', d.kcal, t.kcal[0], t.kcal[1], '')}${bar('Carbs', d.c, t.carbP[0], t.carbP[1], ' g')}${bar('Protein', d.p, t.prot[0], t.prot[1], ' g')}</div>
      <p class="tiny muted" style="margin:8px 0 0">Estimates for a practice day, spread over ${S.settings.days} days. Prepped food usually covers part of the day — fill the rest with breakfast, snacks and extra carbs. Adjust targets in More.</p>
      ${sp.warn ? `<div class="notice">${esc(sp.warn)}</div>` : ''}</div>`;
  }
  function combosRow() {
    const chips = [...lib.presets.map((p, i) => `<button class="chip" data-act="load-preset" data-i="${i}">${esc(p.name)}</button>`),
      ...S.combos.map((c, i) => `<button class="chip" data-act="load-combo" data-i="${i}">★ ${esc(c.name)}</button>`)];
    return `<div class="row" style="margin-top:6px"><h3 class="grow">Saved weeks</h3>${entries().length ? '<button class="btn ghost small" data-act="save-combo">Save this week</button><button class="btn ghost small" data-act="clear-plan">Clear</button>' : ''}</div>
      <div class="chips">${chips.join('')}</div>`;
  }
  function filterBar() {
    const st = [['', 'All'], ['F', 'Freezer-friendly'], ['E', 'Early-week'], ['C', 'Cook fresh'], ['fav', '★ Favorites'], ['sel', 'This week']];
    const fmts = FMT_ORDER.filter(f => lib.recipes.some(r => r.fmt === f));
    const prots = [...new Set(lib.recipes.map(r => r.protein))].sort();
    return `<div class="noprint"><input type="search" id="search" placeholder="Search recipes or ingredients" aria-label="Search recipes" value="${esc(ui.q)}">
      <div class="chips" style="margin-top:8px">${st.map(([v, l]) => `<button class="chip" data-act="filter-store" data-v="${v}" aria-pressed="${ui.store === v}">${l}</button>`).join('')}</div>
      <div class="filters"><select id="fFmt" aria-label="Meal type"><option value="">All meal types</option>${fmts.map(f => `<option ${ui.fmt === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
      <select id="fProt" aria-label="Protein"><option value="">All proteins</option>${prots.map(p => `<option ${ui.protein === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div></div>`;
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
    const hasCarb = r.comps.some(c => c.carb);
    return `<div class="recipe ${p ? 'sel' : ''}">
      <div class="row" style="align-items:flex-start"><div class="grow">
        <button class="rname" data-act="open" data-id="${r.id}">${esc(r.name)}</button>
        <div class="meta">${storeTag(r.store)}${esc(r.cuisine)} · ${r.time.t} min · ${HEAT[r.heat]}${rate && rate.s ? ` · ${'★'.repeat(rate.s)}` : ''}</div>
        <div class="meta">≈ ${n0(ns.kcal)} kcal · ${n0(ns.p)} g protein · ${n0(ns.c)} g carbs per serving</div>
      </div><button class="star" data-act="fav" data-id="${r.id}" aria-pressed="${!!S.fav[r.id]}" aria-label="Favorite ${esc(r.name)}">${S.fav[r.id] ? '★' : '☆'}</button></div>
      <div class="row" style="margin-top:8px">${p
        ? `<span class="stepper"><button data-act="dec" data-id="${r.id}" aria-label="Fewer servings">−</button><output aria-live="polite">${p.n}</output><button data-act="inc" data-id="${r.id}" aria-label="More servings">+</button></span><span class="small muted">servings</span>`
        : `<button class="btn small" data-act="add" data-id="${r.id}">Add · ${r.serv} servings</button>`}</div>
      ${p && hasCarb ? `<div class="opts"><span class="row" style="gap:6px"><span class="small muted">Carbs</span>${segCarb(r.id)}</span>${r.coconut ? `<span class="row" style="gap:6px"><span class="small muted">Rice</span>${segRice(r.id)}</span>` : ''}</div>` : ''}
      ${p && r.creatine ? `<div class="opts"><label class="row small" style="gap:8px"><input type="checkbox" data-act="creatine" ${S.creatine ? 'checked' : ''} style="width:22px;height:22px;accent-color:var(--acc)"> Add 3 g creatine per smoothie (optional)</label></div>` : ''}
    </div>`;
  }
  function recipeList() {
    const list = sortedRecipes().filter(matches);
    if (!list.length) return '<div class="card empty">No recipes match. Clear the search or filters.</div>';
    const grouped = !ui.q && !ui.fmt;
    let html = '', cur = null, open = false;
    for (const r of list) {
      if (grouped && r.fmt !== cur) { if (open) html += '</div>'; cur = r.fmt; html += `<div class="cat">${esc(cur)}</div><div class="card flush">`; open = true; }
      else if (!grouped && !open) { html += '<div class="card flush">'; open = true; }
      html += recipeCard(r);
    }
    return html + (open ? '</div>' : '');
  }
  function recsCard() {
    const recs = C.recommend(S, lib, 4);
    if (!recs.length) return '';
    return `<div class="card"><h3>Goes well with this week</h3><p class="tiny muted" style="margin:2px 0 4px">Ranked by shared ingredients, extra package amounts it would use, your ratings and favorites.</p>
      ${recs.map(x => `<div class="rec"><div class="grow"><button class="rname" data-act="open" data-id="${x.r.id}">${esc(x.r.name)}</button>
        <div class="meta">${storeTag(x.r.store)}Shares ${x.shared.length} ingredient${x.shared.length === 1 ? '' : 's'}${x.uses.length ? ` · uses extra ${esc(x.uses.slice(0, 3).map(k => k.toLowerCase()).join(', '))}` : ''} · ${x.fresh.length} new</div></div>
        <button class="btn small" data-act="add" data-id="${x.r.id}">Add</button></div>`).join('')}</div>`;
  }
  function installHint() {
    if (isStandalone() || localStorage.getItem(HINT)) return '';
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return `<div class="info noprint"><div class="row" style="align-items:flex-start"><div class="grow"><strong>Install the app</strong><br>
      ${ios ? 'In Safari, tap Share, then <b>Add to Home Screen</b>. Use the Home Screen icon from then on: it works offline and keeps your data safe from Safari’s cleanup.'
        : 'iPhone: open this page in Safari → Share → <b>Add to Home Screen</b>. Mac: Safari → File → <b>Add to Dock</b>, or the install button in Chrome’s address bar. Each installed copy keeps its own data.'}</div>
      <button class="btn ghost small" data-act="dismiss-hint" aria-label="Dismiss">✕</button></div></div>`;
  }
  function planView() {
    const n = notices.splice(0).map(m => `<div class="notice">${esc(m)}</div>`).join('');
    return `${n}${updateBanner()}${installHint()}${planSummary()}${combosRow()}${recsCard()}${filterBar()}<div id="list">${recipeList()}</div>`;
  }

  // ---------------- HAVE
  function haveView() {
    const rows = C.needs(S, lib).filter(s => s.total > C.EPS);
    const carry = Object.entries(S.carry).filter(([k]) => lib.items[k]);
    const staples = rows.filter(s => s.staple && !s.out), active = rows.filter(s => !s.staple || s.out);
    const recheck = active.filter(s => s.recheck);
    const suggestable = active.filter(s => lib.items[s.k].staple && !s.staple).length;
    let html = `<h2>What you have</h2><p class="muted small" style="margin:0 0 6px">Tap <b>Have it</b> for anything already in your kitchen. <b>Some…</b> lets you enter a partial amount (only the difference is bought) or mark an item as always stocked.</p>`;
    if (!rows.length) html += '<div class="card empty">Choose meals first. Only ingredients your plan needs show up here.</div>';
    if (carry.length) html += `<div class="card"><h3>Possibly left from last week</h3><p class="tiny muted" style="margin:2px 0 6px">Only use these if they’re still good — check them first.</p>
      ${carry.map(([k, c]) => { const it = lib.items[k], g = C.KEEP[it.keep] || C.KEEP.shelf; return `<div class="rec"><div class="grow"><b>${esc(k)}</b> · about ${esc(C.fmtBase(c.q, it))}
        <div class="tiny muted">${esc(g.text)} Saved ${dateStr(c.d)}.</div></div><button class="btn small primary" data-act="carry-yes" data-k="${esc(k)}">I have it</button>
        <button class="btn small ghost" data-act="carry-no" data-k="${esc(k)}" aria-label="Not available">✕</button></div>`; }).join('')}</div>`;
    if (recheck.length) html += `<div class="notice">Your plan grew since you marked these as enough — check again: ${esc(recheck.map(s => s.k).join(', '))}.</div>`;
    if (suggestable) html += `<div class="row noprint" style="margin:6px 0"><span class="grow small muted">${suggestable} spices, oils and other pantry basics below are usually kept in stock.</span><button class="btn small" data-act="suggest-staples">Mark as always stocked</button></div>`;
    for (const [cat, list] of C.groupByCat(active, lib)) {
      html += `<div class="cat">${esc(cat)}</div><div class="card flush">` + list.map(s => {
        const it = s.item;
        const open = ui.haveOpen[s.k] || s.have > 0;
        return `<div class="item hv"><div class="row"><div class="grow"><b>${esc(s.k)}</b>${it.d ? ` <span class="tiny muted">${esc(it.d)}</span>` : ''}
          <div class="small muted">need ${esc(C.fmtBase(s.total, it))}${s.have > 0 && !s.enough ? ` · have ${esc(C.fmtBase(s.have, it))}` : ''}</div>
          ${s.recheck ? `<div class="tiny" style="color:var(--warn)">Need went up — still enough?</div>` : ''}</div>
          <button class="btn small ghost" data-act="have-more" data-k="${esc(s.k)}" aria-expanded="${open}" aria-label="Partial amount or staple: ${esc(s.k)}">Some…</button>
          <button class="toggle" data-act="enough" data-k="${esc(s.k)}" aria-pressed="${s.enough}">Have it</button></div>
          ${open ? `<div class="have"><label class="row small muted" style="gap:6px">I have <input type="number" inputmode="decimal" min="0" step="any" data-have="${esc(s.k)}" value="${s.have || ''}" placeholder="0" aria-label="Amount of ${esc(s.k)} you have, in ${esc(it.unit)}" ${s.enough ? 'disabled' : ''}> ${esc(it.unit)}</label>
          <button class="toggle quiet" data-act="staple" data-k="${esc(s.k)}" aria-pressed="${s.staple}" title="Keep it off every week’s list">Always stocked</button></div>` : ''}</div>`;
      }).join('') + '</div>';
    }
    if (staples.length) html += `<details data-key="d1" class="card"><summary>Always stocked (${staples.length}) — not on your list</summary>
      <p class="tiny muted">Running low on one? Tap it to add it to the shopping list.</p><div class="btns">${staples.map(s => `<button class="chip" data-act="out" data-k="${esc(s.k)}">${esc(s.k)}</button>`).join('')}</div></details>`;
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
    if (!rows.length && !S.extras.length) return `<h2>Shopping list</h2><div class="card empty">${entries().length ? 'Nothing left to buy — you have everything.' : 'Choose meals first.'}</div>${extrasCard()}`;
    let html = `<h2>Shopping list</h2><div class="row noprint" style="flex-wrap:wrap;gap:8px;margin-bottom:6px"><span class="grow small muted">${left.length} to buy · ${done.length} in cart</span>
      <button class="btn small" data-act="copy-list">Copy</button><button class="btn small" data-act="print">Print</button></div>
      <div class="chips noprint"><button class="chip" data-act="toggle-exact" aria-pressed="${ui.exact}">Show recipe amounts</button><button class="chip" data-act="toggle-hide" aria-pressed="${ui.hideDone}">Hide items in cart</button></div>
      <p class="tiny muted noprint" style="margin:0 0 4px">Quantities are rounded up to real packages. Turn on recipe amounts to see the exact need.</p>`;
    if (recheck.length) html += `<div class="notice">Re-check at home: ${esc(recheck.map(s => s.k).join(', '))} (marked “have enough” before your plan grew).</div>`;
    const basics = left.filter(r => lib.items[r.k].staple && !r.staple).length;
    if (basics >= 3) html += `<div class="info row noprint"><span class="grow">${basics} items are pantry basics (spices, oils, rice, soy sauce) you probably already have.</span><button class="btn small" data-act="suggest-staples">Mark as stocked</button></div>`;
    const visible = ui.hideDone ? left : rows;
    for (const [cat, list] of C.groupByCat(visible, lib)) {
      list.sort((a, b) => (a.done - b.done) || a.k.localeCompare(b.k));
      html += `<div class="cat">${esc(cat)}</div><div class="card flush">` + list.map(r => {
        const it = r.item, spare = (r.done ? r.buy.total : r.bought + r.buy.total) - r.remaining;
        const exact = ui.exact ? `<div class="tiny muted">Recipes need ${esc(C.fmtBase(r.total, it))}${r.have ? `, you have ${esc(C.fmtBase(r.have, it))}` : ''}${spare > C.EPS && it.buy && !/^0( |$)/.test(C.fmtBase(spare, it)) ? ` · about ${esc(C.fmtBase(spare, it))} extra` : ''}</div>` : '';
        const partial = r.partial ? `<div class="tiny" style="color:var(--warn)">Plan grew: buy ${esc(r.buy.text)} more</div>` : '';
        return `<label class="item ${r.done ? 'done' : ''}"><input type="checkbox" data-act="buy" data-k="${esc(r.k)}" ${r.done ? 'checked' : ''} aria-label="${esc(r.k)}">
          <div class="grow">${esc(r.k)}${it.d ? ` <span class="tiny muted">${esc(it.d)}</span>` : ''}${r.out && r.total < C.EPS ? ' <span class="tag plain">restock</span>' : ''}${exact}${partial}</div>
          <div class="qty">${esc(r.buy.text)}${r.buy.detail ? `<div class="tiny muted" style="font-weight:400">${esc(r.buy.detail)}</div>` : ''}</div></label>`;
      }).join('') + '</div>';
    }
    html += extrasCard();
    const spare = spareList(rows);
    if (spare.length) html += `<div class="info noprint"><b>You’ll have extra:</b> ${esc(spare.join(', '))}. The Plan tab suggests recipes that use them up.</div>`;
    if (outStaples.length) html += `<details data-key="d2" class="card noprint"><summary>Always-stocked items (${outStaples.length})</summary><p class="tiny muted">Not on the list. Tap one you’re out of to add it.</p>
      <div class="btns">${outStaples.map(k => `<button class="chip" data-act="out" data-k="${esc(k)}">${esc(k)}</button>`).join('')}</div></details>`;
    return html;
  }
  function extrasCard() {
    return `<div class="cat">Other items</div><div class="card flush">${S.extras.map((x, i) => `<label class="item ${x.d ? 'done' : ''}"><input type="checkbox" data-act="extra" data-i="${i}" ${x.d ? 'checked' : ''} aria-label="${esc(x.t)}">
      <div class="grow">${esc(x.t)}</div><button class="btn ghost small noprint" data-act="extra-del" data-i="${i}" aria-label="Remove ${esc(x.t)}">✕</button></label>`).join('')}
      <div class="item noprint"><input type="text" id="extraInput" placeholder="Add an item (e.g. kimchi, paper towels)" aria-label="Add an item" enterkeyhint="done" style="min-height:40px">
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
    return `<label class="task ${done ? 'done' : ''}"><input type="checkbox" data-act="task" data-key="${esc(key)}" ${done ? 'checked' : ''} aria-label="${esc(title)}">
      <div class="grow"><div class="small"><b>${esc(title)}</b>${minutes ? ` <span class="muted">· ${minutes} min</span>` : ''}</div><div>${text}</div></div></label>`;
  }
  const stepRow = t => taskRow(taskKey(t.r, t), t.r.name, esc(t.t), t.m);
  function riceRows(sc) {
    const out = [];
    const per = { plain: [], coconut: [] };
    for (const e of entries()) if (e.r.store !== 'C') for (const l of C.recipeLines(e.r, e.n, e.c, e.rice)) if (l.k === C.RICE && !sc.riceBatches.special.some(x => x.r.id === e.r.id)) per[e.rice === 'coconut' ? 'coconut' : 'plain'].push(`${esc(e.r.name)} ${esc(C.fmtAmount(l.q, 'cup'))}`);
    if (sc.riceBatches.plain > C.EPS) out.push(taskRow('rice:plain', 'Rice cooker or pot', `Rinse and cook <b>${esc(C.fmtAmount(sc.riceBatches.plain, 'cup'))} dry jasmine rice</b> (plain). Split it: ${per.plain.join(' · ')}. Cook in batches if it’s more than your cooker holds.`, 30));
    if (sc.riceBatches.coconut > C.EPS) {
      const coco = sc.riceBatches.coconut * 6.75;
      out.push(taskRow('rice:coconut', 'Coconut rice', `Rinse well, then cook <b>${esc(C.fmtAmount(sc.riceBatches.coconut, 'cup'))} dry rice</b> with <b>${esc(C.fmtAmount(coco, 'oz'))} light coconut milk</b> (about ${Math.round(coco / 13.5 * 10) / 10} cans) plus water to your cooker’s normal liquid level, and a pinch of salt; finish with lime. For: ${per.coconut.join(' · ')}.`, 35));
    }
    for (const t of sc.riceNotes) if (!/^Rinse the rice and cook it in a rice cooker or covered pot\.$/.test(t.t)) out.push(stepRow(t));
    return out.join('');
  }
  function cookView() {
    const sc = C.schedule(S, lib), sp = C.storagePlan(S, lib), es = entries();
    if (!es.length) return '<h2>Cook</h2><div class="card empty">Choose meals first. A prep-day schedule appears here automatically.</div>';
    let html = '<h2>Prep day</h2>';
    if (!sc.empty) {
      const h = m => m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}` : `${m} min`;
      html += `<div class="card"><div class="row"><div class="grow"><b>≈ ${h(Math.round(sc.elapsed / 5) * 5)}</b> start to finish<div class="tiny muted">about ${h(Math.round(sc.handsOn / 5) * 5)} hands-on · rough estimate</div></div>
        <button class="btn small ghost" data-act="reset-tasks">Reset ticks</button></div>`;
      const phase = (title, hint, body) => body ? `<div class="phase"><h3>${title}<span class="tiny muted">${hint}</span></h3>${body}</div>` : '';
      html += phase('1 · Night before', 'marinate & soak', sc.night.map(stepRow).join(''));
      let start = sc.long.map(stepRow).join('');
      sc.ovens.forEach((g, i) => { start += `<div class="small" style="margin-top:8px"><b>${i ? 'Then' : 'Preheat'} oven to ${g.temp}°F</b> <span class="muted">· ~${g.minutes} min${g.tasks.length > 2 ? ' · use two racks, rotate halfway' : ''}</span></div>` + g.tasks.map(stepRow).join(''); });
      start += riceRows(sc);
      const pasta = Object.entries(sc.pastaTotal);
      if (pasta.length) start += taskRow('pasta', 'Pasta pot', `Boil one big pot of well-salted water and cook pasta in turn: ${pasta.map(([n, q]) => `${esc(n)} ${esc(C.fmtAmount(q, 'oz'))}`).join(' · ')}.`, 15) + sc.pastaNotes.map(stepRow).join('');
      html += phase('2 · Start first', 'long, oven, rice', start);
      html += phase('3 · While that cooks', 'stovetop', [...sc.simmer, ...sc.stove].map(stepRow).join(''));
      html += phase('4 · In the gaps', 'no-cook prep', sc.cold.map(stepRow).join(''));
      html += phase('5 · Portion and store', 'within 2 hours', sc.pack.map(stepRow).join('') + taskRow('label', 'Everything', 'Cool in shallow containers, label with recipe and date, then refrigerate or freeze within 2 hours (1 hour above 90°F).', 10));
      html += '</div>';
    }
    const lines = (arr, pre = '×') => arr.map(x => `${esc(x.r.name)} ${pre}${x.n}`).join(' · ');
    if (sp.early.length || sp.fridge.length || sp.freeze.length) html += `<div class="card"><h3>Fridge or freezer</h3>
      ${sp.early.length ? `<p class="small"><span class="tag E">Eat first</span>${lines(sp.early)}</p>` : ''}
      ${sp.fridge.length ? `<p class="small"><span class="tag plain">Fridge, days 1–${S.settings.fridgeDays}</span>${lines(sp.fridge)}</p>` : ''}
      ${sp.freeze.length ? `<p class="small"><span class="tag F">Freeze now</span>${lines(sp.freeze)}</p><p class="tiny muted">Each evening, move the next day’s meals from the freezer to the fridge to thaw.</p>` : ''}
      ${sp.warn ? `<div class="notice">${esc(sp.warn)}</div>` : ''}</div>`;
    if (sc.fresh.length) html += `<div class="card"><h3>Cook fresh this week</h3>${sc.fresh.map(e => `<div class="rec"><div class="grow">${esc(e.r.name)}<div class="meta">${e.n} servings · ${e.r.time.t} min</div></div><button class="btn small" data-act="open" data-id="${e.r.id}">Recipe</button></div>`).join('')}</div>`;
    html += `<div class="card"><h3>This week’s recipes</h3>${es.map(e => `<div class="rec"><div class="grow">${esc(e.r.name)}<div class="meta">${storeTag(e.r.store)}${e.n} servings${e.c !== 1 ? ` · ${carbLabel(e.c)} carbs` : ''}${e.rice === 'coconut' ? ' · coconut rice' : ''}</div></div><button class="btn small" data-act="open" data-id="${e.r.id}">Open</button></div>`).join('')}</div>`;
    html += `<div class="info"><b>Food safety.</b> Fridge 40°F or colder, freezer 0°F. Refrigerated cooked food: eat within 3–4 days. Thaw in the fridge and reheat to 165°F (fish: just until hot). Pack school meals with an ice pack. <a href="https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts" target="_blank" rel="noopener">FoodSafety.gov</a></div>`;
    return html;
  }

  // ---------------- MORE
  function gameDay() {
    const tip = localStorage.getItem(TIP) || '18:00', t = C.targets(S.settings);
    const [h, m] = tip.split(':').map(Number);
    const at = off => { const d = new Date(2000, 0, 1, h, m + off); return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
    return `<label class="field">Tip-off time<input type="time" id="tipoff" value="${esc(tip)}"></label>
      <ol class="steps small">
      <li><b>${at(-240)}–${at(-180)}</b> Carb-rich meal: about ${n0(t.kg * 1.5)}–${n0(t.kg * 2.5)} g carbs (extra rice or pasta), moderate protein, go easy on fat and fiber. About 2 cups of fluid.</li>
      <li><b>${at(-90)}–${at(-45)}</b> Top-up snack if hungry: bagel + honey, banana, or a PB-banana sandwich (30–60 g carbs). Sip water.</li>
      <li><b>During</b> Water at breaks; a sports drink (30–60 g carbs per hour) helps if you play more than about an hour or sweat heavily.</li>
      <li><b>${at(120)}</b> Within an hour after: carbs plus ${t.recoveryProt[0]}–${t.recoveryProt[1]} g protein — chocolate milk or a meal. If you play again within a day, aim for ~${t.recovery[0]}–${t.recovery[1]} g carbs per hour for the first few hours.</li></ol>
      <p class="tiny muted">Pre-exercise guidance is 1–4 g carbs per kg in the 1–4 hours before (about ${t.preGame[0]}–${t.preGame[1]} g for you, more when the meal is earlier). Practise new routines at training, not before a big game.</p>`;
  }
  function moreView() {
    const s = S.settings, t = C.targets(s);
    const num = (key, i, label, step = 'any') => `<label class="field">${label}<input type="number" inputmode="decimal" step="${step}" data-set="${key}" ${i !== null ? `data-i="${i}"` : ''} value="${i !== null ? s[key][i] : s[key]}"></label>`;
    const persisted = ui.persisted === true ? 'Protected from automatic cleanup' : ui.persisted === false ? 'Browser may clear it if storage runs low' : 'Checking…';
    let html = `<h2>More</h2>${updateBanner()}`;
    if (backupOverdue()) html += `<div class="notice">It’s been a while since your last backup. Your ratings, saved weeks and staples live only on this device.</div>`;
    html += `<details data-key="d3" class="card"><summary>Fuel targets <span class="small muted" style="font-weight:400">${n0(t.carbP[0])}–${n0(t.carbP[1])} g carbs · ${t.prot[0]}–${t.prot[1]} g protein</span></summary>
      <p class="tiny muted">Adjustable starting estimates, not prescriptions. Based on body weight: protein 1.2–2.0 g/kg and carbohydrate 5–7 g/kg on moderate training days (ACSM/Academy/Dietitians of Canada position stand). Watch hunger, energy and weekly weight, and adjust.</p>
      <div class="grid2">${num('wt', null, 'Body weight (lb)', '1')}
      <label class="field">Default carb portion<select data-set="carbDefault">${C.CARB_STEPS.map(v => `<option value="${v}" ${v === s.carbDefault ? 'selected' : ''}>${carbLabel(v)}</option>`).join('')}</select></label>
      ${num('mealsPerDay', null, 'Prepped meals per day', '1')}${num('days', null, 'Days the prep covers', '1')}</div>
      <details data-key="d3a" class="sub"><summary class="small">Adjust the target ranges</summary><div class="grid2">
      ${num('kcal', 0, 'Practice-day kcal, low', '50')}${num('kcal', 1, 'Practice-day kcal, high', '50')}
      ${num('carbP', 0, 'Carbs g/kg practice, low')}${num('carbP', 1, 'Carbs g/kg practice, high')}
      ${num('carbR', 0, 'Carbs g/kg rest day, low')}${num('carbR', 1, 'Carbs g/kg rest day, high')}
      ${num('prot', 0, 'Protein g/kg, low')}${num('prot', 1, 'Protein g/kg, high')}</div></details>
      <p class="small">At ${s.wt} lb (${t.kg} kg): <b>${n0(t.carbP[0])}–${n0(t.carbP[1])} g carbs</b> on practice days, ${n0(t.carbR[0])}–${n0(t.carbR[1])} g on rest days, <b>${t.prot[0]}–${t.prot[1]} g protein</b>, ${n0(s.kcal[0])}–${n0(s.kcal[1])} kcal. Spread protein over 4–5 meals of ~25–40 g. Fiber about 38 g/day.</p>
      <p class="tiny muted">Recipe nutrition is estimated from typical ingredient values and can be off by 10–20%.</p></details>
      <details data-key="d4" class="card"><summary>Game day timing</summary>${gameDay()}</details>
      <details data-key="d5" class="card"><summary>Supplements</summary><div class="small">
      <p><b>Creatine monohydrate</b> — the strongest evidence of any supplement for repeated sprints and strength. 3–5 g a day, any time, no loading needed. Use a single-ingredient product that’s NSF Certified for Sport. The high school federation (NFHS) opposes performance supplements for high school athletes, so check your school’s rules. <label class="row" style="gap:8px;margin-top:6px"><input type="checkbox" data-act="creatine" ${S.creatine ? 'checked' : ''} style="width:22px;height:22px;accent-color:var(--acc)"> Add 3 g to the smoothie recipe</label></p>
      <p><b>Whey or chocolate milk</b> — convenience protein when meals fall short. Not required.</p>
      <p><b>Vitamin D</b> — only to correct a measured low level; ask for a blood test, especially in winter for an indoor sport.</p>
      <p><b>Omega-3</b> — eat fish twice a week first (salmon bowls, onigiri). Fish-oil pills have emerging, mixed evidence.</p>
      <p><b>Low priority</b> — collagen + vitamin C, tart cherry, beetroot juice: emerging or mostly endurance evidence. <b>Skip</b> magnesium unless your diet is short, BCAAs, testosterone boosters and proprietary blends.</p></div></details>
      <details data-key="d6" class="card"><summary>Saved weeks (${S.combos.length})</summary>${S.combos.length ? S.combos.map((c, i) => `<div class="rec"><div class="grow"><b>${esc(c.name)}</b><div class="meta">${Object.entries(c.plan).map(([id, p]) => `${esc(lib.byId[id].name)} ×${p.n}`).join(' · ')}</div></div>
        <button class="btn small" data-act="load-combo" data-i="${i}">Load</button><button class="btn small ghost danger" data-act="del-combo" data-i="${i}" aria-label="Delete ${esc(c.name)}">✕</button></div>`).join('') : '<p class="small muted">On the Plan tab, tap “Save this week” to keep a combination you like.</p>'}</details>
      <details data-key="d7" class="card"><summary>Ratings and notes (${Object.keys(S.rate).length})</summary>${Object.keys(S.rate).length ? Object.entries(S.rate).sort((a, b) => b[1].s - a[1].s).map(([id, v]) => `<div class="rec"><div class="grow"><button class="rname" data-act="open" data-id="${id}">${esc(lib.byId[id].name)}</button><div class="meta">${'★'.repeat(v.s)}${v.note ? ' · ' + esc(v.note) : ''}</div></div></div>`).join('') : '<p class="small muted">Open a recipe to rate it after you’ve made it. Ratings improve the suggestions.</p>'}</details>
      <details data-key="d8" class="card"><summary>Always-stocked items (${Object.keys(S.staples).length})</summary>${Object.keys(S.staples).length ? `<div class="btns">${Object.keys(S.staples).sort().map(k => `<button class="chip" data-act="staple-remove" data-k="${esc(k)}" aria-label="Remove ${esc(k)}">${esc(k)} ✕</button>`).join('')}</div>` : '<p class="small muted">Mark items on the Have tab.</p>'}</details>
      <details data-key="d9" class="card" ${backupOverdue() ? 'open' : ''}><summary>Backup and other devices</summary>
      <p class="small">Your data stays on this device — no account, no server. Last backup: <b>${S.meta.lastBackup ? dateStr(S.meta.lastBackup) : 'never'}</b>. Storage: ${persisted}.</p>
      <div class="btns"><button class="btn primary" data-act="export">Back up</button><button class="btn" data-act="restore">Restore</button><button class="btn" data-act="copy-link" ${entries().length ? '' : 'disabled'}>Copy plan link</button><button class="btn" data-act="paste-link">Paste plan link</button></div>
      <p class="tiny muted">Backups save to Files (or iCloud Drive) and restore on any device. A plan link sends just this week’s meals to another device (plan on the Mac, shop on the phone): copy it, send it to yourself, then use Paste plan link in the app on the other device.</p>${autoCopies()}</details>
      <details data-key="d10" class="card"><summary>About</summary><p class="small">Version ${VERSION}. ${lib.recipes.length} recipes, all with complete instructions. Prices aren’t tracked; package sizes are typical US sizes. Nutrition is estimated. Sources: ACSM/Academy of Nutrition and Dietetics/Dietitians of Canada 2016 position stand; IOC supplement consensus (2018); AIS Supplement Framework; USDA/FoodSafety.gov storage charts.</p>
      <button class="btn small ghost danger" data-act="wipe">Erase all data on this device</button></details>`;
    return html;
  }
  function autoCopies() {
    const list = [[PRE_UPDATE, 'before the last app update'], [PREV, 'start of the last day you used it']]
      .filter(([k]) => localStorage.getItem(k)).map(([k, label]) => {
        const t = Number(localStorage.getItem(k + '-t')) || 0;
        return `<button class="btn small ghost" data-act="restore-auto" data-k="${k}">Undo to ${label}${t ? ' (' + dateStr(t) + ')' : ''}</button>`;
      });
    return list.length ? `<p class="tiny muted" style="margin-bottom:4px">Automatic copies on this device:</p><div class="btns">${list.join('')}</div>` : '';
  }
  function updateBanner() { return swReg && swReg.waiting ? `<div class="info row"><span class="grow">A new version is ready.</span><button class="btn small primary" data-act="update">Update</button></div>` : ''; }

  // ---------------- recipe sheet
  function openRecipe(id) { ui.sheet = { type: 'recipe', id }; renderSheet(); const d = $('sheet'); if (!d.open) d.showModal(); d.scrollTop = 0; }
  function closeSheet() { ui.sheet = null; const d = $('sheet'); if (d.open) d.close(); }
  function renderSheet() {
    const d = $('sheet');
    if (!ui.sheet) return;
    if (ui.sheet.type === 'reset') { d.innerHTML = resetSheet(); return; }
    const r = lib.byId[ui.sheet.id], p = S.plan[r.id];
    const n = servOf(r.id), c = carbOf(r.id), rice = riceOf(r.id), sc = n / r.serv;
    const ns = C.perServing(r, c, rice, lib), rate = S.rate[r.id] || { s: 0, note: '' };
    const lines = C.recipeLines(r, n, c, rice, { creatine: S.creatine });
    const comps = [];
    for (const l of lines) { let g = comps.find(x => x.name === l.comp); if (!g) comps.push(g = { name: l.comp, carb: l.carb, ls: [] }); g.ls.push(l); }
    const pv = p ? '' : 'data-preview="1"';
    d.innerHTML = `<div class="sheet-head"><button class="btn ghost" data-act="close-sheet" aria-label="Close">‹ Back</button><h2 id="sheetTitle">${esc(r.name)}</h2>
      <button class="star" data-act="fav" data-id="${r.id}" aria-pressed="${!!S.fav[r.id]}" aria-label="Favorite">${S.fav[r.id] ? '★' : '☆'}</button></div>
      <div class="sheet-body">
      <div class="meta">${storeTag(r.store)}${esc(r.fmt)} · ${esc(r.cuisine)} · ${r.time.a} min active, ${r.time.t} min total · ${HEAT[r.heat]}</div>
      <div class="card"><div class="row" style="flex-wrap:wrap;gap:12px"><span class="stepper"><button data-act="dec" data-id="${r.id}" ${pv} aria-label="Fewer servings">−</button><output>${n}</output><button data-act="inc" data-id="${r.id}" ${pv} aria-label="More servings">+</button></span>
        <span class="grow small muted">servings${p ? ' this week' : ''}</span>${p ? '<button class="btn small ghost danger" data-act="remove" data-id="' + r.id + '">Remove</button>' : `<button class="btn small primary" data-act="add" data-id="${r.id}">Add to week</button>`}</div>
        ${r.comps.some(x => x.carb) ? `<div class="opts"><span class="small muted">Carb portion</span>${segCarb(r.id, pv)}${r.coconut ? `<span class="small muted">Rice</span>${segRice(r.id, pv)}` : ''}</div><p class="tiny muted" style="margin:6px 0 0">1× = ${esc(r.carbNote || 'standard portion')}.</p>` : ''}
        <p class="small" style="margin:8px 0 0">Per serving ≈ <b>${n0(ns.kcal)} kcal</b> · ${n0(ns.p)} g protein · ${n0(ns.c)} g carbs · ${n0(ns.f)} g fat · ${n0(ns.fib)} g fiber <span class="tiny muted">(estimate)</span></p></div>
      ${comps.map(g => `<h3 style="margin-top:14px">${esc(g.name)}${g.carb ? ' <span class="tag plain">scales with carb portion</span>' : ''}</h3><ul class="ing">${g.ls.map(l => {
        const f = l.synthetic ? { amt: C.fmtAmount(l.q, lib.items[l.k].unit), name: l.k, note: l.line.note } : C.fmtLine(l.line, l.scale, lib.items);
        return `<li><span class="amt">${esc(f.amt)}</span><span>${esc(f.name)}${f.note ? ` <span class="muted">— ${esc(f.note)}</span>` : ''}</span></li>`; }).join('')}</ul>`).join('')}
      <h3 style="margin-top:14px">Steps</h3><ol class="steps">${r.steps.map(s => `<li><span class="kind">${KIND[s.k]}${s.o ? ' ' + s.o + '°F' : ''} · ${s.m} min</span>${esc(s.t)}</li>`).join('')}</ol>
      ${sc !== 1 ? `<p class="tiny muted">Ingredient amounts are scaled to ${n} servings; counts in the steps (e.g. number of meatballs) refer to the base recipe of ${r.serv}.</p>` : ''}
      <div class="card"><p class="small" style="margin:0"><b>Storage:</b> ${esc(r.keep)}</p><p class="small" style="margin:6px 0 0"><b>Reheat:</b> ${esc(r.reheat)}</p></div>
      ${r.chg ? `<p class="small muted"><b>Notes:</b> ${esc(r.chg)}</p>` : ''}<p class="tiny muted">Source: ${esc(r.src || '—')}</p>
      <div class="card"><h3>Your rating</h3><div class="stars" role="group" aria-label="Rating">${[1, 2, 3, 4, 5].map(i => `<button class="${i <= rate.s ? 'on' : ''}" data-act="rate" data-id="${r.id}" data-v="${i}" aria-label="${i} star${i > 1 ? 's' : ''}" aria-pressed="${i === rate.s}">★</button>`).join('')}</div>
        <textarea data-note="${r.id}" placeholder="Notes for next time (e.g. more chipotle, reheats dry)" aria-label="Notes">${esc(rate.note)}</textarea></div></div>`;
  }
  function resetSheet() {
    const lo = C.leftovers(S, lib);
    const shelfKinds = new Set(['shelf', 'frozen', 'fridge-condiment', 'shelf-produce', 'egg']);
    const shelf = lo.filter(l => shelfKinds.has(l.keep)), fresh = lo.filter(l => !shelfKinds.has(l.keep));
    return `<div class="sheet-head"><button class="btn ghost" data-act="close-sheet">Cancel</button><h2 id="sheetTitle">Start a new week</h2></div><div class="sheet-body">
      <p class="small">Clears meals, pantry checks, the shopping list and prep ticks. Keeps favorites, ratings, saved weeks, always-stocked items and settings.</p>
      ${entries().length ? '<button class="btn" data-act="save-combo">Save this week first</button>' : ''}
      ${lo.length ? `<h3 style="margin-top:16px">Leftover ingredients</h3><p class="tiny muted">Estimated from what you bought minus what the recipes used. Ticked items show up as suggestions on next week’s Have tab — nothing is assumed until you confirm it there.</p>` : ''}
      ${fresh.length ? `<div class="card flush">${fresh.map(l => `<label class="item"><input type="checkbox" data-carry="${esc(l.k)}" ${l.suggest ? '' : 'disabled'} aria-label="Carry over ${esc(l.k)}">
        <div class="grow"><b>${esc(l.k)}</b> · about ${esc(l.text)}<div class="tiny muted">${esc(l.guidance.text)}</div></div><span class="tag plain">${esc(l.guidance.label)}</span></label>`).join('')}</div>` : ''}
      ${shelf.length ? `<div class="card flush"><label class="item"><input type="checkbox" data-carry-all="${esc(shelf.map(l => l.k).join('|'))}" checked aria-label="Carry over shelf-stable items">
        <div class="grow"><b>${shelf.length} pantry and freezer items</b> — jars, bags and bottles you opened<div class="tiny muted">${esc(shelf.map(l => `${l.k} (${l.text})`).join(', '))}</div></div></label></div>` : ''}
      <button class="btn primary" style="width:100%;margin-top:16px" data-act="new-week-confirm">Start new week</button></div>`;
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
      case 'update':
        // keep a copy of the data exactly as it was before the update, in addition to the daily safety copy
        try { saveNow(); localStorage.setItem(PRE_UPDATE, localStorage.getItem(KEY) || ''); localStorage.setItem(PRE_UPDATE + '-t', String(Date.now())); } catch (e) {}
        if (swReg && swReg.waiting) swReg.waiting.postMessage('skipWaiting'); return;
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
    if (e.target.id === 'search') { ui.q = e.target.value; $('list').innerHTML = recipeList(); }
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
  function registerSW() {
    if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) return;
    navigator.serviceWorker.register('sw.js').then(reg => {
      swReg = reg;
      const changed = () => { updateChrome(); if (tab === 'more' || tab === 'plan') render(); };
      if (reg.waiting) changed();
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) changed(); }); });
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
      // Home Screen apps are often resumed rather than reopened, so also check for updates when brought back.
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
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
      $('view').innerHTML = `<div class="card"><h3>Couldn’t load recipes</h3><p class="small">${esc(e.message)}. If you’re offline, open the app once while online so it can save itself for offline use.</p></div>`;
      $('subtitle').textContent = 'Offline'; return;
    }
    S = load();
    checkHash();
    document.addEventListener('click', handleClick);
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
    window.__mealprep = { get state() { return S; }, lib, core: C };   // for testing/debugging
  }
  start();
})();
