// OBS control through the OBS WebSocket.
// A separate profile and scene collection keep the settings and scenes of the user unchanged.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import OBSWebSocket from "obs-websocket-js";

const NAME = "Earthquake Demo";   // OBS profile, scene collection and source name
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function connectObs(outDir) {
  // The script reads the WebSocket password from the OBS configuration file. It does not print the password.
  const conf = JSON.parse(readFileSync(join(process.env.APPDATA, "obs-studio/plugin_config/obs-websocket/config.json"), "utf8").replace(/^﻿/, ""));
  const obs = new OBSWebSocket();
  await obs.connect(`ws://127.0.0.1:${conf.server_port}`, conf.auth_required ? conf.server_password : undefined);
  const before = {
    profile: (await obs.call("GetProfileList")).currentProfileName,
    scenes: (await obs.call("GetSceneCollectionList")).currentSceneCollectionName,
  };

  async function setup() {
    const p = await obs.call("GetProfileList");
    if (!p.profiles.includes(NAME)) await obs.call("CreateProfile", { profileName: NAME });
    else if (p.currentProfileName !== NAME) await obs.call("SetCurrentProfile", { profileName: NAME });
    await sleep(1500);
    const c = await obs.call("GetSceneCollectionList");
    if (!c.sceneCollections.includes(NAME)) await obs.call("CreateSceneCollection", { sceneCollectionName: NAME });
    else if (c.currentSceneCollectionName !== NAME) await obs.call("SetCurrentSceneCollection", { sceneCollectionName: NAME });
    await sleep(1500);
    await obs.call("SetVideoSettings", { baseWidth: 1920, baseHeight: 1080, outputWidth: 1920, outputHeight: 1080, fpsNumerator: 60, fpsDenominator: 1 });
    await obs.call("SetProfileParameter", { parameterCategory: "Output", parameterName: "Mode", parameterValue: "Simple" });
    for (const [k, v] of [["RecQuality", "HQ"], ["RecFormat2", "hybrid_mp4"]])
      await obs.call("SetProfileParameter", { parameterCategory: "SimpleOutput", parameterName: k, parameterValue: v });
    await obs.call("SetRecordDirectory", { recordDirectory: outDir });
    // The video has no sound. Mute the desktop and microphone inputs of this scene collection.
    const special = await obs.call("GetSpecialInputs");
    for (const n of Object.values(special)) if (n) try { await obs.call("SetInputMute", { inputName: n, inputMuted: true }); } catch { /* no such input */ }
  }

  // Add a window capture of the demo Chrome window and fit it to the 1920 x 1080 canvas.
  async function capture(titlePart) {
    const sceneName = (await obs.call("GetCurrentProgramScene")).currentProgramSceneName;
    const inputs = (await obs.call("GetInputList")).inputs.map(i => i.inputName);
    if (inputs.includes(NAME)) await obs.call("RemoveInput", { inputName: NAME });
    await sleep(500);
    const { sceneItemId } = await obs.call("CreateInput", { sceneName, inputName: NAME, inputKind: "window_capture",
      inputSettings: { method: 2, cursor: false, client_area: true, priority: 1 } });
    const list = (await obs.call("GetInputPropertiesListPropertyItems", { inputName: NAME, propertyName: "window" })).propertyItems;
    const win = list.find(i => String(i.itemValue).includes(titlePart) && String(i.itemValue).includes("chrome.exe"));
    if (!win) throw new Error("OBS does not see the Chrome window. Windows: " + list.map(i => i.itemName).join(" | "));
    await obs.call("SetInputSettings", { inputName: NAME, inputSettings: { window: win.itemValue } });
    await sleep(1500);
    await obs.call("SetSceneItemTransform", { sceneName, sceneItemId, sceneItemTransform:
      { positionX: 0, positionY: 0, boundsType: "OBS_BOUNDS_SCALE_INNER", boundsWidth: 1920, boundsHeight: 1080, boundsAlignment: 0 } });
    const t = (await obs.call("GetSceneItemTransform", { sceneName, sceneItemId })).sceneItemTransform;
    console.log(`OBS source: ${t.sourceWidth} x ${t.sourceHeight}`);
  }

  return {
    setup, capture,
    // Returns the time when OBS accepted the start command. The runner uses it as time 0 of the video.
    async start() { await obs.call("StartRecord"); const t0 = Date.now(); await sleep(700);
      if (!(await obs.call("GetRecordStatus")).outputActive) throw new Error("OBS did not start the recording.");
      return t0; },
    async stop() { const { outputPath } = await obs.call("StopRecord"); await sleep(2500); return outputPath; },
    async screenshot(file) {
      const shot = await obs.call("GetSourceScreenshot", { sourceName: NAME, imageFormat: "png" });
      writeFileSync(file, Buffer.from(shot.imageData.split(",")[1], "base64"));
    },
    async close() {
      try { if ((await obs.call("GetRecordStatus")).outputActive) await obs.call("StopRecord"); } catch { /* OBS is not recording */ }
      try {
        if ((await obs.call("GetSceneCollectionList")).currentSceneCollectionName !== before.scenes)
          await obs.call("SetCurrentSceneCollection", { sceneCollectionName: before.scenes });
        await sleep(1000);
        if ((await obs.call("GetProfileList")).currentProfileName !== before.profile)
          await obs.call("SetCurrentProfile", { profileName: before.profile });
      } catch (e) { console.error("Could not restore the OBS profile:", e.message); }
      await obs.disconnect();
    },
  };
}
