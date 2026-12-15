// The plot of the showcase body, as data (take 4: 11 lines, audited by the user on 2026-12-08).
// The replay runs to the half of the day in scene b. It continues from that point under the two last lines.
// A scene has beats. A beat is one subtitle (en, ko) and one action on the page.
// The words are fixed. Only the numbers come from the page: f (facts read before the take) and v (values that earlier actions stored).
// The recording has no captions and no sound. The runner writes the subtitles to .srt files with the real times.
// Cursor rule: the cursor moves to a thing when the voice names it, and it stays there. During the replay the cursor is on the play button, not on the map.
// w(ms) waits until ms after the start of the subtitle. The times use the English text at 2.5 words for each second.
import { mapPoint, markerPoint, pickPoint, stripTimePoint } from "./lib/app.mjs";

export const TAKE = "Take 4";
export const EVENT = "MB20261026223501";   // 22:35:01 UTC, ML 2.0, with a USGS match
const ARRIVE = 900;                        // time of one cursor move

const check = (ok, text) => { if (!ok) throw new Error(text); };

export const scenes = [
  { id: "a", title: "Overview", beats: [
    { en: () => "This map shows one day of earthquakes in Southern California.",
      ko: () => "지도에 보이는 것은 남부 캘리포니아에서 하루 동안 일어난 지진입니다.",
      act: async ({ s }) => { await s.point("#map", ARRIVE, .42, .45); } },
    { en: () => "The data is one day of public recordings from the Southern California Earthquake Data Center.",
      ko: () => "데이터는 남부 캘리포니아 지진 데이터 센터(SCEDC)가 공개한 하루치 기록을 사용했습니다.",
      act: async ({ s }) => { await s.point("#day", ARRIVE); } },
    { en: f => `${f.stations} stations recorded the ground motion, and the app located ${f.events} events.`,
      ko: f => `${f.stations}개 관측소가 지면의 움직임을 기록했고, 앱은 이 기록에서 ${f.events}건의 이벤트를 찾아냈습니다.`,
      act: async ({ s, page, w }) => {
        const st = await mapPoint(page, "Object.values(state.stations).sort((a, b) => b.lat - a.lat)[3]");
        await s.glide(st.x, st.y, ARRIVE); await w(2900);
        await s.point("#sEvents", 1100); } },
  ] },
  { id: "b", title: "Replay", beats: [
    { en: () => "You can press this button to replay the day, and you can change the speed here. It is now set to 1,800 times real speed.",
      ko: () => "이 버튼을 누르면 하루를 다시 재생할 수 있고, 여기에서 속도를 바꿀 수 있습니다. 지금은 실제의 1,800배로 설정되어 있습니다.",
      act: async ({ s, page, v, w }) => {
        check(await page.$eval("#speed", el => el.selectedOptions[0].textContent.includes("1800")), "The speed selector does not show 1800x.");
        check(await page.evaluate(() => state.showUsgs === false), "USGS position must be off during the first replay.");
        await s.point("#play", ARRIVE);                       // "this button"
        await w(3700); await s.point("#speed", ARRIVE);       // "here", and stay for the second sentence
        await w(9500); await s.clickOn("#play", 800);         // click at the end of the line. The cursor stays on the button, off the map.
        v.replay1Start = s.now();
        // The replay runs to the half of the day (about 24 s, no subtitle). Then pause.
        await page.waitForFunction(() => R.playing && R.t >= dayStart() + 432e5, { timeout: 60000, polling: "raf" });
        await s.press();
        v.replay1Pause = s.now();
        await page.waitForFunction(() => R.active && !R.playing, { timeout: 5000 });
        v.pauseT = await page.evaluate(() => R.t);
        v.pauseClock = await page.evaluate(() => document.getElementById("rcTime").textContent);
        await s.sleep(1500);
        // The demo event is in the second half of the day. Show all events for the click of line 5.
        await s.clickOn("#showAll", ARRIVE);
        await page.waitForFunction(() => !R.active, { timeout: 5000 });
        await s.sleep(1200); } },
  ] },
  { id: "c", title: "One event", beats: [
    { en: () => "You can click an event on the map to see its waveforms.",
      ko: () => "지도에서 이벤트를 클릭하면 그 이벤트의 파형을 볼 수 있습니다.",
      act: async ({ s, page, v }) => {
        const m = await markerPoint(page, EVENT);
        await s.click(m.x, m.y, 1300);
        await page.waitForFunction(id => waveCache.id === id, { timeout: 20000 }, EVENT);
        Object.assign(v, await page.evaluate(id => { const e = state.events.find(x => x.id === id), u = state.usgs.find(x => x.det_id === id);
          return { n: waveCache.n.toLocaleString("en-US"), ms: waveCache.ms.toFixed(0), km: u ? kmBetween(u, e).toFixed(1) : null,
            hint: document.getElementById("wHint").textContent }; }, EVENT));
        check(v.km, "The demo event has no USGS match.");
        check(v.hint.includes(`${v.n} samples in ${v.ms} ms`), `The screen text "${v.hint}" does not agree with ${v.n} / ${v.ms}.`); } },
    { en: (f, v) => `The screen shows the information about the data. Machbase Neo stores ${f.millions} million samples for this day, and the ${v.n} samples of this event came back in ${v.ms} milliseconds.`,
      ko: (f, v) => (check(f.millions === 310, `The screen shows ${f.samples}, but the Korean text of line 6 says 310 million.`),
        `화면에서 데이터에 대한 정보를 확인할 수 있습니다. Machbase Neo에는 하루치 샘플 약 3억 1천만 개가 저장되어 있고, 이 이벤트의 샘플 ${v.n}개는 ${v.ms}밀리초 만에 불러왔습니다.`),
      act: async ({ s, w }) => {
        await w(3300); await s.point("#sSamples", ARRIVE);          // "310 million samples"
        await w(7600); await s.point("#wHint", ARRIVE, .78, .5); } },   // "samples ... in ms"
    { en: () => "The marks are the P and S wave arrivals. From these arrival times, the app calculates the position and the depth.",
      ko: () => "파형 위의 표시는 P파와 S파가 도착한 시각이고, 앱은 이 도착 시각으로 지진의 위치와 깊이를 계산했습니다.",
      act: async ({ s, page, w }) => {
        const p = await pickPoint(page, EVENT, "P");
        check(p, "The demo event has no P pick in the zoom-in.");
        await s.glide(p.x + 4, p.y + 3, ARRIVE);
        await w(3700); await s.point("#dFacts", ARRIVE, .3, .15); } },
  ] },
  { id: "d", title: "USGS position", beats: [
    { en: () => "To check this position, you can switch on USGS position. The blue rings show the positions from the official USGS catalog.",
      ko: () => "이 위치가 정확한지는 USGS position 스위치를 켜서 확인할 수 있습니다. 파란 원이 공식 USGS 목록에 올라 있는 위치입니다.",
      act: async ({ s, page, w }) => {
        await s.point("#usgsToggle", ARRIVE); await w(2600); await s.press();
        await page.waitForFunction(() => state.showUsgs === true, { timeout: 5000 });
        const p = await mapPoint(page, `state.usgs.find(u => u.det_id === "${EVENT}")`);
        await w(4300); await s.glide(p.x + 14, p.y + 12, ARRIVE); } },
    { en: (f, v) => `For this event, the difference is ${v.km} kilometers. Across the day, the median is ${f.median} kilometers.`,
      ko: (f, v) => `이 이벤트에서는 ${v.km}킬로미터 차이가 났고, 하루 전체로 보면 중앙값은 ${f.median}킬로미터였습니다.`,
      act: async ({ s, page, v, w }) => {
        await s.point("#dCompare", ARRIVE, .3, .7);
        await w(8300);
        // No subtitle: start the replay and move its clock to the pause point with a click on the energy strip. Then the cursor goes to the play button.
        await s.clickOn("#play", ARRIVE);
        const p = await stripTimePoint(page, v.pauseT);
        await s.click(p.x, p.y, 700);
        v.replay2Start = s.now();
        v.replay2Clock = await page.evaluate(() => document.getElementById("rcTime").textContent);
        check(await page.evaluate(t => R.playing && Math.abs(R.t - t) < 30 * 60000, v.pauseT), "The replay did not continue from the pause point.");
        await s.point("#play", 700); await s.sleep(300); } },
  ] },
  { id: "e", title: "Close", beats: [
    { en: () => "With this app, you can analyze a massive amount of seismic data and follow each earthquake in it.",
      ko: () => "이 앱을 사용하면 방대한 양의 지진계 데이터를 분석하고, 그 안의 지진을 하나하나 살펴볼 수 있습니다.",
      act: async () => {} },
    { en: () => "This is possible because of Machbase Neo's fast ingestion and efficient queries.",
      ko: () => "이 모든 것은 Machbase Neo의 빠른 데이터 수집과 효율적인 쿼리 성능 덕분에 가능했습니다.",
      act: async ({ s, page, v, w }) => {
        await w(6400);
        // The replay runs to the end of the day. Then the picture is calm for the end hold.
        await page.waitForFunction(() => R.active && !R.playing && R.t >= dayStart() + 864e5, { timeout: 60000 });
        v.replay2End = s.now(); } },
  ] },
];
