// The stage: a synthetic cursor and a click ring in the page, and smooth cursor movement.
// Puppeteer does not move the real cursor, so the page draws one that follows the mouse events.
// The recording has no captions. The subtitles go into a separate .srt file.
export function makeStage(page, speed = 1) {
  const sleep = ms => new Promise(r => setTimeout(r, ms / speed));
  const pos = { x: 960, y: 420 };
  // The cursor track: one entry for each move target (time of arrival) and each click. The runner supplies the clock.
  const track = [];
  let clock = () => 0;
  const log = (action, more = {}) => track.push({ t: Math.round(clock()), x: Math.round(pos.x), y: Math.round(pos.y), action, ...more });

  async function install() {
    await page.evaluate(() => {
      const css = document.createElement("style");
      css.textContent = `
        #demoCursor { position: fixed; left: 0; top: 0; z-index: 100000; pointer-events: none; will-change: transform;
          filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
        .demoRing { position: fixed; z-index: 99999; pointer-events: none; width: 44px; height: 44px; margin: -22px 0 0 -22px;
          border: 3px solid #1F5FD6; border-radius: 50%; animation: demoRing .55s ease-out forwards; }
        @keyframes demoRing { from { transform: scale(.25); opacity: .95; } to { transform: scale(1); opacity: 0; } }`;
      document.head.append(css);
      const cur = document.createElement("div");
      cur.id = "demoCursor";
      cur.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2 4 19 8.6 14.9 11.6 21.6 14.2 20.4 11.2 13.8 17.4 13.6Z" fill="#16212B" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
      document.body.append(cur);
      addEventListener("mousemove", e => { cur.style.transform = `translate(${e.clientX - 4}px, ${e.clientY - 2}px)`; }, true);
      addEventListener("mousedown", e => {
        const r = document.createElement("div"); r.className = "demoRing"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
        document.body.append(r); setTimeout(() => r.remove(), 700);
      }, true);
    });
    await page.mouse.move(pos.x, pos.y);
  }

  // Move the mouse along a straight line with ease-in-out.
  async function glide(x, y, ms = 1100) {
    ms /= speed;
    const x0 = pos.x, y0 = pos.y, t0 = Date.now(), from = Math.round(clock());
    for (;;) {
      const k = Math.min(1, (Date.now() - t0) / ms), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
      if (k >= 1) break;
      await new Promise(r => setTimeout(r, 12));
    }
    pos.x = x; pos.y = y;
    log("move", { start: from });   // start = the time when the cursor left the last position
  }
  // A point in an element. fx and fy are fractions of its width and height.
  const at = (selector, fx = .5, fy = .5) => page.$eval(selector, (el, fx, fy) => {
    const r = el.getBoundingClientRect(); return { x: r.left + r.width * fx, y: r.top + r.height * fy }; }, fx, fy);
  async function point(selector, ms, fx, fy) { const c = await at(selector, fx, fy); await glide(c.x, c.y, ms); }
  async function click(x, y, ms) {
    await glide(x, y, ms); await sleep(250);
    log("click");
    await page.mouse.down(); await new Promise(r => setTimeout(r, 70)); await page.mouse.up();
  }
  // Click at the current cursor position, with no move and no wait.
  async function press() { log("click"); await page.mouse.down(); await new Promise(r => setTimeout(r, 70)); await page.mouse.up(); }
  async function clickOn(selector, ms) { const c = await at(selector); await click(c.x, c.y, ms); }

  return { install, glide, at, point, click, clickOn, press, sleep, pos, track, now: () => Math.round(clock()), setClock: f => { clock = f; } };
}
