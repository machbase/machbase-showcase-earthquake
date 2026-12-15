// The plot of the showcase body, as data (take 3: the 15 lines of take 2 in a new order, requested by the user on 2026-12-08).
// The day replay comes before the data scenes. Line 4 starts with "First".
// A scene has beats. A beat is one subtitle (en, ko) and one action on the page.
// The words are fixed. Only the numbers come from the page: f (facts read before the take) and v (values that earlier actions stored).
// The recording has no captions and no sound. The runner writes the subtitles to .srt files with the real times.
// Cursor rule: at the start of each line the cursor moves to the thing that the line names, and it stays there.
import { mapPoint, markerPoint, pickPoint } from "./lib/app.mjs";

export const TAKE = "Take 3";
export const EVENT = "MB20261026223501";   // a clear ML 2.0 event with a USGS match
const ARRIVE = 900;                        // time of the cursor move at the start of a line

// The Korean text of line 6 says "about 310 million" in words. Stop if the screen shows a different number.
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
      act: async ({ s, page }) => {
        const st = await mapPoint(page, "Object.values(state.stations).sort((a, b) => b.lat - a.lat)[3]");
        await s.glide(st.x, st.y, ARRIVE); await s.sleep(1900);
        await s.point("#sEvents", 1100); } },
  ] },
  { id: "b", title: "Day replay", beats: [
    { en: () => "First, replay the day at 1,800 times real speed. In 48 seconds, you can watch the seismic activity of the whole day.",
      ko: () => "먼저 하루를 실제보다 1,800배 빠르게 재생해 보겠습니다. 이렇게 하면 하루 동안의 지진 활동을 48초 만에 볼 수 있습니다.",
      act: async ({ s, page, v }) => {
        check(await page.$eval("#speed", el => el.selectedOptions[0].textContent.includes("1800") && el.selectedOptions[0].textContent.includes("48 s")),
          "The speed selector does not show 1800x and 48 s.");
        check(await page.evaluate(() => state.showUsgs === false), "USGS position must be off during the replay.");
        await s.point("#speed", ARRIVE); await s.sleep(1500);
        await s.clickOn("#play", 800);
        v.replayStart = s.now();
        await s.point("#map", 1300, .5, .45);
        // The replay runs to the end of the day (48 s). Then the clock stops.
        await page.waitForFunction(() => R.active && !R.playing && R.t >= dayStart() + 864e5, { timeout: 90000 });
        v.replayEnd = s.now();
        await s.sleep(1500);
        await s.clickOn("#showAll", 1100);
        await page.waitForFunction(() => !R.active, { timeout: 5000 });
        await s.sleep(1500); } },
  ] },
  { id: "c", title: "Data in Machbase Neo", beats: [
    { en: () => "Each station sends 300 samples every second.",
      ko: () => "관측소 한 곳에서 1초마다 300개의 샘플이 들어옵니다.",
      act: async ({ s }) => { await s.point('.chans button[data-c="HHN"]', ARRIVE); } },
    { en: f => `Machbase Neo stores all ${f.millions} million samples of the day in one table.`,
      ko: f => (check(f.millions === 310, `The screen shows ${f.samples}, but the Korean text of line 6 says 310 million.`),
        "이렇게 쌓인 하루치 샘플 약 3억 1천만 개를 Machbase Neo의 테이블 하나에 모두 저장했습니다."),
      act: async ({ s }) => { await s.point("#sSamples", ARRIVE); } },
    { en: () => "This strip shows the energy of the whole network over 24 hours.",
      ko: () => "이 띠에서는 관측망 전체의 에너지를 24시간에 걸쳐 한눈에 볼 수 있습니다.",
      act: async ({ s }) => { await s.point("#drum", ARRIVE, .5, .5); } },
  ] },
  { id: "d", title: "Select one event", beats: [
    { en: () => "Now click one event on the map.",
      ko: () => "이제 지도에서 이벤트 하나를 클릭해 보겠습니다.",
      act: async ({ s, page, v }) => {
        const m = await markerPoint(page, EVENT);
        await s.click(m.x, m.y, 1200);
        await page.waitForFunction(id => waveCache.id === id, { timeout: 20000 }, EVENT);
        Object.assign(v, await page.evaluate(id => { const e = state.events.find(x => x.id === id), u = state.usgs.find(x => x.det_id === id);
          return { n: waveCache.n.toLocaleString("en-US"), ms: waveCache.ms.toFixed(0), km: u ? kmBetween(u, e).toFixed(1) : null,
            hint: document.getElementById("wHint").textContent }; }, EVENT));
        check(v.km, "The demo event has no USGS match.");
        check(v.hint.includes(`${v.n} samples in ${v.ms} ms`), `The screen text "${v.hint}" does not agree with ${v.n} / ${v.ms}.`); } },
    { en: (f, v) => `The app asks Machbase Neo for the signal of every station. ${v.n} samples come back in ${v.ms} milliseconds.`,
      ko: (f, v) => `앱이 Machbase Neo에 모든 관측소의 신호를 요청했고, 샘플 ${v.n}개를 ${v.ms}밀리초 만에 받아 왔습니다.`,
      act: async ({ s }) => { await s.point("#wHint", ARRIVE, .78, .5); } },
    { en: () => "The marks are the P and S wave arrivals.",
      ko: () => "파형 위의 표시는 P파와 S파가 도착한 시각입니다.",
      act: async ({ s, page }) => {
        const p = await pickPoint(page, EVENT, "P");
        check(p, "The demo event has no P pick in the zoom-in.");
        await s.glide(p.x + 4, p.y + 3, ARRIVE); } },
    { en: () => "From these arrival times, the app calculates the position and the depth.",
      ko: () => "앱은 이 도착 시각으로 지진의 위치와 깊이를 계산했습니다.",
      act: async ({ s }) => { await s.point("#dFacts", ARRIVE, .3, .15); } },
  ] },
  { id: "e", title: "USGS position", beats: [
    { en: () => "Is this position correct? Switch on USGS position.",
      ko: () => "이 위치가 정확한지, USGS position 스위치를 켜서 확인해 보겠습니다.",
      act: async ({ s, page }) => { await s.point("#usgsToggle", ARRIVE); await s.sleep(1700); await s.clickOn("#usgsToggle", 100);
        await page.waitForFunction(() => state.showUsgs === true, { timeout: 5000 }); } },
    { en: () => "The blue rings are the positions from the official USGS catalog.",
      ko: () => "파란 원은 공식 USGS 목록에 올라 있는 위치입니다.",
      act: async ({ s, page }) => { const p = await mapPoint(page, `state.usgs.find(u => u.det_id === "${EVENT}")`); await s.glide(p.x + 14, p.y + 12, ARRIVE); } },
    { en: (f, v) => `For this event, the difference is ${v.km} kilometers. Across the day, the median is ${f.median} kilometers.`,
      ko: (f, v) => `이 이벤트에서는 ${v.km}킬로미터 차이가 났고, 하루 전체로 보면 중앙값은 ${f.median}킬로미터였습니다.`,
      act: async ({ s }) => { await s.point("#dCompare", ARRIVE, .3, .7); } },
  ] },
  { id: "f", title: "Close", beats: [
    { en: () => "This is possible because of Machbase Neo's fast ingestion and efficient queries.",
      ko: () => "이 모든 것은 Machbase Neo의 빠른 데이터 수집과 효율적인 쿼리 성능 덕분에 가능했습니다.",
      act: async ({ s }) => { await s.point("#map", 1300, .5, .45); } },
  ] },
];
