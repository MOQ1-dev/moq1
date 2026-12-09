// The band panel on the "My activity" page: connect, live heart rate and battery, and a workout
// that records the average heart rate when it is finished.

import { addBandWorkout, type BandData, type Kind } from "../model";
import { Band, DEVICE, type BandSnapshot } from "./band";
import { WorkoutSession } from "./session";

const KINDS: Kind[] = ["walk", "run", "ride", "gym"];
const LOW_BATTERY_PERCENT = 20;

let band: Band | null = null;
let session: WorkoutSession | null = null;
let sessionStart: Date | null = null;
let unsubscribe: (() => void) | null = null;
let stopSampling: (() => void) | null = null;

function twinUrl(): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/twin/ble`;
}

function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Text for the live readout. Pure: tested without a browser. */
export function describe(s: BandSnapshot): string {
  const sim = s.source === "twin" ? " (simulated)" : "";
  if (s.link === "idle" || s.link === "stopped") return "band not connected.";
  if (s.link === "connecting") return "connecting to the band" + sim + "...";
  if (s.link === "reconnecting") return `link to the band dropped. reconnecting${sim}...`;
  const hr =
    s.bpm !== null
      ? `heart rate: ${s.bpm} bpm`
      : s.hrProblem === "not_worn"
        ? "heart rate: the band says it is not worn"
        : s.hrProblem === "error"
          ? "heart rate: the band reports a measurement error"
          : "heart rate: waiting for a reading";
  const bat =
    s.battery === null
      ? "battery: unknown"
      : `battery: ${s.battery}%${s.charging ? " (charging)" : ""}${s.battery <= LOW_BATTERY_PERCENT && !s.charging ? " - low" : ""}`;
  return `${hr} | ${bat}${sim}`;
}

/** Stop the band and forget any running workout (used when the user signs out). */
export function disposeBand(): void {
  unsubscribe?.();
  unsubscribe = null;
  stopSampling?.();
  stopSampling = null;
  band?.stop();
  band = null;
  session = null;
  sessionStart = null;
}

/** Fill `container` with the band panel. `onSaved` is called after a workout was stored. */
export function mountBandPanel(container: HTMLElement, user: string, onSaved: () => void): void {
  const live = container.ownerDocument.createElement("p");
  live.id = "band-live";
  live.setAttribute("aria-live", "polite");
  const controls = container.ownerDocument.createElement("div");
  controls.id = "band-controls";
  container.replaceChildren(live, controls);

  const paintLive = () => {
    const snap = band?.snapshot;
    live.textContent = snap ? describe(snap) : "band not connected.";
  };

  const paintControls = () => {
    if (!band) {
      controls.innerHTML = `<button id="band-connect">connect band (simulated)</button>`;
      controls.querySelector("#band-connect")?.addEventListener("click", connect);
    } else if (!session) {
      controls.innerHTML = `<button id="band-start">start band workout</button>
        <button id="band-disconnect">disconnect</button>`;
      controls.querySelector("#band-start")?.addEventListener("click", () => {
        sessionStart = new Date();
        session = new WorkoutSession(sessionStart);
        if (band?.snapshot.bpm != null) session.add(band.snapshot.bpm, band.snapshot.bpmAt);
        paintControls();
      });
      controls.querySelector("#band-disconnect")?.addEventListener("click", () => {
        disposeBand();
        paintLive();
        paintControls();
      });
    } else {
      controls.innerHTML = `<select id="band-kind">${KINDS.map((k) => `<option>${k}</option>`).join("")}</select>
        <button id="band-finish">finish workout</button>
        <button id="band-cancel">cancel</button>`;
      controls.querySelector("#band-finish")?.addEventListener("click", () => {
        if (!session || !sessionStart) return;
        const done = session.finish();
        const kind = (controls.querySelector("#band-kind") as HTMLSelectElement).value as Kind;
        const data: BandData = {
          avgBpm: done.avgBpm,
          samples: done.samples,
          deviceId: DEVICE,
          source: band?.snapshot.source ?? "twin",
          confidence: band?.confidence ?? "unknown",
          unknownFields: [...(band?.unknownFields ?? [])],
        };
        addBandWorkout(user, kind, localDay(sessionStart), done.minutes, data);
        session = null;
        sessionStart = null;
        onSaved();
      });
      controls.querySelector("#band-cancel")?.addEventListener("click", () => {
        session = null;
        sessionStart = null;
        paintControls();
      });
    }
  };

  const connect = () => {
    band = new Band({ url: twinUrl() });
    // Sampling for a running workout does not depend on the page being painted.
    stopSampling = band.onChange((s) => {
      if (session && s.bpm !== null) session.add(s.bpm, s.bpmAt);
    });
    unsubscribe = band.onChange(paintLive);
    band.start();
    paintLive();
    paintControls();
  };

  // The page re-renders after every change; keep an existing connection and just repaint.
  if (band) {
    unsubscribe?.();
    unsubscribe = band.onChange(paintLive);
  }
  paintLive();
  paintControls();
}
