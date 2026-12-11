/* Meal prep planner — core logic (no DOM). Loaded by the app and by the Node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Core = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const EPS = 1e-6;
  const VOL = { tsp: 1, tbsp: 3, cup: 48, 'fl oz': 6 };
  const WT = { oz: 1, lb: 16, g: 1 / 28.3495 };
  const ALIAS = { cups: 'cup', tsps: 'tsp', tbsps: 'tbsp', cloves: 'clove', peppers: 'pepper', leaves: 'leaf', slices: 'slice',
    sheets: 'sheet', blocks: 'block', cans: 'can', lbs: 'lb', grams: 'g', floz: 'fl oz' };
  const CARB_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  const CATS = ['Produce', 'Meat & seafood', 'Dairy & eggs', 'Bread & grains', 'Frozen', 'Cans & jars', 'Pantry & spices', 'Supplements'];
  const MAIN_FMTS_EXCLUDED = ['Breakfast', 'Snack', 'Smoothie', 'Side'];
  const STORE = { F: 'Freezer-friendly', E: 'Early-week', C: 'Cook fresh' };
  const RICE = 'Jasmine rice (dry)';
  const COCONUT = 'Light coconut milk';
  const COCO_PER_CUP = 6.75;        // 13.5 oz can per 2 cups dry rice (RecipeTin Eats ratio)
  const CREATINE_G = 3;

  const KEEP = {
    'raw-short': { label: 'Freeze, don’t carry', carry: false, text: 'Raw poultry, ground meat and fish should be cooked or frozen within about 2 days of purchase (USDA). Freeze leftovers now rather than carrying them to next week.' },
    'raw-whole': { label: 'Check date', carry: true, text: 'Raw steaks, roasts and chops keep 3–5 days in the fridge. Only use it if it’s within that window; otherwise freeze it.' },
    'herb': { label: 'Check freshness', carry: true, text: 'Fresh herbs and greens usually last about a week. Check for wilting or slime.' },
    'produce': { label: 'Check freshness', carry: true, text: 'Check for soft spots, mold or wrinkling.' },
    'shelf-produce': { label: 'Usually fine', carry: true, text: 'Onions, garlic and potatoes keep for weeks in a cool, dry place. Check for sprouting or soft spots.' },
    'dairy': { label: 'Check date', carry: true, text: 'Check the use-by date and smell; once opened, use within about a week.' },
    'egg': { label: 'Usually fine', carry: true, text: 'Eggs keep 3–5 weeks refrigerated.' },
    'can': { label: 'Opened? 3–4 days', carry: true, text: 'Unopened cans are fine. Opened canned beans, broth or chipotles: covered in the fridge 3–4 days, or freeze.' },
    'can-acid': { label: 'Opened? ~1 week', carry: true, text: 'Unopened cans are fine. Opened tomato products: covered in the fridge 5–7 days, or freeze.' },
    'fridge-condiment': { label: 'Usually fine', carry: true, text: 'Refrigerated sauces and pastes usually keep for weeks — follow the label.' },
    'bread': { label: 'Check for mold', carry: true, text: 'Check for mold; freeze bread and tortillas to keep them longer.' },
    'frozen': { label: 'Usually fine', carry: true, text: 'Keep frozen; quality is best within a few months.' },
    'shelf': { label: 'Usually fine', carry: true, text: 'Shelf-stable. Check the date.' }
  };

  // ---------- numbers and units
  function parseQty(s) {
    s = String(s).trim();
    let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (m) return +m[1] + m[2] / m[3];
    m = s.match(/^(\d+)\/(\d+)$/);
    if (m) return m[1] / m[2];
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }
  function family(u) { return u in VOL ? 'vol' : u in WT ? 'wt' : 'count'; }
  function toBase(qty, unit, item) {
    unit = ALIAS[unit] || unit;
    if (unit === item.unit) return qty;
    if (item.conv && unit in item.conv) return qty * item.conv[unit];
    const fu = family(unit), fb = family(item.unit);
    if (fu === 'vol' && fb === 'vol') return qty * VOL[unit] / VOL[item.unit];
    if (fu === 'wt' && fb === 'wt') return qty * WT[unit] / WT[item.unit];
    throw new Error(`Can't convert ${unit} to ${item.unit}`);
  }
  function parseLine(line, items) {
    const [main, note = ''] = String(line).split('|').map(s => s.trim());
    const m = main.match(/^(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+)\s+(fl oz|[a-zA-Z]+)\s+(.+)$/);
    if (!m) throw new Error('Unparseable line: ' + line);
    const aq = parseQty(m[1]); const au = ALIAS[m[2]] || m[2]; const name = m[3].trim();
    const item = items[name];
    if (!item) throw new Error('Unknown ingredient: ' + name);
    return { k: name, q: toBase(aq, au, item), aq, au, note };
  }
  function compile(lib) {
    const errors = [];
    for (const r of lib.recipes) {
      for (const c of r.comps) {
        c.parsed = [];
        for (const l of c.lines) { try { c.parsed.push(parseLine(l, lib.items)); } catch (e) { errors.push(r.id + ': ' + e.message); } }
      }
    }
    lib.byId = Object.fromEntries(lib.recipes.map(r => [r.id, r]));
    lib.errors = errors;
    return lib;
  }

  // ---------- display formatting
  const GLYPH = { 0.125: '⅛', 0.25: '¼', 0.333: '⅓', 0.375: '⅜', 0.5: '½', 0.625: '⅝', 0.667: '⅔', 0.75: '¾', 0.875: '⅞' };
  function frac(x, steps) {
    // round x to nearest whole + fraction from steps; returns string like "1½"
    let best = null;
    const w = Math.floor(x);
    for (const base of [w - 1, w, w + 1]) for (const f of [0, ...steps]) {
      const v = base + f; if (v < 0) continue;
      const err = Math.abs(v - x); if (!best || err < best.err - 1e-9) best = { v, err };
    }
    const v = best.v, whole = Math.floor(v + 1e-9), f = +(v - whole).toFixed(3);
    const g = f ? (GLYPH[f] || ('' + f)) : '';
    return { v, s: (whole ? whole : (g ? '' : '0')) + g };
  }
  const plural = (u, q) => {
    const P = { cup: 'cups', clove: 'cloves', pepper: 'peppers', leaf: 'leaves', slice: 'slices', sheet: 'sheets', block: 'blocks', can: 'cans' };
    return q > 1 + EPS && P[u] ? P[u] : u;
  };
  function fmtVol(tsp, coarse) {
    if (tsp < 0.06) return 'pinch';
    if (tsp >= 11.5) {
      const c = frac(tsp / 48, [0.25, 1 / 3, 0.5, 2 / 3, 0.75]);
      const rest = tsp - c.v * 48;
      let s = c.s + (c.v > 1 + EPS ? ' cups' : ' cup');
      if (rest >= 1.4 && !(coarse && tsp >= 24)) s += ' + ' + frac(rest / 3, [0.5]).s + ' tbsp';
      return s;
    }
    if (tsp >= 2.75) {
      const t = frac(tsp / 3, [0.5]);
      const rest = tsp - t.v * 3;
      return t.s + ' tbsp' + (rest >= 0.4 ? ' + ' + frac(rest, [0.25, 0.5, 0.75]).s + ' tsp' : '');
    }
    return frac(Math.max(tsp, 0.125), [0.125, 0.25, 0.5, 0.75]).s + ' tsp';
  }
  // tiny amounts (e.g. one serving of a 5-serving recipe) never round down to "0"
  const tiny = q => q < 0.17 ? '⅛' : '¼';
  function fmtCount(q) {
    if (q > EPS && q < 0.25) return tiny(q);
    if (q < 3) return frac(q, [0.25, 0.5, 0.75]).s;
    if (q < 10) return frac(q, [0.5]).s;
    return String(Math.round(q));
  }
  function fmtWeight(q, unit) {
    if (unit === 'g') return Math.max(1, Math.round(q)) + ' g';
    if (unit === 'lb' && q < 0.25) return fmtWeight(q * 16, 'oz');
    if (unit === 'lb') return frac(q, [0.25, 0.5, 0.75]).s + ' lb';
    if (q >= 16 && Math.abs(q / 16 - Math.round(q / 16 * 4) / 4) < 0.02) return frac(q / 16, [0.25, 0.5, 0.75]).s + ' lb';
    if (q > EPS && q < 0.25) return tiny(q) + ' oz';
    return (q < 1 ? frac(q, [0.25, 0.5, 0.75]).s : frac(q, [0.5]).s) + ' oz';
  }
  /** Amount + unit text, e.g. "1⅓ cups", "2½ lb", "3" (count) */
  function fmtAmount(q, unit, coarse) {
    const f = family(unit);
    if (f === 'vol') return fmtVol(q * VOL[unit], coarse);
    if (f === 'wt') return fmtWeight(q, unit);
    const s = fmtCount(q);
    return unit === 'each' ? s : s + ' ' + plural(unit, q);
  }
  function itemName(k, item, q, unit) {
    if (unit === 'each' && item.pl && q > 1 + EPS) return item.pl;
    return k;
  }
  /** A recipe line, scaled: prefers the authored unit, falls back to the base unit for containers */
  function fmtLine(line, scale, items) {
    const item = items[line.k];
    let q = line.aq * scale, u = line.au;
    const container = ['can', 'block'].includes(u) && u !== item.unit;
    if (container && Math.abs(q * 2 - Math.round(q * 2)) > 0.05) { q = line.q * scale; u = item.unit; }
    const juice = line.note === 'juice';
    return { amt: fmtAmount(q, u), name: itemName(line.k, item, q, u) + (juice ? ' juice' : ''), note: juice ? '' : line.note };
  }
  /** Base-unit quantity text for shopping/pantry, e.g. "26 oz", "1⅓ cups", "5 cloves" */
  function fmtBase(q, item) { return fmtAmount(q, item.unit, true); }

  // ---------- state
  function defaultSettings() {
    return { wt: 190, carbDefault: 1, mealsPerDay: 2, days: 7, fridgeDays: 3,
      kcal: [3400, 4000], kcalRest: [3000, 3400], prot: [1.2, 2.0], carbP: [5, 7], carbR: [3, 5] };
  }
  function defaultState() {
    return { v: 2, plan: {}, creatine: false, pantry: {}, staples: {}, out: {}, bought: {}, extras: [], carry: {}, done: {},
      fav: {}, rate: {}, combos: [], orphans: {}, settings: defaultSettings(), meta: { created: Date.now(), lastBackup: 0, weekStarted: Date.now() } };
  }
  const ORPHAN_CATS = ['plan', 'pantry', 'staples', 'out', 'fav', 'rate'], ORPHAN_RECIPE = { plan: 1, fav: 1, rate: 1 };
  const num = (x, lo, hi, d) => { x = Number(x); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  function normalize(raw, lib) {
    const s = defaultState();
    if (!raw || typeof raw !== 'object') return s;
    const items = lib.items, R = lib.byId;
    const obj = x => (x && typeof x === 'object' && !Array.isArray(x)) ? x : {};
    // Entries for recipes or ingredients this library version doesn't know are parked in s.orphans instead of
    // being dropped, so a future library edit (renamed or removed recipe/item) never loses favorites, ratings,
    // pantry or staples. They come back automatically if the id reappears.
    raw = Object.assign({}, raw);
    const orph = obj(raw.orphans);
    for (const cat of ORPHAN_CATS) {
      const known = cat in ORPHAN_RECIPE ? R : items, merged = Object.assign({}, obj(orph[cat]), obj(raw[cat]));
      raw[cat] = merged;
      for (const [k, v] of Object.entries(merged)) {
        if (known[k] || !v || k.length > 80) continue;
        const o = s.orphans[cat] || (s.orphans[cat] = {});
        if (Object.keys(o).length < 300) o[k] = JSON.parse(JSON.stringify(v));
      }
    }
    if (Array.isArray(orph.combos)) s.orphans.combos = orph.combos.slice(0, 50);
    for (const [id, p] of Object.entries(obj(raw.plan))) {
      if (!R[id] || !p || typeof p !== 'object') continue;
      const n = Math.round(Number(p.n));
      if (!(n >= 1 && n <= 60)) continue;
      const c = CARB_STEPS.includes(Number(p.c)) ? Number(p.c) : 1;
      s.plan[id] = { n, c, rice: p.rice === 'coconut' && R[id].coconut ? 'coconut' : 'plain' };
    }
    s.creatine = raw.creatine === true;
    for (const [k, v] of Object.entries(obj(raw.pantry))) {
      if (!items[k] || !v || typeof v !== 'object') continue;
      if (v.e) s.pantry[k] = { e: 1, q: Number.isFinite(Number(v.q)) && v.q !== null ? Math.max(0, Number(v.q)) : null };
      else if (Number(v.h) > 0 && Number.isFinite(Number(v.h))) s.pantry[k] = { h: Math.min(1e5, Number(v.h)) };
    }
    for (const key of ['staples', 'out']) for (const [k, v] of Object.entries(obj(raw[key]))) if (items[k] && v) s[key][k] = 1;
    for (const [k, v] of Object.entries(obj(raw.bought))) if (items[k] && Number(v) > 0 && Number.isFinite(Number(v))) s.bought[k] = Number(v);
    if (Array.isArray(raw.extras)) s.extras = raw.extras.filter(x => x && typeof x.t === 'string' && x.t.trim()).slice(0, 100)
      .map(x => ({ t: x.t.trim().slice(0, 120), d: !!x.d }));
    for (const k of Object.keys(obj(raw.done)).slice(0, 500)) if (/^[\w:.-]{1,60}$/.test(k)) s.done[k] = 1;
    for (const [k, v] of Object.entries(obj(raw.carry))) if (items[k] && v && Number(v.q) > 0) s.carry[k] = { q: Number(v.q), d: Number(v.d) || Date.now() };
    for (const [id, v] of Object.entries(obj(raw.fav))) if (R[id] && v) s.fav[id] = 1;
    for (const [id, v] of Object.entries(obj(raw.rate))) {
      if (!R[id] || !v || typeof v !== 'object') continue;
      const st = Math.round(Number(v.s)); const note = typeof v.note === 'string' ? v.note.slice(0, 500) : '';
      if ((st >= 1 && st <= 5) || note) s.rate[id] = { s: st >= 1 && st <= 5 ? st : 0, note };
    }
    if (Array.isArray(raw.combos)) for (const c of raw.combos.slice(0, 50)) {
      if (!c || typeof c.name !== 'string') continue;
      const tmp = normalize({ plan: c.plan }, lib).plan;
      const lost = Object.keys(obj(c.plan)).some(id => !R[id]);
      if (lost) { (s.orphans.combos || (s.orphans.combos = [])).push(JSON.parse(JSON.stringify({ name: c.name.slice(0, 60), plan: obj(c.plan), created: c.created }))); continue; }
      if (Object.keys(tmp).length) s.combos.push({ name: c.name.slice(0, 60), plan: tmp, created: Number(c.created) || Date.now() });
    }
    if (s.orphans.combos) {
      const keep = [];
      for (const c of s.orphans.combos) {
        if (!c || typeof c.name !== 'string') continue;
        if (Object.keys(obj(c.plan)).every(id => R[id]) && s.combos.length < 50 && !s.combos.some(x => x.name === c.name)) {
          const tmp = normalize({ plan: c.plan }, lib).plan;
          if (Object.keys(tmp).length) { s.combos.push({ name: c.name, plan: tmp, created: Number(c.created) || Date.now() }); continue; }
        }
        keep.push(c);
      }
      if (keep.length) s.orphans.combos = keep.slice(0, 50); else delete s.orphans.combos;
    }
    const st = obj(raw.settings), d = s.settings;
    d.wt = num(st.wt, 80, 400, d.wt);
    d.carbDefault = CARB_STEPS.includes(Number(st.carbDefault)) ? Number(st.carbDefault) : 1;
    d.mealsPerDay = num(st.mealsPerDay, 1, 4, d.mealsPerDay);
    d.days = num(st.days, 1, 14, d.days);
    d.fridgeDays = num(st.fridgeDays, 1, 4, d.fridgeDays);
    for (const k of ['kcal', 'kcalRest', 'prot', 'carbP', 'carbR']) if (Array.isArray(st[k]) && st[k].length === 2) {
      const lo = Number(st[k][0]), hi = Number(st[k][1]);
      if (Number.isFinite(lo) && Number.isFinite(hi) && lo > 0 && hi >= lo && hi < 10000) d[k] = [lo, hi];
    }
    const meta = obj(raw.meta);
    s.meta = { created: Number(meta.created) || Date.now(), lastBackup: Number(meta.lastBackup) || 0, weekStarted: Number(meta.weekStarted) || Date.now() };
    return s;
  }
  const V1_NAMES = { 'High-heat oil': 'Neutral oil', 'Salt': 'Kosher salt', 'Oregano': 'Dried oregano', 'Thyme': 'Dried thyme', 'Coriander': 'Ground coriander',
    'Allspice': 'Ground allspice', 'Cabbage': 'Coleslaw mix', 'Cheddar': 'Shredded cheese' };
  /** Migrate a backup file from the original (v1) planner */
  function migrateV1(old, lib) {
    const raw = { plan: {}, pantry: {}, staples: {}, creatine: !!(old && old.creatine) };
    if (!old || typeof old !== 'object') return normalize(raw, lib);
    for (const [id, n] of Object.entries(old.portions || {})) {
      const tid = id === 'r34' ? 'r33' : id;
      if (!lib.byId[tid]) continue;
      raw.plan[tid] = { n: (raw.plan[tid] ? raw.plan[tid].n : 0) + Number(n), c: 1, rice: (tid === 'r2' && old.coconut) ? 'coconut' : 'plain' };
    }
    const name = k => V1_NAMES[k] || k;
    const v1units = { 'Potatoes': 'oz', 'Sweet potato': 'each' };
    for (const [k, v] of Object.entries(old.pantry || {})) {
      const nk = name(k); const it = lib.items[nk]; if (!it) continue;
      if (v === true) raw.pantry[nk] = { e: 1, q: null };
      else if (typeof v === 'number' && !v1units[k]) raw.pantry[nk] = { h: v };
    }
    for (const k of Object.keys(old.staples || {})) if (lib.items[name(k)]) raw.staples[name(k)] = 1;
    return normalize(raw, lib);
  }

  // ---------- recipes and plan
  function recipeLines(r, servings, carb, rice, opts = {}) {
    const s = servings / r.serv, out = [];
    for (const c of r.comps) {
      const sc = s * (c.carb ? carb : 1);
      for (const l of c.parsed) out.push({ comp: c.name, carb: !!c.carb, line: l, k: l.k, q: l.q * sc, scale: sc });
      if (c.carb && rice === 'coconut' && r.coconut) {
        const cups = c.parsed.filter(l => l.k === RICE).reduce((a, l) => a + l.q * sc, 0);
        if (cups > 0) {
          out.push({ comp: c.name, carb: true, synthetic: 'coconut', k: COCONUT, q: cups * COCO_PER_CUP,
            line: { k: COCONUT, q: COCO_PER_CUP, aq: COCO_PER_CUP, au: 'oz', note: 'coconut rice: use in place of part of the cooking water' }, scale: cups });
          out.push({ comp: c.name, carb: true, synthetic: 'coconut', k: 'Lime', q: cups * 0.25,
            line: { k: 'Lime', q: 0.25, aq: 0.25, au: 'each', note: 'zest and juice for the coconut rice' }, scale: cups });
        }
      }
    }
    if (opts.creatine && r.creatine) out.push({ comp: 'Optional creatine', carb: false, synthetic: 'creatine', k: 'Creatine monohydrate', q: CREATINE_G * servings,
      line: { k: 'Creatine monohydrate', q: CREATINE_G, aq: CREATINE_G, au: 'g', note: 'stir into the smoothie' }, scale: servings });
    return out;
  }
  function planEntries(state, lib) {
    return Object.entries(state.plan).filter(([id]) => lib.byId[id]).map(([id, p]) => ({ r: lib.byId[id], ...p }));
  }
  function planLines(state, lib) {
    const out = [];
    for (const e of planEntries(state, lib)) for (const l of recipeLines(e.r, e.n, e.c, e.rice, { creatine: state.creatine })) out.push({ ...l, r: e.r });
    return out;
  }
  function totals(state, lib) {
    const t = {};
    for (const l of planLines(state, lib)) if (l.q > 0) t[l.k] = (t[l.k] || 0) + l.q;
    return t;
  }
  function usedBy(state, lib) {
    const u = {};
    for (const l of planLines(state, lib)) (u[l.k] = u[l.k] || new Set()).add(l.r.name);
    return Object.fromEntries(Object.entries(u).map(([k, v]) => [k, [...v]]));
  }

  // ---------- purchase rounding
  /** Round an exact requirement up to what you actually buy. tol: share of a package you'll stretch instead of buying another. */
  function purchase(item, qty, tol = 0.04) {
    if (!(qty > EPS)) return null;
    const b = item.buy;
    if (b && b.pk) {
      let n = Math.ceil(qty / b.pk - tol); if (n < 1) n = 1;
      return { n, total: n * b.pk, text: `${n} ${n === 1 ? b.u : b.pl}`, detail: b.d || '' };
    }
    if (b && b.loose) {
      const total = Math.ceil(qty / b.loose - 1e-6) * b.loose;
      return { n: total, total, text: fmtAmount(total, item.unit), detail: b.d || '' };
    }
    let n = Math.ceil(qty - tol); if (n < 1) n = 1;
    return { n, total: n, text: item.unit === 'each' ? String(n) : fmtAmount(n, item.unit), detail: '' };
  }

  // ---------- pantry & shopping
  function itemStatus(state, lib, k, total) {
    const it = lib.items[k], p = state.pantry[k];
    const staple = !!state.staples[k], out = !!state.out[k];
    let have = 0, enough = false, recheck = false;
    if (p && p.e) { enough = true; recheck = p.q !== null && total > p.q * 1.001 + EPS; }
    else if (p && p.h) have = p.h;
    let remaining = (staple && !out) || enough ? 0 : Math.max(0, total - have);
    if (out && remaining < EPS) remaining = it.buy && it.buy.pk ? it.buy.pk : 1;   // restock a staple even if not needed this week
    const bought = state.bought[k] || 0;
    const left = Math.max(0, remaining - bought);
    return { k, item: it, total, have, enough, recheck, staple, out, remaining, bought, left };
  }
  function needs(state, lib) {
    const t = totals(state, lib);
    for (const k of Object.keys(state.out)) if (!(k in t)) t[k] = 0;
    return Object.keys(t).map(k => itemStatus(state, lib, k, t[k]));
  }
  function buyList(state, lib) {
    const rows = [];
    for (const s of needs(state, lib)) {
      if (s.remaining < EPS) continue;
      const done = s.left < EPS;
      const buy = done ? purchase(s.item, s.remaining) : purchase(s.item, s.left);
      rows.push({ ...s, done, buy, partial: !done && s.bought > 0 });
    }
    return rows;
  }
  function markBought(state, lib, k, on) {
    if (!on) { delete state.bought[k]; return state; }
    const s = needs(state, lib).find(x => x.k === k);
    if (!s || s.remaining < EPS) return state;
    const p = purchase(s.item, Math.max(0, s.remaining - (state.bought[k] || 0)));
    state.bought[k] = (state.bought[k] || 0) + (p ? p.total : 0);
    return state;
  }
  function setEnough(state, lib, k, on) {
    if (!on) { delete state.pantry[k]; return state; }
    const t = totals(state, lib)[k] || 0;
    state.pantry[k] = { e: 1, q: t };
    return state;
  }
  function setHave(state, k, qty) {
    qty = Number(qty);
    if (qty > 0 && Number.isFinite(qty)) state.pantry[k] = { h: Math.min(1e5, qty) }; else delete state.pantry[k];
    return state;
  }
  function groupByCat(rows, lib) {
    const g = {};
    for (const r of rows.sort((a, b) => a.k.localeCompare(b.k))) (g[lib.items[r.k].cat] = g[lib.items[r.k].cat] || []).push(r);
    return CATS.filter(c => g[c]).map(c => [c, g[c]]);
  }

  // ---------- leftovers and the weekly reset
  function leftovers(state, lib) {
    const t = totals(state, lib), out = [];
    const keys = new Set([...Object.keys(state.bought), ...Object.keys(state.pantry)]);
    for (const k of keys) {
      const it = lib.items[k]; if (!it || state.staples[k]) continue;
      const p = state.pantry[k];
      const avail = (state.bought[k] || 0) + (p && p.h ? p.h : 0);
      const left = avail - (t[k] || 0);
      if (left > EPS && avail > 0) {
        const keep = KEEP[it.keep] || KEEP.shelf;
        out.push({ k, q: left, text: fmtBase(left, it), keep: it.keep, guidance: keep, suggest: keep.carry });
      }
    }
    return out.sort((a, b) => a.k.localeCompare(b.k));
  }
  function newWeek(state, carryKeys = [], lib) {
    const s = defaultState();
    for (const k of ['staples', 'fav', 'rate', 'combos', 'settings']) s[k] = JSON.parse(JSON.stringify(state[k]));
    s.creatine = state.creatine;
    s.meta = { ...state.meta, weekStarted: Date.now() };
    if (lib) for (const l of leftovers(state, lib)) if (carryKeys.includes(l.k)) s.carry[l.k] = { q: l.q, d: Date.now() };
    return s;
  }
  function acceptCarry(state, k) {
    const c = state.carry[k]; if (!c) return state;
    const p = state.pantry[k];
    state.pantry[k] = { h: (p && p.h ? p.h : 0) + c.q };
    delete state.carry[k];
    return state;
  }

  // ---------- nutrition (estimates)
  function nutrOf(lines, items) {
    const n = { kcal: 0, p: 0, c: 0, f: 0, fib: 0 };
    for (const l of lines) { const v = items[l.k].n || [0, 0, 0, 0, 0]; n.kcal += v[0] * l.q; n.p += v[1] * l.q; n.c += v[2] * l.q; n.f += v[3] * l.q; n.fib += v[4] * l.q; }
    return n;
  }
  function perServing(r, carb, rice, lib) { return nutrOf(recipeLines(r, 1, carb, rice), lib.items); }
  function planNutrition(state, lib) {
    const tot = nutrOf(planLines(state, lib), lib.items), d = state.settings.days;
    const perDay = Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, v / d]));
    return { total: tot, perDay, targets: targets(state.settings) };
  }
  function targets(st) {
    const kg = st.wt / 2.20462;
    const r = (a, m) => [Math.round(a[0] * m), Math.round(a[1] * m)];
    return { kg: Math.round(kg), kcal: st.kcal, kcalRest: st.kcalRest, prot: r(st.prot, kg), carbP: r(st.carbP, kg), carbR: r(st.carbR, kg),
      preGame: [Math.round(kg), Math.round(kg * 4)], during: [30, 60], recovery: [Math.round(kg * 1.0), Math.round(kg * 1.2)], recoveryProt: [25, 35] };
  }

  // ---------- recommendations by ingredient overlap
  function recommend(state, lib, n = 4) {
    const t = totals(state, lib);
    if (!Object.keys(t).length) return [];
    const spare = {};
    for (const s of needs(state, lib)) {
      if (s.staple || s.enough) continue;
      const p = purchase(s.item, s.remaining);
      if (p) spare[s.k] = p.total - s.remaining;
    }
    const res = [];
    for (const r of lib.recipes) {
      if (state.plan[r.id] || ['Smoothie', 'Side'].includes(r.fmt)) continue;
      const lines = recipeLines(r, r.serv, state.settings.carbDefault, 'plain');
      const keys = [...new Set(lines.map(l => l.k))].filter(k => !state.staples[k] && !lib.items[k].staple);
      if (!keys.length) continue;
      const shared = keys.filter(k => k in t), fresh = keys.filter(k => !(k in t));
      let leftoverUse = 0; const uses = [];
      for (const k of shared) {
        const need = lines.filter(l => l.k === k).reduce((a, l) => a + l.q, 0);
        const sp = spare[k] || 0;
        if (sp > EPS && need > EPS) {
          const f = Math.min(sp, need) / need;
          const perishable = !['shelf', 'shelf-produce', 'frozen', 'fridge-condiment'].includes(lib.items[k].keep);
          leftoverUse += f * (perishable ? 1.5 : 0.5);
          if (f > 0.25 && perishable) uses.push(k);
        }
      }
      const rate = state.rate[r.id] && state.rate[r.id].s ? state.rate[r.id].s : 0;
      const score = shared.length + leftoverUse * 1.5 - fresh.length * 0.7 + (state.fav[r.id] ? 1.5 : 0) + (rate ? (rate - 3) * 0.6 : 0);
      res.push({ r, score, shared, fresh, uses });
    }
    return res.sort((a, b) => b.score - a.score).slice(0, n);
  }

  // ---------- batch-cooking schedule
  function schedule(state, lib) {
    const entries = planEntries(state, lib);
    const prep = entries.filter(e => e.r.store !== 'C'), fresh = entries.filter(e => e.r.store === 'C');
    const by = k => prep.flatMap(e => e.r.steps.filter(s => s.k === k).map(s => ({ ...s, r: e.r })));
    const riceBatches = { plain: 0, coconut: 0, special: [] };
    for (const e of prep) {
      for (const l of recipeLines(e.r, e.n, e.c, e.rice)) if (l.k === RICE) {
        const builtIn = e.r.comps.some(c => c.carb && c.parsed.some(p => p.k === COCONUT));
        if (builtIn) riceBatches.special.push({ r: e.r, cups: l.q });
        else riceBatches[e.rice === 'coconut' ? 'coconut' : 'plain'] += l.q;
      }
    }
    const pastaTotal = {};
    for (const e of prep) if (e.r.steps.some(s => s.k === 'pasta'))
      for (const l of recipeLines(e.r, e.n, e.c, e.rice)) if (l.carb && lib.items[l.k].cat === 'Bread & grains') pastaTotal[e.r.name] = (pastaTotal[e.r.name] || 0) + l.q;
    const ovenGroups = {};
    for (const t of by('oven')) (ovenGroups[t.o || 400] = ovenGroups[t.o || 400] || []).push(t);
    const ovens = Object.entries(ovenGroups).sort((a, b) => b[0] - a[0]).map(([o, ts]) => ({ temp: +o, tasks: ts, minutes: Math.max(...ts.map(t => t.m)) }));
    const long = by('long'), simmer = by('simmer').sort((a, b) => b.m - a.m), stove = by('stove').sort((a, b) => b.m - a.m);
    const cold = by('cold'), pack = by('pack'), night = by('night'), riceNotes = by('rice'), pastaNotes = by('pasta');
    const handsOn = [...stove, ...cold, ...pack].reduce((a, t) => a + t.m, 0) + 5 * ovens.length + (riceBatches.plain || riceBatches.coconut ? 5 : 0) + 5 * riceBatches.special.length
      + simmer.reduce((a, t) => a + Math.min(10, t.m), 0) + (Object.keys(pastaTotal).length ? 5 : 0);
    const ovenTime = ovens.reduce((a, g) => a + g.minutes, 0);
    const longest = Math.max(0, ...long.map(t => t.m));
    const elapsed = Math.max(handsOn, ovenTime + 15, longest + 30) + 20;
    return { night, long, ovens, riceBatches, riceNotes, pastaTotal, pastaNotes, simmer, stove, cold, pack, fresh, handsOn, elapsed, empty: !prep.length };
  }

  // ---------- fridge vs freezer allocation
  function storagePlan(state, lib) {
    const st = state.settings, slots = st.mealsPerDay * st.fridgeDays;
    const mains = planEntries(state, lib).filter(e => !MAIN_FMTS_EXCLUDED.includes(e.r.fmt));
    const early = mains.filter(e => e.r.store === 'E'), frz = mains.filter(e => e.r.store === 'F'), fresh = mains.filter(e => e.r.store === 'C');
    let used = early.reduce((a, e) => a + e.n, 0);
    const fridge = [], freeze = [];
    for (const e of frz) {
      const toFridge = Math.max(0, Math.min(e.n, slots - used));
      used += toFridge;
      if (toFridge) fridge.push({ r: e.r, n: toFridge });
      if (e.n - toFridge) freeze.push({ r: e.r, n: e.n - toFridge });
    }
    const totalMain = mains.reduce((a, e) => a + e.n, 0);
    const earlyN = early.reduce((a, e) => a + e.n, 0);
    return { early: early.map(e => ({ r: e.r, n: e.n })), fridge, freeze, fresh: fresh.map(e => ({ r: e.r, n: e.n })),
      days: totalMain / st.mealsPerDay, warn: earlyN > slots + st.mealsPerDay ? `You've planned ${earlyN} early-week servings — more than you can eat in about ${st.fridgeDays + 1} days. Swap one for a freezer-friendly recipe.` : '' };
  }

  // ---------- sharing a plan between devices (no server)
  function encodePlan(plan) {
    const compact = Object.fromEntries(Object.entries(plan).map(([id, p]) => [id, [p.n, p.c, p.rice === 'coconut' ? 1 : 0]]));
    const json = JSON.stringify(compact);
    const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, 'utf8').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodePlan(str, lib) {
    try {
      const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
      const json = typeof atob === 'function' ? decodeURIComponent(escape(atob(b64))) : Buffer.from(b64, 'base64').toString('utf8');
      const o = JSON.parse(json), plan = {};
      for (const [id, a] of Object.entries(o)) if (Array.isArray(a)) plan[id] = { n: a[0], c: a[1], rice: a[2] ? 'coconut' : 'plain' };
      return normalize({ plan }, lib).plan;
    } catch (e) { return null; }
  }

  return { EPS, CARB_STEPS, CATS, STORE, KEEP, RICE, COCONUT, MAIN_FMTS_EXCLUDED, parseQty, toBase, parseLine, compile, fmtAmount, fmtLine, fmtBase, frac,
    defaultState, defaultSettings, normalize, migrateV1, recipeLines, planEntries, planLines, totals, usedBy, purchase, itemStatus, needs, buyList,
    markBought, setEnough, setHave, groupByCat, leftovers, newWeek, acceptCarry, perServing, planNutrition, targets, recommend, schedule, storagePlan,
    encodePlan, decodePlan };
});
