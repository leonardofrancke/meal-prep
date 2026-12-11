# Meal Prep

**Open the app: https://leonardofrancke.github.io/meal-prep/**

A free meal-prep planner that installs like an app: pick recipes, get one shopping list, follow a prep-day schedule.
No account, no server, no subscription. Your plan, pantry, shopping list, ratings and settings are stored only on
your own device; this repository holds just the code and recipes.

## Install

**iPhone**

1. Open the link above in **Safari**.
2. Tap **Share** (square with an arrow), scroll down, tap **Add to Home Screen**, then **Add**.
3. Use the Meal Prep icon from now on. It works offline. Don't use it from a Safari tab: the Home Screen app keeps
   its own data, and Safari tabs can lose data after 7 days without a visit.

**Mac**

- **Safari** (macOS Sonoma or later): open the link, then **File → Add to Dock**.
- **Chrome**: open the link, then click the install icon at the right end of the address bar
  (or ⋮ → **Cast, save, and share → Install page as app**).

Each installed copy (iPhone, Mac) keeps its own data. To move data between them, use **More → Back up** on one
device and **Restore** on the other. To send just this week's meals, use **Copy plan link**, send it to yourself,
then **Paste plan link** in the app on the other device.

## Weekly workflow

1. **Plan**: add recipes (or load a saved week), set servings, carb portion (½×–2×) and plain or coconut rice.
2. **Have**: tap **Have it** for what's already in the kitchen; **Some…** for a partial amount or to mark an item as
   always stocked.
3. **Buy**: real package counts by aisle. Checked items stay checked when the plan changes; if the need grows, only
   the extra appears.
4. **Cook**: the prep-day schedule (marinades the night before, oven grouped by temperature, one rice batch, then a
   fridge/freezer split).
5. **New week** (top right): clears the week and keeps favorites, ratings, saved weeks, staples and settings.

## Your data

Saved automatically on the device. The app also keeps two automatic copies (start of the last day you used it,
and just before the last app update), restorable from **More → Backup and other devices**. Back up to Files or
iCloud Drive now and then; the app reminds you after two weeks.

## Updating the app (for the maintainer)

1. Edit the files and commit them to `main`.
2. Bump the version number in **both** `sw.js` (`VERSION = PREFIX + '…'`) and `app.js` (`const VERSION = '…'`), e.g. 2.0.2 → 2.0.3.
3. Open the app: it shows **A new version is ready → Update**.

Updates never touch saved data, and the app saves a copy right before switching. Rules that keep it that way:

- Never reuse a recipe `id` for a different recipe. Removing or renaming a recipe or ingredient is safe: favorites,
  ratings, pantry and staples for it are parked, not deleted, and come back if the id or name returns.
- Don't rename the storage key (`mealprep-v2`) in `app.js`.
- Run the tests before committing.

## Editing recipes

`library.json` holds everything.

- `items`: one per ingredient. Base `unit`, aisle `cat`, nutrition `n` per base unit `[kcal, protein, carbs, fat, fiber]`,
  purchase rule `buy` (`pk` = base units per package, or `loose` = rounding step), optional `conv` for other units
  (e.g. `"tbsp": 0.5` on Lime: 1 tbsp juice is half a lime), `keep` = leftover guidance class, `staple: true` for
  pantry basics.
- `recipes`: `store` is `F` (freezer-friendly), `E` (early-week, eat within ~3 days) or `C` (cook fresh). Ingredient
  lines are `"<qty> <unit> <Ingredient name> | note"`; components with `"carb": true` scale with the carb control.
  Step kinds (`night`, `long`, `oven` + `o` temperature, `rice`, `pasta`, `stove`, `simmer`, `cold`, `pack`, `fresh`)
  drive the prep-day schedule.

## Tests

- `node --test tests/core.test.js`: parsing, units, scaling, package rounding, pantry and shopping state, weekly
  reset, leftovers, schedule, nutrition, data validation, and data preservation across library changes.
- `python3 -m http.server 8765`, then `python3 tests/e2e.py`: every tab in a phone-sized Chrome, persistence,
  backup/restore, plan links, offline mode, automatic copies and basic mobile usability.
- `python3 tests/update_test.py`: a new version shows Update, keeps all data, and removes only this app's old cache.

The typeface is Atkinson Hyperlegible Next (SIL Open Font License, `fonts/OFL.txt`), bundled so the app works offline.

Nutrition numbers are estimates from typical ingredient values (±10–20%). Targets are adjustable starting points
based on the ACSM / Academy of Nutrition and Dietetics / Dietitians of Canada position stand; not medical advice.
