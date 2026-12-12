// The device controls panel ([C], its own chunk): simulated events for the twin. A touch (single, double,
// long press), putting the device on or off the wrist, and the app asking the device to vibrate or blink
// (sent through the app's client, so it shows in the packet log as an "in" row). Under them, the last few
// things that reached the app. All simulated: none of it is checked on a real device.

import type { Decoded } from "@moq1/sdk";
import type { HostEvent, TwinHost } from "@moq1/twin";
import { h } from "./dom.ts";
import type { Lang } from "./lang.ts";
import type { PanelContext, PanelHandle } from "./panels.ts";
import { deviceSpec } from "./session.ts";
import { ct, type Key } from "./controls/i18n.ts";
import "./controls/controls.css";

const TOUCHES = ["single", "double", "long_press"] as const;
const KEEP = 5;
const RETRY_MS = 400;

interface Seen {
  time: string;
  text: Key;
  event?: string;
}

export function createControls(root: HTMLElement, ctx: PanelContext): PanelHandle {
  let lang: Lang = ctx.lang;
  let deviceId = ctx.deviceId;
  let disposed = false;
  let host: TwinHost | null = null;
  let off: (() => void) | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  const seen: Seen[] = [];
  const t = (key: Key, params?: Record<string, string | number>) => ct(lang, key, params);

  const hasBlink = () => {
    try {
      return deviceSpec(deviceId as Parameters<typeof deviceSpec>[0]).commands.some((c) => c.name === "blink");
    } catch {
      return false;
    }
  };

  const err = h("p", { class: "ct-err", role: "alert", "data-testid": "ctl-err" });
  const worn = h("input", { type: "checkbox", role: "switch", "data-testid": "ctl-worn" });
  const wornText = h("span", {});
  const held = h("small", { class: "ct-note", hidden: true });
  const list = h("ul", { class: "ct-seen", "aria-live": "polite", "data-testid": "ctl-seen" });
  const section = h("section", { class: "ct", "aria-labelledby": "ct-heading", "data-testid": "controls" });

  /** A twin action: a refusal is shown in words, not thrown. */
  const run = (action: (host: TwinHost) => void | Promise<void>): void => {
    err.textContent = "";
    if (!host) {
      err.textContent = t("noTwin");
      return;
    }
    const refuse = (e: unknown) => {
      err.textContent = t("refused", { message: e instanceof Error ? e.message : String(e) });
    };
    try {
      const out = action(host);
      if (out) void out.catch(refuse);
    } catch (e) {
      refuse(e);
    }
  };

  const appSend = (command: string) =>
    run(async () => {
      await ctx.session()?.appLink.send(command);
    });

  const clock = () => new Date().toLocaleTimeString("en-GB");

  // The spec's enum value in the page's words; a value we have no word for is shown as the spec has it.
  const eventWord = (event?: string) =>
    event === "single" || event === "long_press" ? t(event) : (event ?? "");

  const drawSeen = () => {
    list.replaceChildren(
      ...(seen.length === 0
        ? [h("li", {}, t("seenNone"))]
        : seen.map((s) =>
            h("li", {}, h("span", { class: "ct-time" }, `${s.time} `), t(s.text, { event: eventWord(s.event) })),
          )),
    );
  };

  const showWorn = (isWorn: boolean, locked: boolean) => {
    worn.checked = isWorn;
    worn.disabled = locked;
    held.hidden = !locked;
    wornText.textContent = t(isWorn ? "wornOn" : "wornOff");
  };

  const onHost = (ev: HostEvent) => {
    if (ev.type === "state") showWorn(ev.worn, ev.locked.includes("worn"));
  };

  const onPacket = (d: Decoded) => {
    let entry: Seen | null = null;
    if (d.command === "device_report" && d.kind === "button_event") {
      entry = { time: clock(), text: "seenButton", event: String(d.fields.event) };
    } else if (d.command.startsWith("realtime") && d.fields.error_code === "not_worn") {
      if (seen[0]?.text === "seenNotWorn") return; // the keep-alive repeats it: one line is enough
      entry = { time: clock(), text: "seenNotWorn" };
    }
    if (!entry) return;
    seen.unshift(entry);
    seen.length = Math.min(seen.length, KEEP);
    drawSeen();
  };

  /** Follow the page's current twin; the session may not exist yet while it starts. */
  const attach = () => {
    off?.();
    off = null;
    if (retry) clearTimeout(retry);
    retry = null;
    const s = ctx.session();
    host = s?.host ?? null;
    if (!s || !host) {
      showWorn(false, true);
      retry = setTimeout(() => !disposed && attach(), RETRY_MS);
      return;
    }
    const h0 = host;
    h0.subscribe(onHost);
    const offPackets = s.appLink.onPacket(onPacket);
    off = () => {
      h0.unsubscribe(onHost);
      offPackets();
    };
    const snap = h0.snapshot();
    showWorn(snap.worn, snap.locked.includes("worn"));
  };

  const draw = () => {
    const close = h(
      "button",
      { type: "button", "aria-label": t("close"), "data-testid": "controls-close", onclick: () => ctx.onClose() },
      "[x]",
    );
    const touches = h("div", { class: "ct-btns" });
    for (const g of TOUCHES) {
      touches.append(h("button", { type: "button", "data-testid": `ctl-touch-${g}`, onclick: () => run((x) => x.touch(g)) }, t(g)));
    }
    worn.onchange = () => {
      // read the wish first: stopping the recording publishes a state that redraws the switch
      const want = worn.checked;
      run((x) => {
        // a value set by hand ends a recording: otherwise the recording would overwrite it
        if (x.snapshot().recording) x.play(null);
        x.setField("worn", want);
      });
    };
    const vib = h(
      "div",
      { class: "ct-btns" },
      h("button", { type: "button", "data-testid": "ctl-find", onclick: () => appSend("find_device") }, t("find")),
      hasBlink() ? h("button", { type: "button", "data-testid": "ctl-blink", onclick: () => appSend("blink") }, t("blink")) : null,
    );
    section.replaceChildren(
      h("header", { class: "ct-head" }, h("h2", { id: "ct-heading" }, t("heading")), close),
      h("p", { class: "ct-sim" }, t("simulated")),
      h("h3", {}, t("touchHeading")),
      touches,
      h("p", { class: "ct-note" }, t("explain")),
      h("h3", {}, t("wornHeading")),
      h("label", { class: "ct-worn" }, worn, wornText, held),
      h("h3", {}, t("vibHeading")),
      vib,
      err,
      h("h3", {}, t("seenHeading")),
      list,
    );
    held.textContent = t("held");
    drawSeen();
    const snap = host?.snapshot();
    if (snap) showWorn(snap.worn, snap.locked.includes("worn"));
  };

  root.replaceChildren(section);
  draw();
  attach();

  return {
    setLang(next) {
      lang = next;
      err.textContent = "";
      draw();
    },
    setDevice(id) {
      deviceId = id;
      seen.length = 0;
      err.textContent = "";
      attach();
      draw();
    },
    dispose() {
      disposed = true;
      off?.();
      off = null;
      if (retry) clearTimeout(retry);
      root.replaceChildren();
    },
  };
}
