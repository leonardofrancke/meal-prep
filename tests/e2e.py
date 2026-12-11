"""End-to-end test in a mobile-sized Chrome. Run from the app folder:
   python3 -m http.server 8765 &   then   python3 tests/e2e.py
Checks flows, persistence, the reset bug, backups, plan links, offline mode, v1 migration and basic mobile usability.
Screenshots go to tests/shots/."""
import json, os, re, sys
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE", "http://localhost:8765/")
SHOTS = os.path.join(os.path.dirname(__file__), "shots")
os.makedirs(SHOTS, exist_ok=True)
results, errors = [], []

def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (f" — {detail}" if detail and not cond else ""))

def new_ctx(browser, **kw):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
                              accept_downloads=True, **kw)
    return ctx

def watch(page, label):
    page.on("console", lambda m: errors.append(f"[{label}] console {m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"[{label}] pageerror: {e}"))
    page.on("dialog", lambda d: d.accept(page._prompt_answer if d.type == "prompt" and hasattr(page, "_prompt_answer") else None))

def tab(page, name):
    page.click(f"nav.tabs button[data-tab={name}]")

def open_section(page, label, probe):
    if not page.locator(probe).first.is_visible():
        page.click(f"summary:has-text('{label}')")

def shot(page, name):
    page.screenshot(path=os.path.join(SHOTS, name + ".png"), full_page=False)

def usability(page, label):
    over = page.evaluate("document.scrollingElement.scrollWidth - window.innerWidth")
    check(f"{label}: no horizontal scrolling", over <= 1, f"overflow {over}px")
    small = page.evaluate("""() => [...document.querySelectorAll('main button, main input, main select, nav button, dialog button')]
      .filter(e => e.offsetParent && !e.closest('[hidden]')).map(e => { const r = e.getBoundingClientRect(); return {t: (e.textContent||e.ariaLabel||e.type||'').trim().slice(0,20), h: r.height, w: r.width, type: e.type}; })
      .filter(x => x.type !== 'checkbox' && (x.h < 34 || x.w < 30))""")
    check(f"{label}: tap targets ≥ 34 px", not small, str(small[:5]))
    fonts = page.evaluate("[...document.querySelectorAll('input:not([type=checkbox]),select,textarea')].filter(e=>e.offsetParent).map(e=>parseFloat(getComputedStyle(e).fontSize)).filter(s=>s<16)")
    check(f"{label}: inputs ≥ 16 px (no iOS zoom)", not fonts, str(fonts))
    unlabeled = page.evaluate("""() => [...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.textContent.trim() && !b.getAttribute('aria-label')).length""")
    check(f"{label}: every icon button has a label", unlabeled == 0, str(unlabeled))

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = new_ctx(browser)
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE.rstrip("/"))
    page = ctx.new_page(); watch(page, "main")
    page.goto(BASE)
    expect(page.locator("text=Pick this week’s meals")).to_be_visible()
    page.wait_for_function("document.querySelectorAll('.recipe').length > 40")
    check("loads 46 recipes", page.locator("#list .recipe").count() == 46, str(page.locator("#list .recipe").count()))
    shot(page, "01-plan-empty"); usability(page, "Plan (empty)")

    # presets and plan
    page.click("button[data-act=load-preset][data-i='0']")
    expect(page.locator("#subtitle")).to_contain_text("15 meals")
    check("preset loads the original 15 bowls", "15 meals" in page.inner_text("#subtitle"))
    page.fill("#search", "lemongrass")
    check("search filters by name/ingredient", page.locator("#list .recipe").count() == 1)
    page.fill("#search", "")
    page.click("button[data-act=filter-store][data-v=sel]")
    check("'This week' filter", page.locator("#list .recipe").count() == 3)
    page.click("button[data-act=inc][data-id=r1]")
    page.select_option("select[data-act=carb-sel][data-id=r1]", "1.5")
    page.select_option("select[data-act=rice-sel][data-id=r2]", "coconut")
    page.click("button.rname[data-id=r1]"); page.click("dialog button[data-act=fav][data-id=r1]"); page.click("dialog button[data-act=close-sheet]")
    st = page.evaluate("window.__mealprep.state")
    check("servings, carb portion, rice style and favorite saved", st["plan"]["r1"] == {"n": 6, "c": 1.5, "rice": "plain"} and st["plan"]["r2"]["rice"] == "coconut" and st["fav"].get("r1") == 1, json.dumps(st["plan"]))
    shot(page, "02-plan-selected"); usability(page, "Plan (selected)")

    # recipe sheet
    page.click("button.rname[data-id=r1]")
    sheet = page.locator("dialog#sheet")
    expect(sheet).to_be_visible()
    txt = sheet.inner_text()
    check("sheet scales rice to 6 servings × 1½ carbs (4½ cups)", re.search(r"4½ cups\s+Jasmine rice", txt) is not None)
    check("sheet scales chicken to 2.7 lb (2¾ lb shown)", "2¾ lb" in txt)
    check("sheet lists marinade, crema and garnish components", all(s in txt for s in ["Chipotle marinade", "Chipotle crema", "Add after reheating"]))
    page.click("dialog .stars button[data-v='5']")
    page.fill("dialog textarea[data-note=r1]", "more chipotle"); page.locator("dialog textarea").blur()
    shot(page, "03-recipe-sheet"); usability(page, "Recipe sheet")
    page.click("dialog button[data-act=close-sheet]")
    st = page.evaluate("window.__mealprep.state")
    check("rating and note saved", st["rate"].get("r1") == {"s": 5, "note": "more chipotle"})

    # have
    tab(page, "have")
    page.click("button[data-act=enough][data-k='Cumin']")
    page.click("button[data-act=have-more][data-k='Black beans (canned)']")
    page.fill("input[data-have='Black beans (canned)']", "15"); page.press("input[data-have='Black beans (canned)']", "Enter"); page.locator("input[data-have='Black beans (canned)']").blur()
    page.wait_for_timeout(200)
    st = page.evaluate("window.__mealprep.state")
    check("pantry: enough + partial quantity", st["pantry"].get("Cumin", {}).get("e") == 1 and st["pantry"].get("Black beans (canned)") == {"h": 15}, json.dumps(st["pantry"]))
    shot(page, "04-have"); usability(page, "Have")

    # buy
    tab(page, "buy")
    body = page.inner_text("main")
    check("cumin excluded from list", "Cumin" not in body)
    beans = page.locator("label.item", has_text="Black beans").inner_text()
    check("partial pantry → buys the difference rounded to cans (36 − 15 oz → 2 cans)", "2 cans" in beans, beans)
    yog = page.locator("label.item", has_text="Greek yogurt").inner_text()
    check("Greek yogurt rounded to a 32 oz tub", "1 tub" in yog, yog)
    page.click("button[data-act=toggle-exact]")
    check("exact recipe amounts on request", "Recipes need" in page.inner_text("main"))
    page.locator("label.item", has_text="Lime").locator("input").check()
    page.locator("label.item", has_text="Chicken thighs").locator("input").check()
    shot(page, "05-buy"); usability(page, "Buy")
    page.fill("#extraInput", "paper towels"); page.click("button[data-act=extra-add]")
    check("extra item added", page.locator("label.item", has_text="paper towels").count() == 1)
    page.click("button[data-act=copy-list]")
    clip = page.evaluate("navigator.clipboard.readText()")
    check("copy list puts grouped purchase quantities on the clipboard", "Produce" in clip and "Greek yogurt: 1 tub" in clip and "paper towels" in clip, clip[:200])

    # THE BUG: change plan mid-shop
    tab(page, "plan")
    page.click("button[data-act=filter-store][data-v='']")
    page.click("button[data-act=add][data-id=r24]")
    tab(page, "buy")
    lime = page.locator("label.item", has_text="Lime").first.inner_text()
    chk = page.locator("label.item", has_text="Chicken thighs").locator("input").is_checked()
    check("REGRESSION: adding a recipe mid-shop keeps checked items", chk)
    check("REGRESSION: grown need shows only the extra amount", "Plan grew" in lime, lime)

    # persistence
    page.reload(); page.wait_for_selector("nav.tabs")
    tab(page, "buy")
    check("reload keeps bought items", page.locator("label.item", has_text="Chicken thighs").locator("input").is_checked())
    tab(page, "have")
    check("reload keeps pantry entries", page.locator("input[data-have='Black beans (canned)']").input_value() == "15")

    # cook
    tab(page, "cook")
    cook = page.inner_text("main")
    check("schedule merges plain rice (r1 4½ + r3 2½ = 7 cups)", "7 cups dry jasmine rice" in cook, re.findall(r".{0,30}dry jasmine rice.{0,40}", cook)[:2])
    check("coconut rice batch for bulgogi", "Coconut rice" in cook and "2½ cups dry rice" in cook)
    check("night-before marinades listed", "Night before" in cook)
    check("fridge/freezer allocation shown", "Freeze now" in cook)
    first = page.locator("main .task input").first; first.check()
    page.reload(); page.wait_for_selector("nav.tabs"); tab(page, "cook")
    check("prep ticks persist", page.locator("main .task input").first.is_checked())
    shot(page, "06-cook"); usability(page, "Cook")

    # more: settings, backup
    tab(page, "more")
    open_section(page, "Fuel targets", "input[data-set=wt]")
    page.fill("input[data-set=wt]", "200"); page.locator("input[data-set=wt]").blur(); page.wait_for_timeout(150)
    check("settings change recalculates targets (200 lb → 91 kg)", "91 kg" in page.inner_text("main"))
    shot(page, "07-more"); usability(page, "More")
    open_section(page, "Backup and other devices", "button[data-act=export]")
    with page.expect_download() as dl:
        page.click("button[data-act=export]")
    path = dl.value.path()
    backup = json.load(open(path))
    check("backup file contains the full state", backup.get("app") == "mealprep" and backup["state"]["plan"]["r1"]["n"] == 6 and backup["state"]["rate"]["r1"]["s"] == 5)
    open_section(page, "About", "button[data-act=wipe]")
    page.click("button[data-act=wipe]")
    check("erase clears data", page.evaluate("Object.keys(window.__mealprep.state.plan).length") == 0)
    open_section(page, "Backup and other devices", "button[data-act=restore]")
    with page.expect_file_chooser() as fc:
        page.click("button[data-act=restore]")
    fc.value.set_files(path); page.wait_for_timeout(300)
    st = page.evaluate("window.__mealprep.state")
    check("restore brings everything back", st["plan"]["r1"]["n"] == 6 and st["bought"].get("Lime", 0) > 0 and st["settings"]["wt"] == 200)

    # plan link to another "device"
    open_section(page, "Backup and other devices", "button[data-act=copy-link]")
    page.click("button[data-act=copy-link]")
    link = page.evaluate("navigator.clipboard.readText()")
    check("plan link generated", "#plan=" in link, link)
    ctx2 = new_ctx(browser); p2 = ctx2.new_page(); watch(p2, "device2")
    p2.goto(link); p2.wait_for_selector("nav.tabs"); p2.wait_for_timeout(300)
    st2 = p2.evaluate("window.__mealprep.state")
    check("plan link loads the week on another device", st2["plan"].get("r1", {}).get("c") == 1.5 and "r24" in st2["plan"] and not st2["bought"], json.dumps(st2["plan"]))
    ctx2.close()

    # offline
    page.goto(BASE); page.wait_for_selector("nav.tabs")
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null", timeout=10000) if page.evaluate("!!navigator.serviceWorker.controller") else (page.reload(), page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=10000))
    ctx.set_offline(True)
    page.reload(); page.wait_for_selector(".recipe", timeout=10000)
    check("works offline after first visit", page.locator("#list .recipe").count() == 46)
    tab(page, "buy")
    check("offline: shopping state still available", page.locator("label.item", has_text="Chicken thighs").locator("input").is_checked())
    ctx.set_offline(False)

    # finish shopping: check off everything left
    tab(page, "buy")
    for _ in range(3):
        keys = page.eval_on_selector_all("label.item input[data-act=buy]:not(:checked)", "els => els.map(e => e.dataset.k)")
        for k in keys:
            page.locator(f"input[data-act=buy][data-k=\"{k}\"]").check()
    check("all items checked off", page.locator("label.item input[data-act=buy]:not(:checked)").count() == 0)
    # new week
    page.click("#newWeekBtn")
    sheet = page.locator("dialog#sheet"); expect(sheet).to_be_visible()
    stxt = sheet.inner_text()
    check("new week shows leftover suggestions with safety guidance", "Leftover ingredients" in stxt and "Greek yogurt" in stxt and "pantry and freezer items" in stxt, stxt[:300])
    chicken_disabled = sheet.locator("label.item", has_text="Chicken thighs").count() == 0 or sheet.locator("label.item", has_text="Chicken thighs").locator("input").is_disabled()
    check("raw chicken leftovers can't be carried over", chicken_disabled)
    shot(page, "08-new-week")
    gy = sheet.locator("label.item", has_text="Greek yogurt").locator("input")
    if not gy.is_checked(): gy.check()
    page.click("button[data-act=new-week-confirm]")
    st = page.evaluate("window.__mealprep.state")
    check("new week clears plan/pantry/bought, keeps rating/favorite/staples/settings",
          not st["plan"] and not st["bought"] and not st["pantry"] and st["rate"]["r1"]["s"] == 5 and st["fav"]["r1"] == 1 and st["settings"]["wt"] == 200)
    tab(page, "have")
    check("carryover appears as a suggestion, not assumed", "Maybe left from last week" in page.inner_text("main") and not page.evaluate("Object.keys(window.__mealprep.state.pantry).length"))
    page.click("button[data-act=carry-yes][data-k='Greek yogurt']")
    check("confirming a leftover adds it as a partial quantity", page.evaluate("window.__mealprep.state.pantry['Greek yogurt'].h") > 0)

    # saved week
    tab(page, "plan")
    page.click("button[data-act=load-preset][data-i='1']")
    page._prompt_answer = "Freezer week"
    page.click("button[data-act=save-combo]")
    check("save this week as a combination", any(c["name"] == "Freezer week" for c in page.evaluate("window.__mealprep.state.combos")))
    check("recommendations shown for a non-empty plan", page.locator("text=Goes well with this week").count() == 1)

    # dark mode visuals
    page.emulate_media(color_scheme="dark"); tab(page, "plan"); shot(page, "09-plan-dark"); page.emulate_media(color_scheme="light")
    ctx.close()

    # backup files from the original planner restore into v2
    ctx3 = new_ctx(browser); p3 = ctx3.new_page(); watch(p3, "migrate")
    p3.goto(BASE); p3.wait_for_selector("nav.tabs")
    v1 = '{"version":1,"state":{"portions":{"r1":5,"r2":5,"r3":5},"pantry":{"Cumin":true},"staples":{"Salt":true},"bought":{},"coconut":true,"creatine":false}}'
    p3.set_input_files("#restoreFile", files=[{"name": "v1.json", "mimeType": "application/json", "buffer": v1.encode()}])
    p3.wait_for_function("Object.keys(window.__mealprep.state.plan).length === 3")
    st3 = p3.evaluate("window.__mealprep.state")
    check("restores a backup file from the original planner", st3["plan"].get("r2", {}).get("rice") == "coconut" and st3["staples"].get("Kosher salt") == 1)

    # pasting a plan link inside the app (Home Screen apps don't receive links opened from Messages)
    code = p3.evaluate("window.__mealprep.core.encodePlan({n1:{n:4,c:1,rice:'plain'}})")
    p3._prompt_answer = BASE + "#plan=" + code
    tab(p3, "more"); open_section(p3, "Backup and other devices", "button[data-act=paste-link]"); p3.click("button[data-act=paste-link]")
    p3.wait_for_function("window.__mealprep.state.plan.n1 && window.__mealprep.state.plan.n1.n === 4")
    check("paste plan link loads the week", list(p3.evaluate("window.__mealprep.state.plan").keys()) == ["n1"])

    # daily safety copy holds the data from before today's first change, and can be restored
    p3.evaluate("""() => { localStorage.setItem('mealprep-v2-prev-day', 'yesterday'); }""")
    before = p3.evaluate("localStorage.getItem('mealprep-v2')")
    tab(p3, "plan"); p3.click("button[data-act=clear-plan]")
    p3.wait_for_function("Object.keys(window.__mealprep.state.plan).length === 0")
    p3.wait_for_timeout(300)
    check("safety copy is the pre-change data", p3.evaluate("localStorage.getItem('mealprep-v2-prev')") == before)
    tab(p3, "more"); open_section(p3, "Backup and other devices", "button[data-act=restore-auto]")
    p3.click("button[data-act=restore-auto][data-k='mealprep-v2-prev']")
    p3.wait_for_function("window.__mealprep.state.plan.n1")
    check("undo to the safety copy brings the week back", True)
    ctx3.close()
    browser.close()

print("\nConsole/page errors:", errors or "none")
failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed or errors else 0)
