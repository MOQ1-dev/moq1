// The preview cards the templates brought: four come from the shared widgets (streak, team
// leaderboard, check-in, device status) and the rest are small studio cards drawn in the widgets'
// own classes (moq-w-*), so they follow the theme and the brand like the widgets do.
//
// Every card is display only: `props(id)` reads the twin's state (snapshot, step slots, sleep log)
// and the studio pushes the result into `update`. The cards never send protocol bytes. The few
// choices a card keeps (consent, joined the challenge, routine ticks, a breathing session) live in
// `CardState`, in memory, like the rest of the studio's preview.
//
// Sample people (clients, classmates, colleagues) are made up and say so. Wellness only.

import type { Snapshot, TwinHost } from "@moq1/twin";
import {
  createCheckIn,
  createDeviceStatus,
  createGoalProgress,
  createStreak,
  createTeamLeaderboard,
  icon,
  type Lang as WidgetLang,
  type LeaderboardRow,
  type WidgetHandle,
} from "@moq1/widgets";
import { h } from "../dom.ts";
import type { Key } from "./i18n.ts";

/** A module in the preview: a shared widget or a studio card. `key` is the last props drawn. */
export interface Mounted {
  el: HTMLElement;
  key: string;
  update(props: unknown): void;
  setLang(lang: WidgetLang): void;
  destroy(): void;
}

/** The choices the cards keep while the studio is open (never in the link, never sent). */
export interface CardState {
  consentAgreed: boolean;
  consentJoined: boolean;
  teamJoined: boolean;
  checkedInAt: string | null;
  routine: Set<string>;
  breathing: { startedAt: number; startBpm: number } | null;
  exported: { bytes: number; at: string } | null;
}

export function freshCardState(): CardState {
  return {
    consentAgreed: false,
    consentJoined: false,
    teamJoined: false,
    checkedInAt: null,
    routine: new Set(),
    breathing: null,
    exported: null,
  };
}

export interface CardCtx {
  /** the preview's words (the app language) */
  at(key: Key, p?: Record<string, string | number>): string;
  host(): TwinHost | null;
  snap(): Snapshot | null;
  locale(): string;
  /** the maximum heart rate the zones are percentages of (the template's brand file, else 190) */
  maxHr(): number;
  /** true when the study-consent module is on: sessions and export wait for it */
  consentGates(): boolean;
  state: CardState;
  /** redraw every card now (after a click) */
  refresh(): void;
  play(recording: string, speed: number): void;
}

export const STEP_GOAL = 8000;
export const MINUTES_GOAL = 60;
const CLASS_SIZE = 24;
const ROUTINE = ["screens", "lights", "bedtime", "wind"] as const;
const BREATH_IN_S = 4;
const BREATH_CYCLE_S = 10;

// --- reading the twin

function twinState(ctx: CardCtx) {
  return ctx.host()?.twin.state ?? null;
}

function daySteps(ctx: CardCtx, day: number): number {
  return (twinState(ctx)?.step_days.get(day) ?? []).reduce((n, s) => n + s.steps, 0);
}

/** Active minutes today: the 15-minute step slots with any activity. An estimate, labelled so. */
function activeMinutes(ctx: CardCtx): number {
  const st = twinState(ctx);
  if (!st) return 0;
  return st.activeSlots(st.today()).length * 15;
}

/** Zone 1 starts at 50% of the maximum, zone 5 at 90%; integer maths, so 60% is zone 2 exactly. */
export function zoneOf(bpm: number, max: number): number {
  return Math.max(0, Math.min(5, Math.floor((bpm * 10) / max) - 4));
}

/** A made-up number that stays the same for a day and a seat (sample people, never real ones). */
function sample(day: number, seat: number, lo: number, span: number): number {
  const x = Math.sin(day * 12.9898 + seat * 78.233) * 43758.5453;
  return lo + Math.floor((x - Math.floor(x)) * span);
}

// --- props per card (JSON-comparable: the studio redraws a card only when they change)

export function cardProps(id: string, ctx: CardCtx): unknown {
  const s = ctx.snap();
  const st = twinState(ctx);
  if (!s || !st) return undefined;
  const today = st.today();
  const cs = ctx.state;
  switch (id) {
    case "streak": {
      const reached = (day: number) => daySteps(ctx, day) >= STEP_GOAL;
      const week = Array.from({ length: 7 }, (_, i) => reached(today - 6 + i));
      let days = 0;
      for (let d = reached(today) ? today : today - 1; reached(d); d--) days++;
      let best = 0;
      let run = 0;
      let prev: number | null = null;
      const known = [...st.step_days.keys()].sort((a, b) => a - b);
      for (const d of known) {
        // a day with no data breaks the run
        run = reached(d) ? (prev !== null && d === prev + 1 ? run + 1 : 1) : 0;
        prev = d;
        best = Math.max(best, run);
      }
      return { days, best: Math.max(best, days), week, today: new Date(today * 86_400_000).toISOString().slice(0, 10) };
    }
    case "team": {
      const rows: LeaderboardRow[] = [1, 2, 3, 4].map((n) => ({ name: ctx.at("colleague", { n }), steps: sample(today, n, 4000, 9000) }));
      if (cs.teamJoined) rows.push({ name: ctx.at("clientsYou"), steps: s.steps, you: true });
      return { rows, joined: cs.teamJoined };
    }
    case "checkin":
      return { checkedIn: cs.checkedInAt !== null, at: cs.checkedInAt ?? undefined };
    case "device":
      return { battery: s.battery, charging: s.charging, worn: s.worn, link: s.link_up ? "connected" : "disconnected" };
    case "zones": {
      const max = ctx.maxHr();
      return { bpm: s.link_up ? s.heart_rate : null, max, zone: s.link_up ? zoneOf(s.heart_rate, max) : null };
    }
    case "clients": {
      const max = ctx.maxHr();
      const t = ctx.host()?.now() ?? 0;
      const people = [
        { who: ctx.at("clientsYou"), bpm: s.link_up ? s.heart_rate : null, live: true },
        { who: ctx.at("clientSample", { n: 1 }), bpm: 128 + Math.round(6 * Math.sin(t / 7)), live: false },
        { who: ctx.at("clientSample", { n: 2 }), bpm: 104 + Math.round(5 * Math.sin(t / 5 + 1)), live: false },
      ];
      return { rows: people.map((p) => ({ ...p, zone: p.bpm === null ? null : zoneOf(p.bpm, max) })) };
    }
    case "minutes":
      return { label: ctx.at("minutesLabel"), value: activeMinutes(ctx), goal: MINUTES_GOAL, unit: ctx.at("minutesUnit") };
    case "class": {
      const minutes = [activeMinutes(ctx), ...Array.from({ length: CLASS_SIZE - 1 }, (_, i) => sample(today, i + 1, 15, 70))];
      const total = minutes.reduce((a, b) => a + b, 0);
      return {
        pupils: CLASS_SIZE,
        total,
        average: Math.round(total / CLASS_SIZE),
        reached: minutes.filter((m) => m >= MINUTES_GOAL).length,
      };
    }
    case "routine":
      return { done: ROUTINE.filter((r) => cs.routine.has(r)) };
    case "weekly": {
      const nights = st.sleep_log.filter((n) => n.day > today - 7 && n.day <= today);
      const asleep = nights.map((n) => n.stages.reduce((a, [name, m]) => (name === "awake" ? a : a + m), 0));
      const avgSleep = asleep.length ? Math.round(asleep.reduce((a, b) => a + b, 0) / asleep.length) : 0;
      const past = Array.from({ length: 7 }, (_, i) => today - 7 + i).filter((d) => st.step_days.has(d));
      const avgSteps = past.length ? Math.round(past.reduce((a, d) => a + daySteps(ctx, d), 0) / past.length) : 0;
      return { nights: nights.length, avgSleep, avgSteps };
    }
    case "breathing": {
      const b = cs.breathing;
      const now = ctx.host()?.now() ?? 0;
      const phase = b ? ((now - b.startedAt) % BREATH_CYCLE_S < BREATH_IN_S ? "in" : "out") : null;
      return { running: b !== null, phase, bpm: s.link_up ? s.heart_rate : null, startBpm: b?.startBpm ?? null };
    }
    case "consent":
      return { agreed: cs.consentAgreed, joined: cs.consentJoined };
    case "sessions": {
      const playing = s.recording && !s.recording.finished ? s.recording.name : null;
      return { gated: ctx.consentGates() && !cs.consentJoined, names: s.recordings, playing };
    }
    case "export":
      return { gated: ctx.consentGates() && !cs.consentJoined, done: cs.exported };
    default:
      return undefined;
  }
}

// --- drawing

type IconName = Parameters<typeof icon>[0];

function head(name: IconName, title: string): HTMLElement {
  const hd = h("div", { class: "moq-w-head" }, icon(name, { size: 20 }));
  hd.append(h("h3", { class: "moq-w-title" }, title));
  return hd;
}

/** A studio card: `draw(props)` rebuilds its body; the language comes from ctx.at at draw time. */
function studioCard(id: string, iconName: IconName, titleKey: Key, ctx: CardCtx, draw: (p: any) => Node[]): Mounted {
  const el = h("article", { class: `moq-w st-card st-${id}`, "data-testid": `st-card-${id}` });
  let last: unknown = cardProps(id, ctx);
  const paint = () => {
    // keep the focus on a button across a redraw (keyboard users stay where they were)
    const focused = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    el.replaceChildren(head(iconName, ctx.at(titleKey)), ...(last === undefined ? [] : draw(last)));
    if (focused) {
      // the same control, else the card's first control (join becomes leave, play becomes playing)
      const again = el.querySelector(`[data-key="${focused}"]`) ?? el.querySelector("button, input");
      (again as HTMLElement | null)?.focus();
    }
  };
  paint();
  return {
    el,
    key: "",
    update: (p) => {
      last = p;
      paint();
    },
    setLang: () => paint(),
    destroy: () => el.remove(),
  };
}

function line(text: string, cls = "moq-w-body"): HTMLElement {
  return h("p", { class: cls }, text);
}

function button(key: string, text: string, onclick: () => void, extra: Record<string, string | boolean> = {}): HTMLButtonElement {
  return h("button", { type: "button", "data-key": key, class: "st-card-btn", onclick, ...extra }, text);
}

function wrapWidget<P>(w: WidgetHandle<P>): Mounted {
  return { el: w.el, key: "", update: (p) => w.update(p as Partial<P>), setLang: (l) => w.setLang(l), destroy: () => w.destroy() };
}

export function mountCard(id: string, ctx: CardCtx, lang: WidgetLang): Mounted | null {
  const nf = (n: number) => new Intl.NumberFormat(ctx.locale(), { maximumFractionDigits: 0 }).format(n);
  const cs = ctx.state;
  switch (id) {
    case "streak":
      return wrapWidget(createStreak({ days: 0 }, { lang }));
    case "device":
      return wrapWidget(createDeviceStatus({ battery: null, link: "connecting" }, { lang }));
    case "checkin": {
      const w = createCheckIn(
        {
          checkedIn: false,
          onCheckIn: () => {
            cs.checkedInAt = new Date().toISOString();
            ctx.refresh();
          },
        },
        { lang },
      );
      const note = line(ctx.at("checkinShared"), "moq-w-body st-card-note");
      const el = h("div", { class: "st-card-stack", "data-testid": "st-card-checkin" }, w.el, note);
      return {
        el,
        key: "",
        update: (p) => w.update(p as object),
        setLang: (l) => {
          w.setLang(l);
          note.textContent = ctx.at("checkinShared");
        },
        destroy: () => {
          w.destroy();
          el.remove();
        },
      };
    }
    case "team": {
      const w = createTeamLeaderboard({ rows: [] }, { lang });
      // built once and updated in place: the board redraws on every step reading, the button must not
      const note = line("", "moq-w-body st-card-note");
      const btn = button("join", "", () => {
        cs.teamJoined = !cs.teamJoined;
        ctx.refresh();
      });
      const foot = h("div", { class: "st-card-foot" }, note, btn);
      const el = h("div", { class: "st-card-stack", "data-testid": "st-card-team" }, w.el, foot);
      const drawFoot = () => {
        note.textContent = ctx.at("teamOptIn");
        btn.dataset.key = cs.teamJoined ? "leave" : "join";
        btn.textContent = ctx.at(cs.teamJoined ? "teamLeave" : "teamJoin");
      };
      drawFoot();
      return {
        el,
        key: "",
        update: (p) => {
          w.update({ rows: (p as { rows: LeaderboardRow[] }).rows });
          drawFoot();
        },
        setLang: (l) => {
          w.setLang(l);
          drawFoot();
        },
        destroy: () => {
          w.destroy();
          el.remove();
        },
      };
    }
    case "minutes": {
      const w = createGoalProgress({ label: ctx.at("minutesLabel"), value: 0, goal: MINUTES_GOAL, unit: ctx.at("minutesUnit") }, { lang });
      w.el.dataset.testid = "st-card-minutes";
      return wrapWidget(w);
    }
    case "zones":
      return studioCard(id, "lightning", "mod_zones", ctx, (p: { bpm: number | null; max: number; zone: number | null }) => {
        const list = h("ol", { class: "st-zones-list" });
        for (let n = 1; n <= 5; n++) {
          const lo = Math.round(p.max * (0.4 + 0.1 * n));
          const hi = Math.round(p.max * (0.5 + 0.1 * n));
          const row = h(
            "li",
            { "data-zone": n, "aria-current": p.zone === n ? "true" : null },
            h("span", {}, ctx.at("zoneRow", { n, name: ctx.at(`zone_${n}` as Key) })),
            h("span", { class: "st-num" }, ctx.at("zoneRange", { lo, hi })),
          );
          list.append(row);
        }
        const now = p.zone === null ? "" : p.zone === 0 ? ctx.at("zoneBelow") : ctx.at("zoneNow", { n: p.zone });
        return [
          h("p", { class: "moq-w-big st-zone-now", "data-zone": p.zone ?? "" }, now),
          list,
          line(ctx.at("zonesNote", { max: p.max }), "moq-w-body st-card-note"),
        ];
      });
    case "clients":
      return studioCard(id, "users-three", "mod_clients", ctx, (p: { rows: { who: string; bpm: number | null; zone: number | null; live: boolean }[] }) => {
        const list = h("ul", { class: "st-rows" });
        for (const r of p.rows) {
          list.append(
            h(
              "li",
              { "data-live": r.live ? "true" : null, "data-zone": r.zone ?? "" },
              h("span", {}, r.who),
              h("span", { class: "st-num" }, r.bpm === null ? "--" : `${r.bpm} · ${r.zone ? ctx.at("zoneRow", { n: r.zone, name: ctx.at(`zone_${r.zone}` as Key) }) : ctx.at("zoneBelow")}`),
            ),
          );
        }
        return [list, line(ctx.at("clientsNote"), "moq-w-body st-card-note")];
      });
    case "class":
      return studioCard(id, "hand-waving", "mod_class", ctx, (p: { pupils: number; total: number; average: number; reached: number }) => [
        h("p", { class: "moq-w-big st-num", "data-testid": "st-class-total" }, nf(p.total)),
        line(ctx.at("classTotal", { n: nf(p.total) })),
        line(ctx.at("classPupils", { n: p.pupils })),
        line(ctx.at("classAverage", { n: nf(p.average) })),
        line(ctx.at("classReached", { n: p.reached, total: p.pupils, goal: MINUTES_GOAL })),
        line(ctx.at("classNote"), "moq-w-body st-card-note"),
      ]);
    case "routine":
      return studioCard(id, "moon", "mod_routine", ctx, (p: { done: string[] }) => {
        const list = h("ul", { class: "st-checks" });
        for (const r of ROUTINE) {
          const boxId = `st-routine-${r}-${Math.random().toString(36).slice(2, 7)}`;
          const box = h("input", { type: "checkbox", id: boxId, "data-key": `routine-${r}`, checked: p.done.includes(r) });
          box.addEventListener("change", () => {
            if (box.checked) cs.routine.add(r);
            else cs.routine.delete(r);
            ctx.refresh();
          });
          list.append(h("li", {}, box, h("label", { for: boxId }, ctx.at(`routine_${r}` as Key, { time: "22:30" }))));
        }
        return [list, line(ctx.at("routineDone", { n: p.done.length, total: ROUTINE.length }), "moq-w-body st-card-note")];
      });
    case "weekly":
      return studioCard(id, "list", "mod_weekly", ctx, (p: { nights: number; avgSleep: number; avgSteps: number }) => [
        line(ctx.at("weeklyNights", { n: p.nights })),
        line(ctx.at("weeklySleep", { h: Math.floor(p.avgSleep / 60), m: p.avgSleep % 60 })),
        line(ctx.at("weeklySteps", { n: nf(p.avgSteps) })),
        line(ctx.at("weeklyNote"), "moq-w-body st-card-note"),
      ]);
    case "breathing": {
      // updated in place, not rebuilt: rebuilding would restart the circle's animation on every reading
      type P = { running: boolean; phase: string | null; bpm: number | null; startBpm: number | null };
      const el = h("article", { class: "moq-w st-card st-breathing", "data-testid": "st-card-breathing" });
      const title = h("h3", { class: "moq-w-title" });
      const circle = h("div", { class: "st-breath", "data-phase": "idle", "aria-hidden": "true" });
      const say = h("p", { class: "moq-w-big st-breath-text", "aria-live": "polite" });
      const from = line("");
      const btn = button("start", "", () => {
        const s = ctx.snap();
        if (cs.breathing) cs.breathing = null;
        else if (s?.link_up) cs.breathing = { startedAt: ctx.host()?.now() ?? 0, startBpm: s.heart_rate };
        else return; // no reading to start from: the band is not connected
        ctx.refresh();
      });
      const hd = h("div", { class: "moq-w-head" }, icon("wave-sine", { size: 20 }), title);
      el.append(hd, circle, say, from, btn);
      let last = cardProps(id, ctx) as P | undefined;
      const paint = () => {
        const p = last ?? { running: false, phase: null, bpm: null, startBpm: null };
        title.textContent = ctx.at("mod_breathing");
        if (circle.dataset.phase !== (p.phase ?? "idle")) circle.dataset.phase = p.phase ?? "idle";
        say.textContent = p.phase === "in" ? ctx.at("breatheIn") : p.phase === "out" ? ctx.at("breatheOut") : ctx.at("breatheIdle");
        const showFrom = p.running && p.bpm !== null && p.startBpm !== null;
        from.hidden = !showFrom;
        from.textContent = showFrom ? ctx.at("breatheFrom", { start: p.startBpm as number, now: p.bpm as number }) : "";
        btn.dataset.key = p.running ? "stop" : "start";
        btn.textContent = ctx.at(p.running ? "breatheStop" : "breatheStart");
      };
      paint();
      return {
        el,
        key: "",
        update: (p) => {
          last = p as P;
          paint();
        },
        setLang: () => paint(),
        destroy: () => el.remove(),
      };
    }
    case "consent":
      return studioCard(id, "check-circle", "mod_consent", ctx, (p: { agreed: boolean; joined: boolean }) => {
        if (p.joined) {
          return [
            line(ctx.at("consentJoined"), "moq-w-body st-card-ok"),
            button("leave", ctx.at("consentLeave"), () => {
              cs.consentJoined = false;
              cs.consentAgreed = false;
              cs.exported = null;
              ctx.refresh();
            }),
          ];
        }
        const boxId = `st-consent-${Math.random().toString(36).slice(2, 7)}`;
        const box = h("input", { type: "checkbox", id: boxId, "data-key": "agree", checked: p.agreed });
        box.addEventListener("change", () => {
          cs.consentAgreed = box.checked;
          ctx.refresh();
        });
        return [
          line(ctx.at("consentBody")),
          h("p", { class: "st-check" }, box, h("label", { for: boxId }, ctx.at("consentAgree"))),
          button(
            "join",
            ctx.at("consentJoin"),
            () => {
              if (!cs.consentAgreed) return;
              cs.consentJoined = true;
              ctx.refresh();
            },
            p.agreed ? {} : { disabled: true },
          ),
        ];
      });
    case "sessions":
      return studioCard(id, "play", "mod_sessions", ctx, (p: { gated: boolean; names: string[]; playing: string | null }) => {
        if (p.gated) return [line(ctx.at("needsConsent"), "moq-w-body st-card-note")];
        const list = h("ul", { class: "st-rows" });
        for (const name of p.names) {
          const playing = p.playing === name;
          list.append(
            h(
              "li",
              { "data-recording": name, "data-playing": playing ? "true" : null },
              h("span", {}, name),
              playing
                ? h("span", { class: "st-num" }, ctx.at("sessionPlaying"))
                : button(`play-${name}`, ctx.at("sessionPlay", { rec: name }), () => ctx.play(name, 10)),
            ),
          );
        }
        return [list, line(ctx.at("sessionsNote"), "moq-w-body st-card-note")];
      });
    case "export":
      return studioCard(id, "browser", "mod_export", ctx, (p: { gated: boolean; done: { bytes: number; at: string } | null }) => {
        if (p.gated) return [line(ctx.at("needsConsent"), "moq-w-body st-card-note")];
        const out: Node[] = [
          line(ctx.at("exportBody")),
          button("export", ctx.at("exportButton"), () => exportData(ctx)),
        ];
        if (p.done) out.push(line(ctx.at("exportDone", { n: nf(p.done.bytes), time: p.done.at }), "moq-w-body st-card-ok"));
        return out;
      });
    default:
      return null;
  }
}

/** Build the export in the browser and hand it to the user as a download. Nothing leaves the page. */
function exportData(ctx: CardCtx): void {
  const host = ctx.host();
  const s = ctx.snap();
  if (!host || !s) return;
  const st = host.twin.state;
  const data = {
    schema: "moq1.studio.export.v1",
    simulated: true,
    device: s.device,
    exported_at: new Date().toISOString(),
    today: { steps: s.steps, calories: s.calories, distance_m: s.distance, heart_rate: s.heart_rate },
    nights: st.sleep_log.slice(0, 7).map((n) => ({ day: n.day, stages: n.stages })),
  };
  const text = JSON.stringify(data, null, 2);
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: "wellness-export.json", class: "st-hidden-link" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  ctx.state.exported = {
    bytes: blob.size,
    at: new Intl.DateTimeFormat(ctx.locale(), { timeStyle: "short" }).format(new Date()),
  };
  ctx.refresh();
}
