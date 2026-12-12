// Today: the first screen. Three score rings (recovery, effort, rest), the live heart rate (the
// existing live module, embedded), alerts about the device, and one card per part of the day
// (activity, sleep, resting heart rate, workouts, temperature, SpO2) that the person can reorder.
//
// Reading: on the twin the last days are read when the screen opens, one command at a time; on a
// real device nothing is read until the person presses the button. What was read is kept in memory
// for the length of the connection. A failed read is shown on its card; nothing here throws.
// Everything the person chooses (card order, goals, alert limits) stays on this device.

import { measuresFor, type ScoreProfile } from "@moq1/sdk";
import { createMetricCard, createScoreRings, type WidgetHandle, type MetricCardProps, type ScoreRingsProps } from "@moq1/widgets";
import { fill, h } from "../../dom";
import { t, tm } from "../../i18n";
import type { Session } from "../../session";
import { computeAlerts } from "../../today/alerts";
import { buildCard, scoreRings, type CardEnv, type Destroyable } from "../../today/card-views";
import { CARD_NAME, brandCards, moveCard, resolveCards, sourcesFor, visibleCards, type CardId } from "../../today/cards";
import { groupMeasures } from "../../today/measures";
import { TodayData } from "../../today/model";
import { widgetLang } from "../../widgets";
import live from "../live";
import type { FeatureModule, ModuleContext } from "../types";

const dataBySession = new WeakMap<Session, TodayData>();
const lastPacket = new WeakMap<Session, { at: number }>();

/** What was read on this connection: it outlives a switch of tab and is dropped with the session. */
function dataOf(session: Session): TodayData {
  let d = dataBySession.get(session);
  if (!d) {
    d = new TodayData();
    dataBySession.set(session, d);
  }
  return d;
}

/** When the session last decoded a packet: counted from the first time this screen sees the session. */
function packetClock(session: Session): { at: number } {
  let c = lastPacket.get(session);
  if (!c) {
    const clock = { at: Date.now() };
    lastPacket.set(session, clock);
    session.on("packet", () => {
      clock.at = Date.now();
    });
    c = clock;
  }
  return c;
}

const ALERT_REFRESH_MS = 30_000;

let teardown: (() => void) | null = null;
let redraw: (() => void) | null = null;

const today: FeatureModule = {
  id: "today",
  get title() {
    return t("module.today");
  },
  requires: [],

  mount(el: HTMLElement, ctx: ModuleContext) {
    const { session, brand, capabilities, prefs, store } = ctx;
    const real = session.transport.kind === "ble";
    const data = dataOf(session);
    const clock = packetClock(session);
    let mounted = true;
    let editing = false;
    let ringsWidget: Destroyable | null = null;
    let cardWidgets: Destroyable[] = [];

    // --- the fixed skeleton: only the parts inside it are drawn again
    const alertsEl = h("div", { class: "today-alerts", role: "region", "data-testid": "today-alerts" });
    const onboardEl = h("div", { "data-testid": "today-onboarding-slot" });
    const ringsEl = h("div", { class: "today-rings", role: "region", "data-testid": "today-rings" });
    const liveSlot = h("div", { class: "today-live", "data-testid": "today-live" });
    const barEl = h("div", { class: "today-bar" });
    const cardsEl = h("ul", { class: "today-cards", "data-testid": "today-cards" });
    const measuresEl = h("details", { class: "about today-measures", "data-testid": "today-measures" });
    fill(
      el,
      h(
        "section",
        { class: "today", "data-testid": "module-today" },
        alertsEl,
        onboardEl,
        h("div", { class: "today-grid" }, h("div", { class: "today-side" }, ringsEl, liveSlot), h("div", { class: "today-main" }, barEl, cardsEl, measuresEl)),
      ),
    );

    // the embedded live module keeps its test ids, labels and behaviour; it is the same module
    const embedLive = brand.features.includes("live") && capabilities.live_heart_rate.available;
    if (embedLive) {
      try {
        live.mount(liveSlot, ctx);
      } catch (err) {
        liveSlot.replaceChildren(h("p", { class: "banner error" }, t("module.failed", { title: live.title, message: String(err) })));
      }
    }

    // --- what to show
    const order = (): CardId[] => resolveCards(brandCards(brand), prefs.order());
    const shown = (): CardId[] => visibleCards(order(), capabilities);
    const sources = () => sourcesFor(shown(), capabilities);
    const env = (): CardEnv => ({
      data,
      goals: prefs.goals(),
      capabilities,
      items: store.list(),
      now: new Date(),
      simulated: !real,
      real,
    });
    const profile = (): ScoreProfile => ({ age: null, sex: null, hr_max: brand.workout.maxHr, resting_hr: null, sleep_need_min: prefs.goals().sleepMin });
    const reading = () => sources().some((s) => data.status[s].state === "loading");
    const read = () => void data.read(session, sources());

    // --- drawing

    function paintAlerts(): void {
      const alerts = computeAlerts({
        conditions: session.conditions(),
        linkUp: session.isLinkUp(),
        lastPacketAt: clock.at,
        now: Date.now(),
        settings: prefs.alerts(),
      });
      alertsEl.setAttribute("aria-label", t("today.alerts.aria"));
      alertsEl.hidden = alerts.length === 0;
      fill(
        alertsEl,
        ...alerts.map((a) =>
          h(
            "div",
            { class: `banner ${a.level}`, "data-testid": `today-alert-${a.id}`, role: a.level === "error" ? "alert" : "status" },
            h("span", {}, h("strong", {}, tm(a.what)), " ", tm(a.todo)),
          ),
        ),
      );
    }

    function paintOnboarding(): void {
      if (prefs.onboardingDismissed()) {
        onboardEl.replaceChildren();
        return;
      }
      fill(
        onboardEl,
        h(
          "section",
          { class: "card today-onboarding", "data-testid": "today-onboarding" },
          h("h2", {}, t("today.onboarding.title")),
          h("ul", {}, h("li", {}, t("today.onboarding.live")), h("li", {}, t("today.onboarding.scores")), h("li", {}, t("today.onboarding.measures"))),
          h(
            "div",
            { class: "row" },
            h(
              "button",
              {
                "data-testid": "today-onboarding-measures",
                onclick: () => {
                  measuresEl.open = true;
                  measuresEl.scrollIntoView?.({ block: "start" });
                  measuresEl.querySelector<HTMLElement>("summary")?.focus();
                },
              },
              t("today.onboarding.open"),
            ),
            h("button", { class: "primary", "data-testid": "today-onboarding-dismiss", onclick: () => prefs.dismissOnboarding() }, t("today.onboarding.dismiss")),
          ),
        ),
      );
    }

    function paintRings(): void {
      ringsWidget?.destroy();
      ringsEl.setAttribute("aria-label", t("today.scores.title"));
      const props: ScoreRingsProps = scoreRings({ data, capabilities }, profile());
      const w: WidgetHandle<ScoreRingsProps> = createScoreRings(props, { lang: widgetLang() });
      ringsWidget = w;
      fill(ringsEl, w.el);
    }

    function paintBar(): void {
      const busy = reading();
      const items: (HTMLElement | null)[] = [];
      // a real device: the button reads what is not read yet (it also carries on after a tab switch)
      if (real && !busy && data.pending(sources())) {
        items.push(
          h("button", { class: "primary", "data-testid": "today-read", onclick: read }, t("today.read.button")),
          h("p", { class: "muted today-hint", "data-testid": "today-read-hint" }, t("today.read.hintReal")),
        );
      } else if (busy) {
        items.push(h("span", { class: "muted", role: "status", "data-testid": "today-reading" }, t("today.reading")));
      } else {
        items.push(
          h(
            "button",
            {
              "data-testid": "today-reread",
              onclick: () => {
                data.reset();
                read();
              },
            },
            t("today.read.again"),
          ),
        );
      }
      items.push(
        h(
          "button",
          { class: "today-edit", "data-testid": "today-edit", "aria-pressed": String(editing), onclick: () => ((editing = !editing), paintCards(), paintBar()) },
          t(editing ? "today.edit.done" : "today.edit"),
        ),
      );
      fill(barEl, ...items);
    }

    function paintCards(): void {
      const focused = cardsEl.contains(document.activeElement) ? document.activeElement?.getAttribute("data-testid") : null;
      for (const w of cardWidgets) w.destroy();
      cardWidgets = [];
      cardsEl.setAttribute("aria-label", t("today.cards.aria"));
      const e = env();
      const list = shown();
      fill(
        cardsEl,
        ...list.map((card, i) => {
          const built = buildCard(card, e);
          cardWidgets.push(...built.widgets);
          const props: MetricCardProps = built.props;
          const widget = createMetricCard(props, { lang: widgetLang() });
          cardWidgets.push(widget);
          const name = t(CARD_NAME[card]);
          const move = (by: -1 | 1) => {
            const next = moveCard(list, i, by);
            prefs.setOrder([...next, ...order().filter((c) => !next.includes(c))]);
          };
          return h(
            "li",
            { class: "today-card", "data-card": card, "data-testid": `today-card-${card}` },
            widget.el,
            editing
              ? h(
                  "div",
                  { class: "today-move" },
                  h("button", { "data-testid": `today-up-${card}`, "aria-label": t("today.move.up", { name }), disabled: i === 0, onclick: () => move(-1) }, "↑"),
                  h("button", { "data-testid": `today-down-${card}`, "aria-label": t("today.move.down", { name }), disabled: i === list.length - 1, onclick: () => move(1) }, "↓"),
                )
              : null,
          );
        }),
      );
      if (focused) {
        let again = cardsEl.querySelector<HTMLButtonElement>(`[data-testid="${focused}"]`);
        if (again?.disabled) again = cardsEl.querySelector<HTMLButtonElement>(`[data-testid="${focused.replace(/^today-(up|down)-/, (_m, d: string) => `today-${d === "up" ? "down" : "up"}-`)}"]`);
        again?.focus();
      }
    }

    function paintMeasures(): void {
      const open = measuresEl.open;
      const deviceId = ctx.target.deviceId;
      const groups = groupMeasures(deviceId ? measuresFor(deviceId) : [], session.supportFields(), { medical: brand.medicalMeasures });
      const row = (m: (typeof groups.verified)[number]) =>
        h(
          "li",
          { class: "measure-row", "data-testid": `today-measure-${m.key}` },
          h(
            "div",
            { class: "measure-head" },
            h("strong", {}, t(`measures.${m.key}.name` as const)),
            h("span", { class: `chip ${m.verified ? "verified" : "unverified"}` }, t(m.verified ? "measures.chip.verified" : "measures.chip.unverified")),
            m.tags.estimate ? h("span", { class: "chip estimate" }, t("measures.tag.estimate")) : null,
          ),
          h("p", { class: "muted" }, t(`measures.${m.key}.line` as const)),
        );
      const group = (id: string, title: string, rows: HTMLElement[]) =>
        h("section", { "data-testid": `today-measures-${id}` }, h("h4", {}, title), rows.length > 0 ? h("ul", { class: "measure-list" }, ...rows) : h("p", { class: "muted" }, t("today.measures.none")));
      fill(
        measuresEl,
        h("summary", { "data-testid": "today-measures-summary" }, t("today.measures.summary")),
        h("p", { class: "muted" }, t("today.measures.hint")),
        groups.verified.concat(groups.unverified).some((m) => m.tags.estimate) ? h("p", { class: "banner warning", role: "note" }, t("measures.disclaimer")) : null,
        group("verified", t("today.measures.verified"), groups.verified.map(row)),
        group("unverified", t("today.measures.unverified"), groups.unverified.map(row)),
        group(
          "absent",
          t("today.measures.absent"),
          groups.absent.map((key) => h("li", { class: "measure-row", "data-testid": `today-absent-${key}` }, h("strong", {}, t(`measures.${key}.name` as const)))),
        ),
      );
      measuresEl.open = open;
    }

    const paintData = () => {
      if (!mounted) return;
      paintRings();
      paintCards();
      paintBar();
    };
    const paintAll = () => {
      paintAlerts();
      paintOnboarding();
      paintMeasures();
      paintData();
    };
    paintAll();

    // --- what makes it change
    const offs = [
      data.onChange(paintData),
      prefs.onChange(() => {
        if (mounted) paintAll();
      }),
      store.onChange(() => {
        if (mounted) paintCards();
      }),
      session.on("conditions", () => mounted && paintAlerts()),
      session.on("link", () => mounted && paintAlerts()),
    ];
    const timer = setInterval(paintAlerts, ALERT_REFRESH_MS);

    // the twin is read as the screen opens; a real device only when the person asks
    if (!real) read();

    redraw = () => {
      paintAll();
      live.relabel?.();
    };
    teardown = () => {
      mounted = false;
      clearInterval(timer);
      for (const off of offs) off();
      data.cancel();
      ringsWidget?.destroy();
      ringsWidget = null;
      for (const w of cardWidgets) w.destroy();
      cardWidgets = [];
      if (embedLive) live.unmount();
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

export default today;
