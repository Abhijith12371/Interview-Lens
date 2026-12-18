"""Drive a REAL InterviewLens run in Chromium and record it (Playwright).
Usage: python video/record.py http://localhost:3002
Writes video/build/raw.webm, video/build/marks.json (scene start times), video/build/report.md
"""
import json, sys, time, pathlib, shutil
from playwright.sync_api import sync_playwright
from _browser import chromium_path

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
OUT = pathlib.Path(__file__).parent / "build"
OUT.mkdir(exist_ok=True)
W, H = 1920, 1080
NARR = {m["name"]: m["duration"] for m in json.loads((OUT / "narration.json").read_text(encoding="utf8"))}

CURSOR_JS = r"""
(() => {
  const add = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div');
    c.id = '__cur';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2 L4 20 L9 15 L12.5 22 L15.5 20.6 L12 13.8 L19 13.8 Z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
    Object.assign(c.style, {position:'fixed', left:'-50px', top:'-50px', zIndex:2147483647, pointerEvents:'none', transition:'transform .08s'});
    document.body.appendChild(c);
    addEventListener('mousemove', e => { c.style.left = e.clientX - 3 + 'px'; c.style.top = e.clientY - 2 + 'px'; }, true);
    addEventListener('mousedown', e => {
      c.style.transform = 'scale(.85)';
      const r = document.createElement('div');
      Object.assign(r.style, {position:'fixed', left: e.clientX - 18 + 'px', top: e.clientY - 18 + 'px', width:'36px', height:'36px', borderRadius:'50%',
        border:'3px solid #2f5bea', zIndex:2147483646, pointerEvents:'none', transition:'all .45s ease-out', opacity:'0.9'});
      document.body.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = 'scale(1.8)'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 500);
    }, true);
    addEventListener('mouseup', () => { c.style.transform = 'scale(1)'; }, true);
  };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
})();
"""

# Enlarge the app 1.5x for a sharp, readable 1080p recording. The fake cursor is excluded from the zoom.
ZOOM_JS = r"""
(() => {
  const add = () => {
    const st = document.createElement('style');
    st.textContent = 'body > *:not(#__cur){zoom:1.5}';
    document.head.appendChild(st);
  };
  if (document.head) add(); else addEventListener('DOMContentLoaded', add);
})();
"""

marks = {}
pos = [W / 2, H / 2]


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=chromium_path())
        ctx = browser.new_context(viewport={"width": W, "height": H}, record_video_dir=str(OUT / "rec"),
                                  record_video_size={"width": 1920, "height": 1080}, accept_downloads=True)
        ctx.add_init_script(CURSOR_JS)
        ctx.add_init_script(ZOOM_JS)
        page = ctx.new_page()
        t0 = time.time()
        mark = lambda name: marks.__setitem__(name, round(time.time() - t0, 2)) or print(f"[{marks[name]:7.1f}s] {name}")

        def move(x, y, steps=22):
            page.mouse.move(x, y, steps=steps); pos[0], pos[1] = x, y

        def to(loc, dx=0.5, dy=0.5, steps=22):
            loc.scroll_into_view_if_needed()
            b = loc.bounding_box()
            move(b["x"] + b["width"] * dx, b["y"] + b["height"] * dy, steps)
            return b

        def click(loc, pause=0.25):
            to(loc); time.sleep(pause); page.mouse.down(); page.mouse.up(); time.sleep(0.3)

        def scroll(px, steps=12, dt=0.06):
            for _ in range(steps):
                page.mouse.wheel(0, px / steps); time.sleep(dt)

        def fill_until(t_end):
            while time.time() < t_end: time.sleep(0.05)

        # ---------------------------------------------------------------- input
        page.goto(BASE); page.wait_for_load_state("networkidle"); time.sleep(1.0)
        mark("input"); s = time.time()
        to(page.locator("#modelBadge"), steps=30); time.sleep(1.2)
        click(page.locator("#loadSample")); time.sleep(0.8)
        to(page.locator("#hypothesis"), 0.3, 0.5); time.sleep(2.0)
        to(page.locator("#notes"), 0.5, 0.4)
        for _ in range(6):
            page.locator("#notes").evaluate("el => el.scrollBy({top: 180, behavior: 'smooth'})"); time.sleep(0.6)
        to(page.locator("#ivCount")); time.sleep(1.2)
        to(page.locator("#redact"), 0.02, 0.5); time.sleep(2.5)
        fill_until(s + NARR["input"] - 0.4)
        click(page.locator("#runExtract"), pause=0.3)

        # ---------------------------------------------------------------- extraction (real model time)
        mark("extract"); t_ex = time.time()
        page.locator("#step2").wait_for(state="visible", timeout=30 * 60 * 1000)
        extract_secs = round(time.time() - t_ex, 1)
        time.sleep(0.4)

        # ---------------------------------------------------------------- review overview
        mark("review"); s = time.time()
        page.mouse.wheel(0, -2000); time.sleep(0.3)
        to(page.locator(".checkpoint").first, 0.15, 0.5); time.sleep(2.5)
        first = page.locator(".card").first
        to(first.locator("blockquote")); time.sleep(1.5)
        to(first.locator(".v")); time.sleep(2.0)
        if page.locator("#flags .flagbox li").count():
            fl = page.locator("#flags .flagbox li").last
            to(fl, 0.4); time.sleep(3.0)
        fill_until(s + NARR["review"])

        # ---------------------------------------------------------------- review actions
        mark("actions"); s = time.time()
        insights = page.evaluate("S.insights.map(i => ({id:i.id, q:i.quote, s:i.verification.status, t:i.type, lab:i.interview_label}))")
        pick = lambda f: next((i for i in insights if f(i)), None)
        src = pick(lambda i: "Aisha" in i["lab"] and i["s"] == "verified") or pick(lambda i: i["s"] == "verified")
        if src:
            card = page.locator(f"#card-{src['id']}")
            click(card.locator(".src")); time.sleep(0.3)
            mk = page.locator(f"#card-{src['id']} mark")
            if mk.count(): to(mk, 0.5, 0.5); time.sleep(2.2)
            click(page.locator(f"#card-{src['id']} .src")); time.sleep(0.3)
        bad = pick(lambda i: i["s"] not in ("verified",))
        if bad:
            card = page.locator(f"#card-{bad['id']}")
            to(card.locator(".v")); time.sleep(1.2)
            to(card.locator(".app")); time.sleep(1.0)          # Approve is disabled for unverified quotes
            if card.locator(".chk").count():
                to(card.locator(".chk"), 0.5, 0.5); time.sleep(1.0)
            click(page.locator(f"#card-{bad['id']} .rej")); time.sleep(0.6)
        irrelevant = pick(lambda i: "timer" in (i["q"] or "").lower() or "tracking my hours" in (i["q"] or "").lower())
        if irrelevant:
            click(page.locator(f"#card-{irrelevant['id']} .rej")); time.sleep(0.5)
        marco = pick(lambda i: "not really, to be honest" in (i["q"] or "").lower()) or pick(lambda i: "Marco" in i["lab"])
        if marco:
            card = page.locator(f"#card-{marco['id']}")
            note = card.locator(".note"); click(note)
            note.type("Answer to my leading question - weak evidence", delay=28); time.sleep(0.3)
            if page.evaluate(f"insightById('{marco['id']}').stance") != "contradicts":
                card.locator(".stance").select_option("contradicts")
            click(page.locator(f"#card-{marco['id']} .app")); time.sleep(0.4)
        page.mouse.wheel(0, -3000); time.sleep(0.4)
        click(page.locator("#approveVerified")); time.sleep(0.5)
        # resolve any remaining pending (unverified) cards: tick "I checked" is the human's job — here we reject them
        page.evaluate("S.insights.forEach(i => { if (i.status === 'pending') i.status = 'rejected'; }); renderCards();")
        to(page.locator("#reviewProgress"), 0.3); time.sleep(1.5)
        fill_until(s + NARR["actions"] - 0.5)
        click(page.locator("#runSynth"), pause=0.3)

        # ---------------------------------------------------------------- synthesis wait
        mark("synthwait"); t_sy = time.time()
        page.locator("#step3").wait_for(state="visible", timeout=30 * 60 * 1000)
        synth_secs = round(time.time() - t_sy, 1)
        time.sleep(0.4)

        # ---------------------------------------------------------------- synthesis
        mark("synthesis"); s = time.time()
        page.mouse.wheel(0, -3000); time.sleep(0.2)
        to(page.locator(".metrics"), 0.3); time.sleep(3.0)
        to(page.locator(".lean"), 0.2); time.sleep(3.0)
        scroll(630, 14, 0.07); time.sleep(2.0)
        if page.locator("#synthOut .ref").count() > 3:
            to(page.locator("#synthOut .ref").nth(3)); time.sleep(1.2)
        scroll(750, 14, 0.07); time.sleep(2.0)
        scroll(900, 14, 0.07)
        fill_until(s + NARR["synthesis"] - 0.4)
        click(page.locator("#step3 [data-goto='4']"))

        # ---------------------------------------------------------------- decision
        mark("decision"); s = time.time()
        time.sleep(0.6)
        to(page.locator("#leaningRecap"), 0.2); time.sleep(1.2)
        click(page.locator("label:has(input[value='Pivot'])"))
        ids = {i["id"] for i in insights}
        aisha = pick(lambda i: "Aisha" in i["lab"] and i["t"] in ("pain", "willingness_to_pay"))
        chloe = pick(lambda i: "Chlo" in i["lab"] and "forget" in (i["q"] or "").lower()) or pick(lambda i: "Chlo" in i["lab"])
        cite = lambda i: f" ({i['id']})" if i and i["id"] in ids else ""
        rationale = (f"Late-payment pain is real for some direct clients{cite(aisha)}, but 2 of 5 never chase anyone. "
                     f"Forgetting to invoice{cite(chloe)} looks like the bigger unmet problem. Re-interview on that.")
        r = page.locator("#rationale"); click(r)
        r.type(rationale, delay=14); time.sleep(0.4)
        qs = page.locator("#qPick input")
        if qs.count() > 1:
            click(qs.nth(qs.count() - 1)); time.sleep(0.3)
        fill_until(s + NARR["decision"] - 1.0)
        with page.expect_download() as dl:
            click(page.locator("#exportMd"))
        report_path = OUT / "report.md"
        dl.value.save_as(str(report_path))

        # ---------------------------------------------------------------- report
        mark("report"); s = time.time()
        to(page.locator("#timeSaved"), 0.3); time.sleep(3.5)
        md = report_path.read_text(encoding="utf8")
        page.evaluate("""md => {
          const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
          const html = esc(md).split('\\n').map(l => l.startsWith('# ') ? `<h1>${l.slice(2)}</h1>` : l.startsWith('## ') ? `<h2>${l.slice(3)}</h2>`
            : l.startsWith('### ') ? `<h3>${l.slice(4)}</h3>` : `<div>${l.replace(/\\*\\*(.+?)\\*\\*/g,'<b>$1</b>') || '&nbsp;'}</div>`).join('');
          document.querySelector('main').innerHTML = `<div class="box" style="font-size:14px;line-height:1.55"><div class="muted">interviewlens-report.md (downloaded)</div>${html}</div>`;
          window.scrollTo(0,0);
        }""", md)
        time.sleep(1.5)
        scroll(750, 20, 0.08); time.sleep(1.5); scroll(1050, 20, 0.08); time.sleep(1.5); scroll(1350, 20, 0.08)
        fill_until(s + NARR["report"] + 1.5)
        mark("end")

        vid = page.video.path()
        page.close(); ctx.close(); browser.close()
        shutil.move(vid, OUT / "raw.webm")
        meta = {"marks": marks, "extract_secs": extract_secs, "synth_secs": synth_secs}
        (OUT / "marks.json").write_text(json.dumps(meta, indent=1), encoding="utf8")
        print(json.dumps(meta, indent=1))


if __name__ == "__main__":
    main()
