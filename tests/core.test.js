// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');
const lib = C.compile(JSON.parse(require('fs').readFileSync(__dirname + '/../library.json', 'utf8')));
const near = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
const st = (plan = {}) => { const s = C.defaultState(); for (const [id, n] of Object.entries(plan)) s.plan[id] = { n, c: 1, rice: 'plain' }; return s; };
const line = (r, k, comp) => r.comps.flatMap(c => c.parsed.map(p => ({ ...p, comp: c.name }))).filter(p => p.k === k && (!comp || p.comp === comp));

test('library: every line parses and every recipe is complete', () => {
  assert.deepEqual(lib.errors, []);
  const kinds = new Set(['night', 'long', 'oven', 'rice', 'pasta', 'stove', 'simmer', 'cold', 'pack', 'fresh']);
  for (const r of lib.recipes) {
    assert.ok(['F', 'E', 'C'].includes(r.store), r.id + ' store');
    assert.ok(r.steps.length >= 1 && r.comps.length >= 1, r.id + ' steps/comps');
    for (const s of r.steps) {
      assert.ok(kinds.has(s.k), r.id + ' kind ' + s.k);
      assert.ok(s.t.length > 20, r.id + ' step text too short');
      if (s.k === 'oven' || s.k === 'long' && /325|°F/.test(s.t)) assert.ok(s.o > 0 || s.k === 'long', r.id + ' oven temp');
    }
    if (r.store === 'C') assert.ok(r.steps.every(s => s.k === 'fresh' || s.k === 'cold' || s.k === 'pack'), r.id + ' cook-fresh steps');
    if (!C.MAIN_FMTS_EXCLUDED.includes(r.fmt)) assert.ok(r.comps.some(c => c.carb), r.id + ' main has adjustable carb');
    assert.ok(r.keep && r.reheat, r.id + ' storage + reheat guidance');
  }
  const ids = lib.recipes.map(r => r.id); assert.equal(new Set(ids).size, ids.length);
  assert.ok(lib.recipes.length >= 40, 'substantial variety');
});

test('library: items have aisle, nutrition, carryover class and purchase rule', () => {
  const used = new Set(lib.recipes.flatMap(r => r.comps.flatMap(c => c.parsed.map(p => p.k))));
  for (const [k, it] of Object.entries(lib.items)) {
    assert.ok(C.CATS.includes(it.cat), k + ' cat');
    assert.equal(it.n.length, 5, k + ' nutrition');
    assert.ok(C.KEEP[it.keep], k + ' keep');
    assert.ok(it.buy || it.unit === 'each', k + ' purchase rule');
    if (k !== 'Creatine monohydrate') assert.ok(used.has(k), 'unused item ' + k);
  }
});

test('unit conversions', () => {
  const I = lib.items;
  near(C.toBase(3, 'tbsp', I['Greek yogurt']), 3 / 16, 1e-9);
  near(C.toBase(2, 'cup', I['Fresh ginger']), 32, 1e-9);
  near(C.toBase(3.5, 'tbsp', I['Lemon']), 3.5 / 3, 1e-9, 'lemon juice → lemons');
  near(C.toBase(2, 'tbsp', I['Lime']), 1, 1e-9, '1 lime ≈ 2 tbsp juice');
  near(C.toBase(1, 'can', I['Black beans (canned)']), 15, 1e-9);
  near(C.toBase(2, 'pepper', I['Chipotles in adobo']), 0.8, 1e-9);
  near(C.toBase(8, 'oz', I['Chicken thighs']), 0.5, 1e-9);
  near(C.toBase(1, 'tbsp', I['Garlic']), 3, 1e-9);
  assert.throws(() => C.toBase(1, 'cup', I['Chicken thighs']));
  assert.throws(() => C.parseLine('1 cup Unicorn', I));
  assert.equal(C.parseQty('1 1/2'), 1.5); assert.equal(C.parseQty('1/3'), 1 / 3);
});

test('display formatting is kitchen-friendly', () => {
  const cases = [[6.333, 'tbsp', '⅓ cup + 1 tbsp'], [0.1875, 'cup', '3 tbsp'], [0.0625, 'cup', '1 tbsp'], [4.5, 'tsp', '1½ tbsp'],
    [0.5, 'tsp', '½ tsp'], [17, 'clove', '17 cloves'], [1, 'clove', '1 clove'], [2.25, 'lb', '2¼ lb'], [26, 'oz', '26 oz'], [2.5, 'cup', '2½ cups'],
    [0.02, 'tsp', 'pinch'], [3, 'g', '3 g'], [1.25, 'each', '1¼']];
  for (const [q, u, s] of cases) assert.equal(C.fmtAmount(q, u), s, `${q} ${u}`);
});

test('scaling: servings scale everything; carb portion scales only the carb component', () => {
  const r = lib.byId.r1;
  const at = (n, c) => C.recipeLines(r, n, c, 'plain');
  const q = (ls, k, comp) => ls.filter(l => l.k === k && (!comp || l.comp === comp)).reduce((a, l) => a + l.q, 0);
  near(q(at(10, 1), 'Chicken thighs'), 4.5);
  near(q(at(5, 1.5), 'Chicken thighs'), 2.25, 1e-9, 'protein unchanged by carb dial');
  near(q(at(5, 1.5), C.RICE), 3.75);
  near(q(at(5, 1.5), 'Lime', 'Cilantro-lime rice'), 3, 1e-9, 'rice seasoning scales with rice');
  near(q(at(5, 1.5), 'Lime', 'Chipotle crema'), 1, 1e-9, 'crema lime does not');
  near(q(at(1, 1), C.RICE), 0.5, 1e-9, '1× = ½ cup dry per serving');
});

test('coconut rice option adds coconut milk and lime only on eligible rice recipes', () => {
  const ls = C.recipeLines(lib.byId.r2, 5, 1, 'coconut');
  near(ls.filter(l => l.k === C.COCONUT).reduce((a, l) => a + l.q, 0), 2.5 * 6.75);
  const s = st({ r3: 5 }); s.plan.r3.rice = 'coconut';
  assert.equal(C.normalize(s, lib).plan.r3.rice, 'plain', 'Greek bowl not coconut-eligible');
  assert.equal(C.recipeLines(lib.byId.r3, 5, 1, 'coconut').filter(l => l.k === C.COCONUT).length, 0);
});

test('consolidation across recipes and the original 15-bowl week', () => {
  const s = st({ r1: 5, r2: 5, r3: 5 });
  const t = C.totals(s, lib);
  near(t['Chicken thighs'], 4.5); near(t['Ground beef'], 2.5); near(t[C.RICE], 7.5);
  near(t['Garlic'], 5 + 5 + 5 + 2, 1e-9);
  assert.ok(t['Lemon'] > 3.7 && t['Lemon'] < 4.5, 'lemons now counted from juice amounts: ' + t['Lemon']);
  const rows = C.buyList(s, lib); const find = k => rows.find(r => r.k === k);
  assert.equal(find('Lemon').buy.text, '4');
  assert.equal(find('Black beans (canned)').buy.text, '2 cans');
  assert.equal(find('Greek yogurt').buy.text, '1 tub', '≈3.3 cups → one 32 oz tub');
  assert.equal(find('Chicken thighs').buy.text, '4½ lb');
});

test('purchase rounding distinguishes exact need from what you buy', () => {
  const I = lib.items;
  assert.equal(C.purchase(I['Black beans (canned)'], 30).n, 2);
  assert.equal(C.purchase(I['Black beans (canned)'], 30.5).n, 2, 'within 4% tolerance');
  assert.equal(C.purchase(I['Black beans (canned)'], 31).n, 3);
  near(C.purchase(I['Chicken thighs'], 2.3).total, 2.5);
  assert.equal(C.purchase(I['Lemon'], 3.8).n, 4);
  assert.equal(C.purchase(I['Garlic'], 17).text, '2 heads');
  assert.equal(C.purchase(I['Cilantro'], 0.75).text, '1 bunch');
  assert.equal(C.purchase(I['Ground turkey'], 2).text, '2 packs');
  assert.equal(C.purchase(I['Lemon'], 0), null);
});

test('pantry: enough, partial quantities, staples, restocking', () => {
  const s = st({ r1: 5 });
  C.setEnough(s, lib, 'Cumin', true);
  C.setHave(s, 'Black beans (canned)', 15);
  s.staples['Kosher salt'] = 1;
  const rows = C.buyList(s, lib); const f = k => rows.find(r => r.k === k);
  assert.equal(f('Cumin'), undefined);
  assert.equal(f('Kosher salt'), undefined);
  near(f('Black beans (canned)').remaining, 15); assert.equal(f('Black beans (canned)').buy.text, '1 can');
  C.setHave(s, 'Black beans (canned)', 40);
  assert.equal(C.buyList(s, lib).find(r => r.k === 'Black beans (canned)'), undefined, 'have more than needed');
  s.out['Kosher salt'] = 1;
  assert.equal(C.buyList(s, lib).find(r => r.k === 'Kosher salt').buy.text, '1 box', 'out-of-stock staple is restocked');
  s.out['Bay leaves'] = 1;
  assert.ok(C.buyList(s, lib).find(r => r.k === 'Bay leaves'), 'restock even if no recipe needs it');
});

test('BUG FIX: changing the plan keeps bought and pantry state', () => {
  const s = st({ r1: 5 });
  C.markBought(s, lib, 'Black beans (canned)', true);
  C.markBought(s, lib, 'Lime', true);
  C.setEnough(s, lib, 'Cumin', true);
  s.plan.r24 = { n: 5, c: 1, rice: 'plain' };          // add a recipe mid-shop
  s.plan.r1.n = 6;                                      // and bump servings
  assert.equal(s.bought['Lime'] > 0, true);
  assert.ok(s.pantry['Cumin'].e);
  const lime = C.buyList(s, lib).find(r => r.k === 'Lime');
  assert.ok(lime.partial && !lime.done, 'shows only the extra limes still needed');
  assert.equal(lime.buy.n, Math.ceil(lime.left - 0.04));
  const beans = C.buyList(s, lib).find(r => r.k === 'Black beans (canned)');
  assert.ok(beans.partial && beans.buy.text === '1 can', 'bought 2 cans; 6 servings need 36 oz → 1 more can');
  const cumin = C.needs(s, lib).find(r => r.k === 'Cumin');
  assert.ok(cumin.recheck, 'enough-check flags that the need went up');
  delete s.plan.r24; s.plan.r1.n = 3;
  assert.ok(C.buyList(s, lib).find(r => r.k === 'Lime').done, 'shrinking the plan keeps items checked off');
});

test('weekly reset keeps library data, clears the week, carries only what you choose', () => {
  const s = st({ r1: 5 });
  s.staples['Olive oil'] = 1; s.fav.r1 = 1; s.rate.r1 = { s: 5, note: 'more chipotle' };
  s.combos.push({ name: 'Taco week', plan: { r1: { n: 5, c: 1, rice: 'plain' } }, created: 1 });
  s.settings.wt = 195; s.extras.push({ t: 'paper towels', d: false });
  C.markBought(s, lib, 'Black beans (canned)', true);   // 30 oz bought, 30 needed → no leftover
  C.markBought(s, lib, 'Greek yogurt', true);            // 4 cups bought, 1 needed
  C.markBought(s, lib, 'Chicken thighs', true);          // 2.25 lb bought exactly
  s.plan.r1.n = 4;                                       // made fewer servings than bought for
  const lo = C.leftovers(s, lib); const y = lo.find(l => l.k === 'Greek yogurt'); const ch = lo.find(l => l.k === 'Chicken thighs');
  near(y.q, 4 - 0.8, 1e-9); assert.ok(y.suggest);
  assert.ok(ch && ch.suggest === false, 'raw chicken: freeze, do not carry');
  const n = C.newWeek(s, ['Greek yogurt'], lib);
  assert.deepEqual(n.plan, {}); assert.deepEqual(n.bought, {}); assert.deepEqual(n.pantry, {}); assert.deepEqual(n.extras, []);
  assert.ok(n.staples['Olive oil'] && n.fav.r1 && n.rate.r1.s === 5 && n.combos.length === 1 && n.settings.wt === 195);
  assert.deepEqual(Object.keys(n.carry), ['Greek yogurt']);
  C.acceptCarry(n, 'Greek yogurt');
  near(n.pantry['Greek yogurt'].h, 3.2, 1e-9); assert.equal(n.carry['Greek yogurt'], undefined);
});

test('recommendations favor ingredient overlap and leftovers, never already-selected recipes', () => {
  const s = st({ r1: 5 });
  const rec = C.recommend(s, lib, 5);
  assert.equal(rec.length, 5);
  assert.ok(rec.every(x => x.r.id !== 'r1'));
  assert.ok(rec[0].shared.length >= 3, 'top pick shares ingredients');
  s.fav[rec[4].r.id] = 1; s.rate[rec[4].r.id] = { s: 5, note: '' };
  assert.ok(C.recommend(s, lib, 5).findIndex(x => x.r.id === rec[4].r.id) < 4, 'favorites and ratings boost');
  assert.deepEqual(C.recommend(st(), lib), []);
});

test('batch schedule merges rice, groups oven temps and includes every step once', () => {
  const s = st({ r1: 5, r2: 5, r3: 5, r9: 4, r13: 4 });
  s.plan.r2.rice = 'coconut';
  const sc = C.schedule(s, lib);
  near(sc.riceBatches.plain, 2.5 + 2.5 + 2); near(sc.riceBatches.coconut, 2.5);
  assert.deepEqual(sc.night.map(t => t.r.id).sort(), ['r1', 'r3']);
  assert.deepEqual(sc.ovens.map(o => o.temp), [425]);
  assert.deepEqual(sc.fresh.map(e => e.r.id), ['r13'], 'cook-fresh recipe kept out of prep day');
  const prepSteps = ['r1', 'r2', 'r3', 'r9'].reduce((a, id) => a + lib.byId[id].steps.length, 0);
  const counted = sc.night.length + sc.long.length + sc.ovens.reduce((a, o) => a + o.tasks.length, 0) + sc.riceNotes.length + sc.pastaNotes.length
    + sc.simmer.length + sc.stove.length + sc.cold.length + sc.pack.length;
  assert.equal(counted, prepSteps);
  assert.ok(sc.handsOn > 60 && sc.elapsed >= sc.handsOn);
  const two = C.schedule(st({ r7: 8, n2: 6 }), lib);
  assert.deepEqual(two.ovens.map(o => o.temp), [375]); assert.equal(two.long[0].o, 325);
  near(C.schedule(st({ r27: 5 }), lib).riceBatches.special[0].cups, 2.5, 1e-9, 'rice & peas cooked separately');
  near(Object.values(C.schedule(st({ r19: 4, r20: 6 }), lib).pastaTotal).reduce((a, b) => a + b, 0), 40);
});

test('fridge/freezer plan matches the original guide for 15 bowls', () => {
  const p = C.storagePlan(st({ r1: 5, r2: 5, r3: 5 }), lib);
  assert.equal(p.fridge.reduce((a, x) => a + x.n, 0), 6);
  assert.equal(p.freeze.reduce((a, x) => a + x.n, 0), 9);
  near(p.days, 7.5);
  const e = C.storagePlan(st({ r10: 4, r1: 5 }), lib);
  assert.equal(e.early[0].n, 4); assert.equal(e.fridge[0].n, 2, 'early-week meals fill the fridge first');
  assert.ok(C.storagePlan(st({ r8: 4, r31: 4, r21: 4 }), lib).warn);
});

test('nutrition estimates respond to carb portions, not protein', () => {
  const a = C.perServing(lib.byId.r1, 1, 'plain', lib), b = C.perServing(lib.byId.r1, 1.5, 'plain', lib);
  assert.ok(a.kcal > 700 && a.kcal < 1300 && a.p > 50 && a.c > 90, JSON.stringify(a));
  near(b.p - a.p, 0.25 * 13 * 1.0, 1.0, 'only rice protein added');
  near(b.c - a.c, 0.25 * 148, 1.5);
  const t = C.targets(C.defaultSettings());
  assert.equal(t.kg, 86); assert.deepEqual(t.carbP, [431, 603]); assert.deepEqual(t.prot, [103, 172]);
  const pn = C.planNutrition(st({ r1: 5, r2: 5, r3: 5, r36: 7 }), lib);
  assert.ok(pn.perDay.c > 200 && pn.perDay.c < 450, 'per-day carbs from prep ' + pn.perDay.c);
});

test('normalize rejects malformed or hostile data', () => {
  const bad = { plan: { r1: { n: 'x' }, r2: { n: 999 }, r3: { n: 3, c: 7 }, zz: { n: 2 }, __proto__: { n: 1 } }, pantry: { Lime: { h: -4 }, Lemon: { e: 1, q: 'abc' }, Nope: { h: 1 } },
    bought: { Lime: 'NaN', Lemon: 2 }, extras: [{ t: '<img onerror=x>' }, 5, { t: '' }], rate: { r1: { s: 99 }, r2: { s: 4, note: 'ok' } }, settings: { wt: -5, kcal: [5, 1] }, combos: 'x' };
  const n = C.normalize(bad, lib);
  assert.deepEqual(Object.keys(n.plan), ['r3']); assert.equal(n.plan.r3.c, 1);
  assert.deepEqual(n.pantry, { Lemon: { e: 1, q: null } }); assert.deepEqual(n.bought, { Lemon: 2 });
  assert.equal(n.extras.length, 1); assert.equal(n.rate.r1, undefined); assert.equal(n.rate.r2.s, 4);
  assert.equal(n.settings.wt, 80); assert.deepEqual(n.settings.kcal, [3400, 4000]);
  const empty = C.normalize(null, lib); assert.deepEqual(empty.plan, {}); assert.deepEqual(empty.settings, C.defaultSettings());
  const s = st({ r1: 5 }); s.fav.r1 = 1;
  assert.deepEqual(C.normalize(JSON.parse(JSON.stringify(s)), lib).plan, s.plan, 'backup round trip');
});

test('migrates saved data from the original planner', () => {
  const v1 = { portions: { r1: 5, r2: 5, r34: 4, r33: 5 }, pantry: { Cumin: true, 'Black beans (canned)': 15, Potatoes: 20, Salt: true },
    staples: { 'High-heat oil': true, Salt: true }, bought: { Lime: true }, coconut: true, creatine: true };
  const s = C.migrateV1(v1, lib);
  assert.equal(s.plan.r2.rice, 'coconut'); assert.equal(s.plan.r33.n, 9); assert.ok(s.creatine);
  assert.ok(s.pantry.Cumin.e && s.pantry.Cumin.q === null); assert.equal(s.pantry['Black beans (canned)'].h, 15);
  assert.equal(s.pantry.Potatoes, undefined, 'unit changed (oz → lb): dropped rather than misread');
  assert.ok(s.staples['Neutral oil'] && s.staples['Kosher salt']);
  assert.equal(C.needs(s, lib).find(r => r.k === 'Cumin').recheck, false);
});

test('plan links round-trip without a server', () => {
  const plan = { r1: { n: 5, c: 1.5, rice: 'coconut' }, r24: { n: 4, c: 1, rice: 'plain' } };
  const enc = C.encodePlan(plan);
  assert.match(enc, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(C.decodePlan(enc, lib), plan);
  assert.equal(C.decodePlan('%%%bad', lib), null);
});

test('creatine is optional, per smoothie serving, and never a weekly grocery line by default', () => {
  const s = st({ r36: 7 });
  assert.equal(C.totals(s, lib)['Creatine monohydrate'], undefined);
  s.creatine = true; near(C.totals(s, lib)['Creatine monohydrate'], 21);
  s.staples['Creatine monohydrate'] = 1;
  assert.equal(C.buyList(s, lib).find(r => r.k === 'Creatine monohydrate'), undefined);
});

test('future library edits never lose saved favorites, ratings, pantry, staples or saved weeks', () => {
  // A later library without recipe r1 and the item "Cumin" (as if renamed or removed)
  const byId = { ...lib.byId }; delete byId.r1;
  const items = { ...lib.items }; delete items['Cumin'];
  const lib2 = { ...lib, byId, items, recipes: lib.recipes.filter(r => r.id !== 'r1') };
  const s = st({ r1: 5, r2: 5 });
  s.fav = { r1: 1, r2: 1 }; s.rate = { r1: { s: 5, note: 'best' } };
  s.pantry = { Cumin: { e: 1, q: null } }; s.staples = { Cumin: 1, 'Kosher salt': 1 };
  s.combos = [{ name: 'Usual', plan: { r1: { n: 5, c: 1, rice: 'plain' }, r2: { n: 5, c: 1, rice: 'plain' } }, created: 1 }];
  s.settings.wt = 175;
  const a = C.normalize(JSON.parse(JSON.stringify(s)), lib2);
  assert.equal(a.fav.r1, undefined); assert.equal(a.fav.r2, 1);
  assert.equal(a.orphans.fav.r1, 1); assert.equal(a.orphans.rate.r1.note, 'best');
  assert.equal(a.orphans.staples.Cumin, 1); assert.equal(a.staples['Kosher salt'], 1);
  assert.equal(a.combos.length, 0); assert.equal(a.orphans.combos.length, 1);
  assert.equal(a.settings.wt, 175);
  // Round-trip through storage under the smaller library, then the item and recipe come back
  const b = C.normalize(JSON.parse(JSON.stringify(C.normalize(JSON.parse(JSON.stringify(a)), lib2))), lib);
  assert.equal(b.fav.r1, 1); assert.equal(b.rate.r1.s, 5); assert.equal(b.plan.r1.n, 5);
  assert.deepEqual(b.pantry.Cumin, { e: 1, q: null }); assert.equal(b.staples.Cumin, 1);
  assert.equal(b.combos.length, 1); assert.equal(b.combos[0].name, 'Usual');
  assert.deepEqual(b.orphans, {});
});

test('every recipe at every serving count and carb portion shows real amounts (never 0, NaN or doubled numbers)', () => {
  for (const r of lib.recipes) for (const carb of C.CARB_STEPS) for (const n of [1, 2, r.serv, 30]) {
    for (const rice of ['plain', 'coconut']) for (const l of C.recipeLines(r, n, carb, rice)) {
      const t = C.fmtLine(l.line, l.scale, lib.items);
      assert.ok(!/NaN|undefined|Infinity|^0\b|^$/.test(t.amt), `${r.id} ×${n} ${carb}: "${t.amt} ${t.name}"`);
    }
    const s = st(); s.plan[r.id] = { n, c: carb, rice: 'plain' };
    for (const [k, q] of Object.entries(C.totals(s, lib))) {
      const p = C.purchase(lib.items[k], q), f = C.fmtBase(q, lib.items[k]);
      assert.ok(!/^0\b|NaN/.test(f) && !/^\d+ \d/.test(p.text), `${r.id} ×${n}: ${k} "${p.text}" / "${f}"`);
    }
  }
  assert.equal(C.fmtAmount(0.1, 'each'), '⅛'); assert.equal(C.fmtAmount(0.06, 'tsp'), '⅛ tsp'); assert.equal(C.fmtAmount(0.05, 'oz'), '⅛ oz');
});
