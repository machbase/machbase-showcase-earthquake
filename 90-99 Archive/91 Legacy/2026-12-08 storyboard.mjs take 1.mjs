// The plot of the showcase body, as data.
// A scene has beats. A beat is one subtitle (en, ko) and one action on the page.
// The subtitle text can use f (facts read from the page before the take) and v (values that earlier actions stored).
// The recording has no captions and no sound. The runner writes the subtitles to .srt files with the real times.
import { mapPoint, markerPoint, stripPoint } from "./lib/app.mjs";

export const EVENT = "MB20261026223501";   // a clear ML 2.0 event with a USGS match

export const scenes = [
  { id: "a", title: "Overview", beats: [
    { en: () => "This map shows one day of earthquakes in Southern California.",
      ko: () => "이 지도는 남부 캘리포니아에서 하루 동안 일어난 지진을 보여 줍니다.",
      act: async ({ s }) => { await s.point("#map", 1400, .42, .45); } },
    { en: () => "The day is a replay of recorded data from October 26, 2026. It is not a live feed.",
      ko: () => "이 하루는 2026년 10월 26일에 기록된 데이터를 다시 재생한 것입니다. 실시간 데이터가 아닙니다.",
      act: async ({ s }) => { await s.point("#day", 1400); } },
    { en: f => `${f.stations} stations recorded the ground motion. The app found ${f.events} events.`,
      ko: f => `${f.stations}개 관측소가 지면의 움직임을 기록했습니다. 앱은 ${f.events}건의 이벤트를 찾았습니다.`,
      act: async ({ s, page }) => {
        const st = await mapPoint(page, "Object.values(state.stations).sort((a, b) => b.lat - a.lat)[3]");
        await s.glide(st.x, st.y, 1300); await s.sleep(1600);
        await s.point("#sEvents", 1300); } },
  ] },
  { id: "b", title: "Data in Machbase Neo", beats: [
    { en: () => "Each station has three channels. Each channel gives 100 samples each second.",
      ko: () => "각 관측소에는 채널이 세 개 있습니다. 각 채널은 1초에 100개의 샘플을 보냅니다.",
      act: async ({ s }) => { await s.point('.chans button[data-c="HHZ"]', 1500); await s.sleep(900);
        await s.point('.chans button[data-c="HHN"]', 600); await s.sleep(700); await s.point('.chans button[data-c="HHE"]', 600); } },
    { en: f => `Machbase Neo keeps all ${f.millions} million raw samples in one tag table.`,
      ko: f => `Machbase Neo는 약 ${f.millions / 100}억 개의 원본 샘플을 태그 테이블 하나에 모두 저장합니다.`,
      act: async ({ s }) => { await s.point("#sSamples", 1500); } },
  ] },
  { id: "c", title: "Network energy strip", beats: [
    { en: () => "This strip shows the energy of the full network for 24 hours.",
      ko: () => "이 띠는 전체 관측망의 에너지를 24시간에 걸쳐 보여 줍니다.",
      act: async ({ s }) => { await s.point("#drum", 1300, .12, .5); await s.point("#drum", 2600, .88, .5); } },
    { en: () => "The app does not read the raw samples for this strip. It reads a one-second rollup.",
      ko: () => "앱은 이 띠를 그릴 때 원본 샘플을 읽지 않습니다. 1초 단위 롤업을 읽습니다.",
      act: async ({ s }) => { await s.point("#drumInfo", 1300, .5, .5); } },
    { en: f => `The scan of the full day took ${f.scan} seconds.`,
      ko: f => `하루 전체를 스캔하는 데 ${f.scan}초가 걸렸습니다.`,
      act: async ({ s }) => { await s.point("#sScan", 1500); } },
    { en: () => "Each mark above the strip is one located event.",
      ko: () => "띠 위의 표시 하나가 위치를 찾은 이벤트 하나입니다.",
      act: async ({ s, page }) => { const p = await stripPoint(page, EVENT); const top = await s.at("#drum", .5, .08); await s.glide(p.x, top.y, 1500); } },
  ] },
  { id: "d", title: "Select one event", beats: [
    { en: () => "Click an event on the map.",
      ko: () => "지도에서 이벤트 하나를 클릭합니다.",
      act: async ({ s, page, v }) => {
        const m = await markerPoint(page, EVENT);
        await s.click(m.x, m.y, 1500);
        await page.waitForFunction(id => waveCache.id === id, { timeout: 20000 }, EVENT);
        Object.assign(v, await page.evaluate(id => { const e = state.events.find(x => x.id === id), u = state.usgs.find(x => x.det_id === id);
          return { n: waveCache.n.toLocaleString("en-US"), ms: waveCache.ms.toFixed(0), km: u ? kmBetween(u, e).toFixed(1) : null }; }, EVENT));
        if (!v.km) throw new Error("The demo event has no USGS match.");
        await s.sleep(800); } },
    { en: () => "The Zoom-in shows the stored signal of each station, sorted by distance.",
      ko: () => "Zoom-in은 저장된 각 관측소의 신호를 거리 순서로 보여 줍니다.",
      act: async ({ s }) => { await s.point("#wave", 1300, .2, .3); await s.point("#wave", 2400, .55, .8); } },
    { en: (f, v) => `The app read ${v.n} samples from Machbase Neo in ${v.ms} milliseconds.`,
      ko: (f, v) => `앱은 Machbase Neo에서 샘플 ${v.n}개를 ${v.ms}밀리초 만에 읽었습니다.`,
      act: async ({ s }) => { await s.point("#wHint", 1300, .75, .5); } },
    { en: () => "The marks show the P and S wave arrivals that the detector picked.",
      ko: () => "표시는 검출기가 찾아낸 P파와 S파의 도착 시각입니다.",
      act: async ({ s }) => { await s.point("#wHint", 900, .08, .5); await s.sleep(1200); await s.point("#wave", 1400, .3, .25); } },
    { en: () => "You can show one channel or all three.",
      ko: () => "채널 하나만 볼 수도 있고, 세 개를 모두 볼 수도 있습니다.",
      act: async ({ s }) => {
        await s.clickOn('.chans button[data-c="HHN"]', 1000); await s.sleep(500);
        await s.clickOn('.chans button[data-c="HHE"]', 600); await s.sleep(1800);
        await s.clickOn('.chans button[data-c="HHN"]', 600); await s.sleep(400);
        await s.clickOn('.chans button[data-c="HHE"]', 600); } },
    { en: () => "From these arrival times, the app calculates the position and the depth of the event.",
      ko: () => "앱은 이 도착 시각으로 이벤트의 위치와 깊이를 계산합니다.",
      act: async ({ s }) => { await s.point("#dFacts", 1500, .3, .5); } },
  ] },
  { id: "e", title: "USGS position", beats: [
    { en: () => "Is this position correct? Switch on the USGS position.",
      ko: () => "이 위치는 정확할까요? USGS position 스위치를 켭니다.",
      act: async ({ s, page }) => { await s.sleep(1500); await s.clickOn("#usgsToggle", 1500);
        await page.waitForFunction(() => state.showUsgs === true, { timeout: 5000 }); } },
    { en: () => "The blue rings show the positions from the official USGS catalog.",
      ko: () => "파란 원은 공식 USGS 목록에 있는 위치입니다.",
      act: async ({ s, page }) => { const p = await mapPoint(page, `state.usgs.find(u => u.det_id === "${EVENT}")`); await s.glide(p.x + 14, p.y + 12, 1500); } },
    { en: (f, v) => `For this event, the difference is ${v.km} kilometers.`,
      ko: (f, v) => `이 이벤트에서 두 위치의 차이는 ${v.km}킬로미터입니다.`,
      act: async ({ s }) => { await s.point("#dCompare", 1500, .3, .7); } },
    { en: f => `The app found ${f.matched} of the ${f.usgs} USGS events. The median difference is ${f.median} kilometers.`,
      ko: f => `앱은 USGS 이벤트 ${f.usgs}건 가운데 ${f.matched}건을 찾았습니다. 위치 차이의 중앙값은 ${f.median}킬로미터입니다.`,
      act: async ({ s }) => { await s.point(".list thead th:last-child", 1400); await s.sleep(800); await s.point(".list", 2600, .93, .85); } },
  ] },
  { id: "f", title: "Day replay", beats: [
    { en: () => "Now replay the day at 1800 times the real speed.",
      ko: () => "이제 하루를 실제보다 1800배 빠르게 재생합니다.",
      act: async ({ s }) => { await s.clickOn("#play", 1500); await s.point("#map", 1500, .6, .4); } },
    { en: () => "Each event appears at its time. The rings show the P and S waves.",
      ko: () => "이벤트는 일어난 시각에 맞추어 나타납니다. 원은 P파와 S파를 나타냅니다.",
      act: async ({ s }) => { await s.sleep(9000); } },
    { en: () => "Click the strip to move the replay clock.",
      ko: () => "띠를 클릭하면 재생 시각을 옮길 수 있습니다.",
      act: async ({ s, page }) => { const p = await stripPoint(page, EVENT, 20); await s.click(p.x, p.y, 1400);
        await page.waitForFunction(id => !R.playing || R.t >= state.events.find(x => x.id === id).origin + 60000, { timeout: 40000 }, EVENT);
        await s.sleep(2500); await page.evaluate(() => pauseReplay()); } },
  ] },
  { id: "g", title: "Close", beats: [
    { en: () => "One web page shows all of this.",
      ko: () => "이 모든 것을 웹 페이지 하나가 보여 줍니다.",
      act: async ({ s }) => { await s.clickOn("#showAll", 1400); await s.point("#map", 1500, .5, .5); } },
    { en: () => "The page sends SQL to Machbase Neo over HTTP. There is no other back end.",
      ko: () => "페이지는 HTTP로 Machbase Neo에 SQL을 보냅니다. 다른 백엔드는 없습니다.",
      act: async ({ s }) => { await s.point("header h1", 1800, .5, .5); } },
  ] },
];
