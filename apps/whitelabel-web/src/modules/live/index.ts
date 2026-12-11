// Live: heart rate while this tab is open (stops on leave), SpO2 and HRV on demand (one live
// measurement at a time), and the step, calorie and distance totals the band reports.
//
// What is on screen is kept as state (the last reading, the measurement in progress, the notice), and
// `build()` draws it. A language change calls `relabel()`, which only draws it again: the live
// measurement, its keep-alive and an on-demand measurement with its timer carry on untouched.

import { createHeartRate, type WidgetHandle, type HeartRateProps } from "@moq1/widgets";
import { fill, h } from "../../dom";
import { errorParam } from "../../errors";
import { confidenceNote, heartRateText, unknownFieldsNote } from "../../format";
import { fmtNumber, fmtTime, t, tm, type Param } from "../../i18n";
import { LiveBusy, type LiveSample } from "../../live";
import { LIVE_ERROR, MEASURE, type Measurement } from "../../names";
import { widgetLang } from "../../widgets";
import type { FeatureModule, ModuleContext } from "../types";

const OWNER = "live";
/** Stop an on-demand measurement that gives no reading after this long. */
const ON_DEMAND_TIMEOUT_MS = 45_000;

interface OnDemand {
  measurement: Measurement;
  label: string;
  unit: string;
  capability: "live_spo2" | "live_hrv";
  testId: string;
}

const ON_DEMAND: OnDemand[] = [
  { measurement: MEASURE.spo2, label: "SpO2", unit: "%", capability: "live_spo2", testId: "spo2" },
  { measurement: MEASURE.hrv, label: "HRV", unit: "", capability: "live_hrv", testId: "hrv" },
];

let teardown: (() => void) | null = null;
let redraw: (() => void) | null = null;

/** An error as text, in the current language when the app worded it. */
function errorLine(err: unknown): string {
  const p: Param = errorParam(err);
  return typeof p === "object" ? tm(p) : String(p);
}

const live: FeatureModule = {
  id: "live",
  get title() {
    return t("module.live");
  },
  requires: ["live_heart_rate"],

  mount(el: HTMLElement, ctx: ModuleContext) {
    const { hub, capabilities } = ctx;
    let mounted = true;
    let measuring: Measurement | null = null;
    let measureTimer: ReturnType<typeof setTimeout> | null = null;

    // --- state: what the screen shows

    let hrValue: number | null = null;
    let statusText: () => string = () => t("live.waiting");
    let noticeText: () => string = () => "";
    let totals: { steps: number; calories: number; distance: number } | null = null;
    const resultValues = new Map<string, string>();

    // --- elements (drawn again by build)

    let hrWidget: WidgetHandle<HeartRateProps> | null = null;
    let status: HTMLElement;
    let notice: HTMLElement;
    let steps: HTMLElement;
    let calories: HTMLElement;
    let distance: HTMLElement;
    let results = new Map<string, HTMLElement>();
    let buttons = new Map<string, HTMLButtonElement>();

    const buttonText = (m: OnDemand) => t(measuring === m.measurement ? "live.measuring" : "live.measure", { label: m.label });

    // The shared heart-rate tile draws the number. It redraws its body on every update, so the test
    // id of the number is put back after each one. With no reading the app keeps showing "--", as
    // every other empty value in it does (the tile's own placeholder is a dash).
    // Before the first reading above 0 the number says "measuring, about 30 s" while the heart-rate
    // measurement runs (the band takes about that long), the same on every device.
    let hrNotWorn = false;
    const tagHeartRate = () => {
      const big = hrWidget?.el.querySelector(".moq-w-big");
      big?.setAttribute("data-testid", "live-hr");
      if (!big || hrValue !== null) return;
      const running = !hrNotWorn && hub.active()?.measurement === MEASURE.heartRate;
      big.textContent = heartRateText(null, running);
      big.classList.toggle("live-warmup", running);
    };
    const heartRateProps = (): HeartRateProps => ({ bpm: hrValue, state: hrValue === null ? "idle" : "measuring" });

    function build(): void {
      hrWidget?.destroy();
      hrWidget = createHeartRate(heartRateProps(), { lang: widgetLang() });
      tagHeartRate();
      status = h("div", { class: "muted", "data-testid": "live-status" }, statusText());
      notice = h("div", { class: "muted", "data-testid": "live-notice" }, noticeText());

      steps = h("strong", { "data-testid": "live-steps" }, totals ? fmtNumber(totals.steps) : "--");
      calories = h("strong", { "data-testid": "live-calories" }, totals ? fmtNumber(Math.round(totals.calories)) : "--");
      distance = h("strong", { "data-testid": "live-distance" }, totals ? fmtNumber(totals.distance) : "--");
      const activityRow = capabilities.live_activity.available
        ? h(
            "div",
            { class: "row" },
            h("div", { class: "metric" }, steps, h("small", {}, t("live.stepsToday"))),
            h("div", { class: "metric" }, calories, h("small", {}, t("live.kcal"))),
            h("div", { class: "metric" }, distance, h("small", {}, t("live.metres"))),
          )
        : null;

      results = new Map();
      buttons = new Map();
      const onDemandRows = ON_DEMAND.filter((m) => capabilities[m.capability].available).map((m) => {
        const result = h("strong", { "data-testid": `live-${m.testId}` }, resultValues.get(m.measurement) ?? "--");
        const button = h(
          "button",
          { "data-testid": `measure-${m.testId}`, disabled: measuring !== null, onclick: () => void measure(m) },
          buttonText(m),
        );
        results.set(m.measurement, result);
        buttons.set(m.measurement, button);
        return h("div", { class: "metric" }, result, h("small", {}, m.unit ? `${m.label} (${m.unit})` : m.label), button);
      });

      const note = confidenceNote([
        [t("confidence.heartRate"), capabilities.live_heart_rate],
        ["SpO2", onDemandRows.length > 0 ? capabilities.live_spo2 : undefined],
        ["HRV", onDemandRows.length > 0 ? capabilities.live_hrv : undefined],
        [t("confidence.activity"), capabilities.live_activity.available ? capabilities.live_activity : undefined],
      ]);
      // what the spec leaves open is said, not filled in: the HRV unit, and how long a measurement
      // takes (the app's 45 s limit is its own)
      const footnote = h(
        "p",
        { class: "footnote", "data-testid": "live-confidence" },
        note
          ? [
              note,
              unknownFieldsNote([capabilities.live_heart_rate, onDemandRows.length > 0 ? capabilities.live_spo2 : undefined, onDemandRows.length > 0 ? capabilities.live_hrv : undefined, capabilities.live_activity]),
              t("live.hrvRaw"),
              onDemandRows.length > 0 ? t("live.timingNote", { seconds: ON_DEMAND_TIMEOUT_MS / 1000 }) : "",
            ]
              .filter(Boolean)
              .join(" ")
          : "",
      );

      fill(
        el,
        h(
          "section",
          { class: "card", "data-testid": "module-live" },
          // the card keeps an h2 like every other module, so the tile's own h3 sits under it
          h("h2", {}, t("module.live")),
          h("div", { class: "row" }, hrWidget.el, h("div", {}, status, notice)),
          activityRow,
          onDemandRows.length > 0 ? h("div", { class: "row", style: "margin-top:1rem" }, ...onDemandRows) : null,
          footnote,
        ),
      );
    }

    const setStatus = (text: () => string) => {
      statusText = text;
      status.textContent = text();
    };
    const setNotice = (text: () => string) => {
      noticeText = text;
      notice.textContent = text();
    };

    build();

    // --- readings

    const showHeartRate = (s: LiveSample) => {
      hrNotWorn = s.error === LIVE_ERROR.notWorn;
      if (s.error === LIVE_ERROR.notWorn) {
        hrValue = null;
        hrWidget?.update(heartRateProps());
        tagHeartRate();
        setStatus(() => t("live.notWorn"));
      } else if (s.error !== LIVE_ERROR.ok) {
        setStatus(() => t("live.readError", { error: String(s.error) }));
      } else if (s.value > 0) {
        hrValue = s.value;
        hrWidget?.update(heartRateProps());
        tagHeartRate();
        setStatus(() => t("live.bpmUpdated", { time: fmtTime(s.at) }));
      } else {
        // value 0: the warm-up answers; the number keeps saying it is measuring
        tagHeartRate();
        setStatus(() => t("live.waiting"));
      }
    };
    const last = hub.last(MEASURE.heartRate);
    if (last) showHeartRate(last);
    const showTotals = (a: { steps: number; calories: number; distance: number }) => {
      totals = a;
      steps.textContent = fmtNumber(a.steps);
      calories.textContent = fmtNumber(Math.round(a.calories));
      distance.textContent = fmtNumber(a.distance);
    };
    const known = hub.activity();
    if (known) showTotals(known);
    for (const m of ON_DEMAND) {
      const v = hub.last(m.measurement);
      if (v) {
        resultValues.set(m.measurement, String(v.value));
        results.get(m.measurement)?.replaceChildren(String(v.value));
      }
    }

    const offs = [
      hub.on("reading", (s) => {
        if (s.measurement === MEASURE.heartRate) showHeartRate(s);
      }),
      hub.on("activity", showTotals),
      hub.on("active", tagHeartRate),
      hub.on("preempted", ({ owner }) => {
        if (owner !== OWNER) return;
        stopMeasuring();
        setNotice(() => t("live.preempted"));
      }),
      hub.on("error", (message) => {
        setNotice(() => tm(message));
      }),
    ];

    // --- on-demand measurements

    function stopMeasuring(): void {
      measuring = null;
      if (measureTimer) clearTimeout(measureTimer);
      measureTimer = null;
      for (const [id, button] of buttons) {
        button.disabled = false;
        const m = ON_DEMAND.find((o) => o.measurement === id);
        button.textContent = t("live.measure", { label: m?.label ?? "" });
      }
    }

    async function backToHeartRate(): Promise<void> {
      try {
        await hub.acquire(MEASURE.heartRate, OWNER);
      } catch (err) {
        if (mounted) setNotice(() => errorLine(err));
      }
    }

    async function measure(m: OnDemand): Promise<void> {
      if (measuring) return;
      setNotice(() => "");
      measuring = m.measurement;
      for (const button of buttons.values()) button.disabled = true;
      await hub.release(OWNER);
      try {
        await hub.acquire(m.measurement, OWNER);
      } catch (err) {
        stopMeasuring();
        setNotice(err instanceof LiveBusy ? () => t("live.busy") : () => errorLine(err));
        if (mounted) await backToHeartRate();
        return;
      }
      setStatus(() => t("live.measuringStill", { label: m.label }));
      const done = async (value: number | null) => {
        off();
        if (!mounted || measuring !== m.measurement) return;
        stopMeasuring();
        if (value !== null) {
          resultValues.set(m.measurement, String(value));
          results.get(m.measurement)?.replaceChildren(String(value));
        } else {
          setNotice(() => t("live.noReading", { label: m.label }));
        }
        await hub.release(OWNER);
        await backToHeartRate();
      };
      const off = hub.on("reading", (s) => {
        if (s.measurement === m.measurement && s.error === LIVE_ERROR.ok && s.value > 0) void done(s.value);
      });
      measureTimer = setTimeout(() => void done(null), ON_DEMAND_TIMEOUT_MS);
      const button = buttons.get(m.measurement);
      if (button) button.textContent = buttonText(m);
    }

    void hub.acquire(MEASURE.heartRate, OWNER).catch((err: unknown) => {
      if (mounted) setNotice(() => errorLine(err));
    });

    redraw = build;
    teardown = () => {
      mounted = false;
      hrWidget?.destroy();
      hrWidget = null;
      for (const off of offs) off();
      if (measureTimer) clearTimeout(measureTimer);
      void hub.release(OWNER);
    };
  },

  unmount() {
    teardown?.();
    teardown = null;
    redraw = null;
  },

  relabel() {
    redraw?.();
  },
};

export default live;
