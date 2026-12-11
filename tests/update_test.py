"""Checks the deploy-update flow the way GitHub Pages serves it (app in a subfolder of a shared origin): a new
sw.js VERSION shows an Update banner; tapping it switches to the new files without losing data, keeps a pre-update
copy, removes only this app's old cache, and leaves other sites' caches alone. Serves a temporary copy, so the real
files are never modified."""
import os, re, shutil, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright

src = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
root = tempfile.mkdtemp(); tmp = os.path.join(root, "meal-prep"); os.mkdir(tmp)
for f in ["index.html", "app.js", "core.js", "library.json", "sw.js", "manifest.webmanifest"]:
    shutil.copy(os.path.join(src, f), tmp)
shutil.copytree(os.path.join(src, "icons"), os.path.join(tmp, "icons"))
shutil.copytree(os.path.join(src, "fonts"), os.path.join(tmp, "fonts"))
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8799"], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
URL = "http://localhost:8799/meal-prep/"
results = []
def check(name, cond): results.append(cond); print(("PASS " if cond else "FAIL ") + name)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = b.new_page()
        pg.on("dialog", lambda d: d.accept())
        pg.goto(URL); pg.wait_for_selector(".recipe")
        pg.wait_for_function("navigator.serviceWorker.controller !== null", timeout=10000)
        pg.evaluate("caches.open('other-site-v1')")
        pg.click("button[data-act=add][data-id=r9]")
        pg.evaluate("() => { const s = window.__mealprep.state; s.fav.r1 = 1; s.staples['Kosher salt'] = 1; s.settings.wt = 177; }")
        pg.click("button[data-act=add][data-id=r10]")   # triggers a save with the edits above
        pg.wait_for_timeout(300)
        # deploy a new version: new worker version and a visibly changed app file
        swp = os.path.join(tmp, "sw.js"); s = open(swp).read()
        open(swp, "w").write(re.sub(r"(VERSION = PREFIX \+ ')[\d.]+", r"\g<1>9.9.9", s))
        ap = os.path.join(tmp, "app.js"); s = open(ap).read()
        open(ap, "w").write(re.sub(r"const VERSION = '[\d.]+'", "const VERSION = '9.9.9'", s))
        # while typing, the app waits and offers an Update button instead of reloading under you
        pg.focus("#search")
        pg.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
        pg.wait_for_selector("button[data-act=update]", timeout=15000)
        check("busy: shows an Update button instead of reloading", True)
        # leaving the app (or not typing) applies it automatically
        with pg.expect_navigation(timeout=15000):
            pg.evaluate("document.activeElement.blur(); Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true}); document.dispatchEvent(new Event('visibilitychange'))")
        check("update installs itself when you leave the app", True)
        pg.wait_for_selector(".recipe", timeout=10000)
        check("confirms the update", pg.locator("#toast", has_text="Updated").count() == 1 or pg.wait_for_selector("#toast.show", timeout=3000) is not None)
        for i in range(20):
            if sorted(pg.evaluate("caches.keys()")) == ["mealprep-9.9.9", "other-site-v1"]: break
            pg.wait_for_timeout(500)
        st = pg.evaluate("window.__mealprep.state")
        check("plan, favorites, staples and settings kept across the update",
              "r9" in st["plan"] and "r10" in st["plan"] and st["fav"].get("r1") == 1 and st["staples"].get("Kosher salt") == 1 and st["settings"]["wt"] == 177)
        pre = pg.evaluate("JSON.parse(localStorage.getItem('mealprep-v2-preupdate') || 'null')")
        check("pre-update copy saved", bool(pre) and "r9" in pre["plan"])
        pg.click("nav.tabs button[data-tab=more]")
        check("new app files are served after the update", "version 9.9.9" in pg.content().lower())
        keys = sorted(pg.evaluate("caches.keys()"))
        check(f"only this app's old cache removed ({keys})", keys == ["mealprep-9.9.9", "other-site-v1"])
        b.close()
except Exception as e:
    print("FAIL", e); results.append(False)
finally:
    srv.terminate(); shutil.rmtree(root, ignore_errors=True)
sys.exit(0 if results and all(results) else 1)
