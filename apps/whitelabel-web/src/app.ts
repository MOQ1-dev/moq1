// The shell: top bar (brand, device, battery, link status, Simulated / Real band), banners, the
// module tabs and the "about this connection" panel. It owns the transport and the session and
// hands modules a context. It contains no protocol code: bytes live in the SDK.

import { CAPABILITY_IDS, displayName, type CapabilityId, type Codec, type DeviceId } from "@moq1/sdk";
import { aboutSections } from "./about";
import { computeBanners } from "./banners";
import type { Brand } from "./brand";
import { brandPicker } from "./brand-picker";
import {
  capabilityMap,
  codecFor,
  defaultCandidate,
  describeTarget,
  readIdentity,
  resolveDevice,
  shownDeviceName,
  targetOf,
  type CapabilityView,
  type Resolution,
  type Target,
} from "./device";
import { fill, h } from "./dom";
import { errorParam } from "./errors";
import { LANG_LABEL, fmtTime, lang, msg, nextLang, onLangChange, setLang, t, type Key, type Message } from "./i18n";
import { legalUrl, type LegalPage } from "./legal";
import { MeasurementsView } from "./measurements-ui";
import { ALL_MODULES, gateModules, type FeatureModule, type Gated } from "./modules";
import { ConsentStore } from "./privacy/consent";
import { dropLegacyOutbox, onStorageChange } from "./privacy/data";
import { PrivacyView } from "./privacy/ui";
import { fallbackOf, pageRealSupport, type Fallback } from "./realdevice";
import { realNotice } from "./real-notice";
import { createServices, type Services } from "./services";
import { Session, type Conditions } from "./session";
import { HistoryStore, defaultStorage } from "./store";
import { TodayPrefs } from "./today/prefs";
import { SettingsView } from "./today/settings-ui";
import {
  brandKind,
  createTransport,
  findKnownDevice,
  isEmbedded,
  isWebBluetoothSupported,
  pageEnv,
  twinSourceOf,
  webBluetooth,
  type BtDevice,
  type TwinSource,
  type Transport,
  type TransportKind,
  type TransportState,
} from "./transport";
import { versionOf } from "./versions";
import { WebhookClient, type DeviceInfo } from "./webhook";

const LINK_LOG_LENGTH = 30;

/** What to show for a device-information text: its version number, a neutral line when it has none,
 *  or "-" when it was not read. */
function textLine(text: string | undefined): string {
  if (text === undefined) return "-";
  return versionOf(text) ?? t("about.readFromDevice");
}

/** A footer link to the site's legal page, opened at the disclaimer or the privacy text, in a new tab. */
function legalLink(page: LegalPage): HTMLAnchorElement {
  return h(
    "a",
    { href: legalUrl(lang(), page), target: "_blank", rel: "noopener noreferrer", "data-testid": `footer-${page}` },
    t(page === "disclaimer" ? "footer.disclaimer" : "footer.privacy"),
  );
}

/** The platform's display name, shown in the footer whatever the brand is. */
export const PLATFORM_NAME = "MOQ1.dev";

const STATUS_KEY: Record<TransportState["status"], Key> = {
  idle: "status.idle",
  connecting: "status.connecting",
  connected: "status.connected",
  reconnecting: "status.reconnecting",
  disconnected: "status.disconnected",
  failed: "status.idle",
};

/** How the device was chosen: the `via` of a resolved device, or the kind of resolution that is not one. */
const VIA_KEY: Record<"twin" | "identify" | "sole-device" | "picked" | "pick" | "platform" | "none", Key> = {
  twin: "about.via.twin",
  identify: "about.via.identify",
  "sole-device": "about.via.soleDevice",
  picked: "about.via.picked",
  pick: "about.via.pick",
  platform: "about.via.platform",
  none: "about.via.none",
};

/** The brand-file notes stay when the user switches between simulated and real. */
const isBrandNote = (n: Message): boolean => n.key.startsWith("brand.");

export class App {
  private mode: TransportKind = "sim";
  private generation = 0;
  private transport: Transport | null = null;
  private session: Session | null = null;
  private target: Target | null = null;
  private resolution: Resolution | null = null;
  private codec: Codec | null = null;
  private capabilities: Record<CapabilityId, CapabilityView> | null = null;
  private gated: Gated | null = null;
  private active: FeatureModule | null = null;
  private activeId: string | null = null;
  private transportState: TransportState | undefined;
  private conditions: Conditions | undefined;
  private unsupported = false;
  /** The permission notice is open (the user asked for a real device and has not decided yet). */
  private noticeOpen = false;
  /** The app went back to the twin because the real device did not work out. */
  private fallback: Fallback | null = null;
  /** "continue to the chooser" was pressed and the connect has not settled yet (see settleFocus). */
  private focusAfterConnect = false;
  /** The real link was up at some point since the last connect (a later failure is a lost link). */
  private realWasUp = false;
  /** A device this site was allowed before, of the brand's kind: offered as "reconnect to ...". */
  private known: BtDevice | null = null;
  private knownRun = 0;
  /** The last real connect was a reconnect to such a device, not the chooser. */
  private reconnecting = false;
  private notes: Message[];
  private readonly linkLog: string[] = [];
  private offSession: (() => void)[] = [];
  private services: Services | null = null;
  private readonly store = new HistoryStore();
  /** The measurements settings panel: closed, and reads nothing from the device until opened. */
  private readonly measurements = new MeasurementsView();
  /** What the person chose on the Today screen, and the settings panel that edits it. */
  private readonly prefs: TodayPrefs;
  private readonly settings = new SettingsView();

  private readonly bar = h("header", { class: "bar" });
  private readonly banners = h("div", { class: "banners", "data-testid": "banners", role: "status" });
  private readonly notice = h("div", { class: "notice-slot", "data-testid": "notice-slot" });
  private readonly nav = h("nav", { class: "tabs", "data-testid": "tabs" });
  private readonly host = h("main", { class: "module-host", "data-testid": "module-host" });
  private readonly about = h("details", { class: "about", "data-testid": "about" });
  private readonly aboutApp = h("details", { class: "about", "data-testid": "about-app" });
  private readonly footer = h("footer", { class: "footer muted", "data-testid": "footer" });
  private cancelPick: (() => void) | null = null;
  /** Draws the device picker again (the language changed while it was open). */
  private redrawPicker: (() => void) | null = null;
  private readonly webhook: WebhookClient;
  /** What the user agreed to share, kept on this device (see privacy/consent.ts). */
  private readonly consent: ConsentStore;
  private readonly privacy: PrivacyView;

  constructor(
    private readonly root: HTMLElement,
    private readonly brand: Brand,
    notes: Message[] = [],
  ) {
    this.notes = notes;
    this.prefs = new TodayPrefs(brand.goals);
    this.consent = new ConsentStore(brand.region);
    // deliveries queued by a build from before consent existed are never sent after a later opt-in
    dropLegacyOutbox({ store: this.store, consent: this.consent, storage: defaultStorage() });
    // nothing is queued or sent unless the user has turned sharing on
    this.webhook = new WebhookClient({ config: brand.integrations.webhook, outbox: this.store.outbox, gate: () => this.consent.sharing("webhook") });
    // withdrawing drops what was waiting to be sent
    this.consent.onWithdraw(() => this.webhook.clearQueue());
    this.privacy = new PrivacyView({
      brand,
      consent: this.consent,
      webhook: this.webhook,
      store: this.store,
      storage: defaultStorage(),
      embedded: isEmbedded(pageEnv().search),
      platformName: PLATFORM_NAME,
    });
  }

  start(): void {
    fill(this.root, this.bar, this.privacy.slot, this.banners, this.notice, this.nav, this.host, this.measurements.panel, this.settings.panel, this.about, this.aboutApp, this.privacy.panel, this.footer);
    this.renderAll();
    this.privacy.render(); // redrawn on its own when the consent, the saved data or the language changes
    onLangChange(() => this.onLanguage());
    // another tab withdrew or deleted: take it over now, not at the next send
    window.addEventListener("storage", (e) => onStorageChange(e, { store: this.store, consent: this.consent }));
    void this.webhook.flush(); // deliveries that failed last time

    void this.connect("sim");
  }

  /** The language changed: draw the shell and the active module again. The transport, the session
   *  and the running workout are not touched, so nothing reconnects. */
  private onLanguage(): void {
    const switcherHadFocus = document.activeElement?.getAttribute("data-testid") === "lang-switch";
    if (this.target && this.capabilities) {
      // texts inside these (reasons, module titles) are built in the language that is current
      this.capabilities = capabilityMap(this.target);
      this.gated = gateModules(ALL_MODULES, this.brand.features, this.capabilities);
    }
    this.renderAll();
    this.privacy.render();
    this.measurements.relabel();
    this.settings.relabel();
    // The active module changes its words in place (`relabel`): it is not unmounted, so nothing is
    // sent to the band and a measurement in progress keeps running.
    if (this.redrawPicker) this.redrawPicker();
    else if (this.active?.relabel) this.active.relabel();
    else if (this.active) this.select(this.activeId ?? undefined); // a module without relabel is drawn again
    else if (this.gated?.enabled.length === 0) this.select(undefined);
    if (switcherHadFocus) this.bar.querySelector<HTMLElement>('[data-testid="lang-switch"]')?.focus();
  }

  // --- connecting

  /** Open the link to the twin (`sim`) or to a real device (`ble`). For `ble` this must run inside
   *  the click that the user made, because the browser's chooser needs that gesture. `fallback` is
   *  set only when the app comes back to the twin by itself, so the banner can say why. */
  private async connect(kind: TransportKind, fallback: Fallback | null = null, known: BtDevice | null = null): Promise<void> {
    const generation = ++this.generation;
    this.teardown();
    this.mode = kind;
    if (kind === "ble") this.reconnecting = known !== null; // the fallback to the twin keeps what the last real attempt was
    this.unsupported = false;
    this.noticeOpen = false;
    this.fallback = fallback;
    this.realWasUp = false;
    this.notes = this.notes.filter(isBrandNote);
    this.transportState = undefined;
    this.conditions = undefined;
    this.renderAll();

    if (kind === "ble" && !isWebBluetoothSupported()) {
      this.unsupported = true;
      this.renderAll();
      return;
    }

    // a brand made for one device gets the chooser of that kind only; a device this site was allowed
    // before (the reconnect button) is connected to directly
    const transport = createTransport(kind, undefined, undefined, {
      ...(this.brand.device ? { brandDevice: this.brand.device } : {}),
      ...(known ? { known } : {}),
    });
    this.transport = transport;
    transport.onState((state) => {
      if (this.generation !== generation) return;
      this.onTransportState(state);
    });
    try {
      await transport.connect();
    } catch {
      return; // the failed state is already shown as a banner
    }
    if (this.generation !== generation) return;

    let resolution = resolveDevice(kind, await readIdentity(transport), this.brand.device);
    if (resolution.kind === "pick") resolution = await this.pickDevice(resolution);
    if (this.generation !== generation) return;
    this.resolution = resolution;
    const target = targetOf(resolution);
    if (!target) {
      if (kind === "ble") {
        // the link is up but the device is not one the app knows: back to the twin, and say so
        await this.connect("sim", { reason: "failed" });
        return;
      }
      this.notes.push(resolution.kind === "none" ? resolution.note : msg("note.noDeviceChosen"));
      this.renderAll();
      return;
    }
    if (resolution.kind === "platform") this.notes.push(resolution.note);

    this.target = target;
    this.codec = codecFor(target);
    this.capabilities = capabilityMap(target);
    this.gated = gateModules(ALL_MODULES, this.brand.features, this.capabilities);
    const session = new Session(transport, this.codec);
    this.session = session;
    this.services = createServices(session, this.brand, this.store, this.webhook, this.deviceInfo(target));
    this.offSession = [
      session.on("conditions", (c) => {
        this.conditions = c;
        this.renderBar();
        this.renderBanners();
      }),
      session.on("info", () => {
        this.renderBar();
        this.renderAbout();
      }),
      session.on("warning", (w) => console.warn(w)),
    ];
    try {
      await session.start();
    } catch (err) {
      this.notes.push(msg("note.sessionFailed", { message: errorParam(err) }));
    }
    if (this.generation !== generation) return;
    this.conditions = session.conditions();
    this.renderAll();
    if (target.deviceId) this.measurements.attach({ session, deviceId: target.deviceId, mode: kind, brand: this.brand });
    this.settings.attach(this.gated.enabled.some((m) => m.id === "today") ? this.prefs : null);
    this.select(this.activeId && this.gated.enabled.some((m) => m.id === this.activeId) ? this.activeId : this.gated.enabled[0]?.id);
    this.settleFocus();
  }

  /** After "continue to the chooser" has settled, put focus where the user needs to look next:
   *  the device name on a real device, or the banner that says why the app went back to the twin.
   *  Never at app start (the flag is only set by the continue button). */
  private settleFocus(): void {
    if (!this.focusAfterConnect) return;
    if (this.mode === "ble") {
      this.focusAfterConnect = false;
      this.bar.querySelector<HTMLElement>('[data-testid="real-name"]')?.focus();
    } else if (this.fallback) {
      this.focusAfterConnect = false;
      this.banners.querySelector<HTMLElement>('[data-testid^="banner-real-"][tabindex]')?.focus();
    }
  }

  private deviceInfo(target: Target): DeviceInfo {
    return { id: target.deviceId ?? null, platform: target.platform };
  }

  private twinSource(): TwinSource {
    const env = pageEnv();
    return twinSourceOf(env.search, env.build);
  }

  /** Close the link and stop everything (the page is going away). The twin host, if it is not
   *  ours, loses the listeners of this page. */
  dispose(): void {
    this.generation += 1;
    this.teardown();
  }

  private teardown(): void {
    this.cancelPick?.();
    this.measurements.attach(null);
    this.settings.attach(null);
    this.unmountActive();
    for (const off of this.offSession.splice(0)) off();
    this.services?.dispose();
    this.services = null;
    this.session?.dispose();
    this.transport?.disconnect();
    this.session = null;
    this.transport = null;
    this.target = null;
    this.resolution = null;
    this.codec = null;
    this.capabilities = null;
    this.gated = null;
  }

  private pickDevice(resolution: Extract<Resolution, { kind: "pick" }>): Promise<Resolution> {
    return new Promise((resolve) => {
      // If the user switches source while the picker is open, teardown() settles this promise
      // (connect() then sees its generation is stale and stops).
      this.cancelPick = () => {
        this.cancelPick = null;
        this.redrawPicker = null;
        resolve({ kind: "none", note: msg("picker.cancelled") });
      };
      let chosen: string | undefined = defaultCandidate(resolution.candidates, resolution.preferred ?? this.brand.device);
      const draw = () => {
        const select = h(
          "select",
          { "data-testid": "device-picker", onchange: () => (chosen = select.value) },
          ...resolution.candidates.map((id) => h("option", { value: id, selected: id === chosen }, id)),
        );
        fill(
          this.host,
          h(
            "section",
            { class: "card" },
            h("h2", {}, t("picker.title")),
            h("p", { class: "muted" }, t("picker.hint")),
            select,
            h(
              "button",
              {
                class: "primary",
                onclick: () => {
                  this.cancelPick = null;
                  this.redrawPicker = null;
                  resolve({
                    kind: "device",
                    deviceId: select.value as DeviceId,
                    platform: resolution.platform,
                    via: "picked",
                  });
                },
              },
              t("picker.use"),
            ),
          ),
        );
      };
      this.redrawPicker = draw;
      draw();
    });
  }

  // --- state

  private onTransportState(state: TransportState): void {
    this.transportState = state;
    if (this.mode === "ble") {
      if (state.status === "connected") this.realWasUp = true;
      // the chooser was closed, the link failed, or the reconnect attempts gave up: back to the twin
      const fb = fallbackOf(state, this.realWasUp);
      if (fb) {
        const generation = this.generation;
        // after the transport has finished reporting (it is still inside its own failure path)
        queueMicrotask(() => {
          if (this.generation === generation) void this.connect("sim", fb);
        });
      }
    }
    const stamp = fmtTime(Date.now());
    this.linkLog.push(`${stamp} ${state.status}${state.attempt ? ` #${state.attempt}` : ""}${state.reason ? ` (${state.reason})` : ""}`);
    if (this.linkLog.length > LINK_LOG_LENGTH) this.linkLog.shift();
    this.renderBar();
    this.renderBanners();
    this.renderAbout();
  }

  private select(id: string | undefined): void {
    this.unmountActive();
    this.activeId = id ?? null;
    const module = this.gated?.enabled.find((m) => m.id === id);
    this.renderNav();
    if (!module || !this.session || !this.target || !this.capabilities || !this.services) {
      fill(this.host, this.gated && this.gated.enabled.length === 0 ? h("p", { class: "muted" }, t("nav.empty")) : null);
      return;
    }
    this.host.replaceChildren();
    try {
      module.mount(this.host, {
        session: this.session,
        brand: this.brand,
        target: this.target,
        capabilities: this.capabilities,
        hub: this.services.hub,
        workouts: this.services.workouts,
        store: this.store,
        webhook: this.webhook,
        sharing: { allowed: () => this.webhook.configured && this.consent.isGranted("webhook"), onChange: (cb) => this.consent.onChange(cb) },
        device: this.deviceInfo(this.target),
        prefs: this.prefs,
      });
      this.active = module;
    } catch (err) {
      fill(this.host, h("p", { class: "banner error" }, t("module.failed", { title: module.title, message: String(err) })));
    }
  }

  private unmountActive(): void {
    try {
      this.active?.unmount();
    } catch (err) {
      console.error("module unmount failed", err);
    }
    this.active = null;
  }

  // --- rendering

  private renderAll(): void {
    this.renderBar();
    this.renderBanners();
    this.renderNotice();
    this.renderNav();
    this.renderAbout();
    this.renderAboutApp();
    this.renderFooter();
  }

  /** "About this app": what it is, the disclaimer and the licenses (see about.ts for the sections). */
  private renderAboutApp(): void {
    const open = this.aboutApp.open;
    fill(
      this.aboutApp,
      h("summary", {}, t("aboutApp.summary")),
      ...aboutSections(this.brand, PLATFORM_NAME).map((section) =>
        h(
          "section",
          { "data-testid": `about-app-${section.id}` },
          h("h3", {}, section.heading),
          ...section.paragraphs.map((p) => h("p", {}, p)),
          // a link the user opens in a new tab; the app never fetches it
          section.link
            ? h("p", {}, h("a", { href: section.link.href, target: "_blank", rel: "noopener noreferrer", "data-testid": `about-${section.id}` }, section.link.text))
            : null,
        ),
      ),
    );
    this.aboutApp.open = open;
  }

  /** "Built on ...", the legal line and, when the language is not English, the line saying English wins. */
  private renderFooter(): void {
    fill(
      this.footer,
      h("div", {}, t("footer.built", { name: PLATFORM_NAME })),
      h(
        "div",
        { "data-testid": "footer-legal" },
        `${t("footer.legal")} · `,
        legalLink("disclaimer"),
        " · ",
        legalLink("privacy"),
      ),
      lang() === "en" ? null : h("div", { "data-testid": "translation-note" }, t("footer.translation")),
    );
  }

  private renderBar(): void {
    const state = this.transportState;
    const status = state?.status ?? "idle";
    const texts = this.session?.deviceTexts() ?? {};
    const battery = this.conditions?.battery;
    const env = pageEnv();
    const embedded = isEmbedded(env.search);
    const real = this.mode === "ble";
    const support = pageRealSupport();
    const realName = this.transport ? shownDeviceName(this.transport.identity(), this.resolution) : undefined;
    // the bar is drawn again as the link and the battery change: keep focus on the control that had
    // it (the device name, the language switch, the source buttons), so a keyboard user is not lost
    const active = document.activeElement;
    const focusedId = active && this.bar.contains(active) ? active.getAttribute("data-testid") : null;
    // The twin is the default. While on it, "connect real device" opens the notice (the chooser is
    // opened from the notice's own button); while on a real device, "back to the twin" is one tap.
    const sourceControl = real
      ? h(
          "div",
          { class: "toggles", role: "group", "aria-label": t("bar.sourceGroup") },
          h("button", { class: "toggle", "data-testid": "mode-sim", "aria-pressed": "false", onclick: () => void this.connect("sim") }, t("bar.backToTwin")),
          h("span", { class: "toggle-label", "data-testid": "mode-ble", "aria-current": "true" }, t("bar.realActive")),
        )
      : support === "yes"
        ? h(
            "div",
            { class: "toggles", role: "group", "aria-label": t("bar.sourceGroup") },
            h("span", { class: "toggle-label", "data-testid": "mode-sim", "aria-current": "true" }, t("bar.simulated")),
            h("button", { class: "toggle", "data-testid": "mode-ble", "aria-expanded": String(this.noticeOpen), onclick: () => this.openNotice() }, t("bar.connectReal")),
          )
        : // no web bluetooth here: still say the app is on the twin, and why there is no button
          h(
            "div",
            { class: "toggles", role: "group", "aria-label": t("bar.sourceGroup") },
            h("span", { class: "toggle-label", "data-testid": "mode-sim", "aria-current": "true" }, t("bar.simulated")),
            h(
              "span",
              { class: "muted real-reason", "data-testid": "real-unsupported", "data-reason": support },
              t(support === "insecure" ? "real.unsupported.insecure" : "real.unsupported.noBluetooth"),
            ),
          );
    fill(
      this.bar,
      h(
        "div",
        { class: "brand" },
        this.brand.logo ? h("img", { src: this.brand.logo, alt: "", width: 28, height: 28 }) : null,
        h("strong", {}, this.brand.name),
        this.brand.tagline ? h("span", { class: "muted" }, this.brand.tagline) : null,
      ),
      h(
        "div",
        { class: "facts" },
        this.target ? h("span", { "data-testid": "device-id" }, describeTarget(this.target)) : null,
        // only the version number: the text itself holds the maker's model code and is never shown
        versionOf(texts.firmware) ? h("span", { "data-testid": "firmware" }, t("bar.firmware", { version: versionOf(texts.firmware) ?? "" })) : null,
        battery
          ? h("span", { "data-testid": "battery" }, t(battery.charging ? "bar.batteryCharging" : "bar.battery", { level: battery.level }))
          : null,
      ),
      h(
        "div",
        { class: "controls" },
        h(
          "span",
          { class: "status", "data-testid": "link-status", "data-state": status },
          t(STATUS_KEY[status], { attempt: state?.attempt ?? 0 }),
        ),
        // embedded in another page (the Playground): that page owns the band source and the device
        embedded ? null : sourceControl,
        // the friendly name (stand name map), so a visitor can match it to the sticker on the device;
        // the advertised name, which holds a model code, is never shown
        !embedded && real
          ? h("span", { class: "real-name", "data-testid": "real-name", tabindex: "-1" }, realName && realName.length > 0 ? realName : t("real.noName"))
          : null,
        // the default local setup keeps its bar as it was; hosted and embedded get the brand picker
        this.twinSource().kind !== "websocket" ? brandPicker() : null,
        // embedded: the page's own [L] switch drives the language (moq1:lang), so no second picker
        embedded
          ? null
          : h(
          "button",
          {
            class: "lang-switch",
            "data-testid": "lang-switch",
            title: t("lang.switch.title"),
            "aria-label": t("lang.switch.aria", { current: LANG_LABEL[lang()], next: LANG_LABEL[nextLang()] }),
            onclick: () => setLang(nextLang()),
          },
          LANG_LABEL[lang()],
        ),
      ),
    );
    if (focusedId) {
      const again = [...this.bar.querySelectorAll<HTMLElement>("[data-testid]")].find((el) => el.getAttribute("data-testid") === focusedId);
      again?.focus();
    }
  }

  private renderBanners(): void {
    const items = computeBanners({
      transport: this.transportState,
      unsupported: this.unsupported,
      conditions: this.conditions,
      notes: this.notes,
      simulatedInBrowser: this.mode === "sim" && this.twinSource().kind !== "websocket",
      // on a real device, say that the values are to be checked there while any capability is unverified
      realDevice: this.mode === "ble" && this.capabilities ? { unverified: this.hasUnverified() } : undefined,
      fallback: this.fallback ?? undefined,
      // the chooser found nothing (or was closed), or a reconnect failed: a mac may hold the device
      mouseHint: this.fallback && (this.fallback.reason === "cancelled" || (this.fallback.reason === "failed" && this.reconnecting)) ? (brandKind(this.brand.device) ?? "device") : undefined,
    });
    const fallbackHadFocus = this.banners.contains(document.activeElement) && /^banner-real-(cancelled|failed|lost)$/.test(document.activeElement?.getAttribute("data-testid") ?? "");
    fill(
      this.banners,
      ...items.map((b) =>
        h(
          "div",
          { class: `banner ${b.level}`, "data-testid": `banner-${b.id}`, ...(b.tryReal ? { tabindex: "-1" } : {}) },
          h("span", {}, b.text),
          b.retry ? h("button", { onclick: () => void this.connect(this.mode) }, t("banner.retry")) : null,
          b.tryReal ? h("button", { "data-testid": "real-try-again", onclick: () => this.openNotice() }, t("real.tryAgain")) : null,
        ),
      ),
    );
    if (fallbackHadFocus) this.banners.querySelector<HTMLElement>('[data-testid^="banner-real-"][tabindex]')?.focus();
  }

  /** Is any capability of the connected device below `verified`? (Today every one is.) */
  private hasUnverified(): boolean {
    return CAPABILITY_IDS.some((id) => {
      const c = this.capabilities?.[id];
      return !!c?.available && c.confidence !== "verified";
    });
  }

  // --- the real-device notice

  /** Show the permission notice. Nothing is asked of the browser yet, and the twin keeps running. */
  private openNotice(): void {
    if (this.mode === "ble" || pageRealSupport() !== "yes") return;
    this.noticeOpen = true;
    this.fallback = null;
    this.renderBanners();
    this.renderBar();
    this.renderNotice();
    this.notice.querySelector<HTMLElement>('[data-testid="real-notice"]')?.focus();
    void this.lookForKnown();
  }

  /** Look for a device this site was allowed before, of the brand's kind, and offer to reconnect to it
   *  (the operating system may hold a band as a mouse, and then the chooser finds nothing). Never
   *  blocks the notice; a browser without `getDevices` offers nothing. */
  private async lookForKnown(): Promise<void> {
    const run = ++this.knownRun;
    this.known = null;
    const found = await findKnownDevice(webBluetooth(), this.brand.device);
    if (run !== this.knownRun || !this.noticeOpen) return;
    this.known = found;
    if (found) this.renderNotice();
  }

  /** "reconnect to ...": the same flow as "continue", with the remembered device and no chooser. */
  private reconnectToKnown(): void {
    const known = this.known;
    if (!known) return;
    this.focusAfterConnect = true;
    void this.connect("ble", null, known);
  }

  private closeNotice(): void {
    this.noticeOpen = false;
    this.renderNotice();
    this.renderBar();
    this.bar.querySelector<HTMLElement>('[data-testid="mode-ble"]')?.focus();
  }

  /** "continue to the chooser": the click handler that calls this is the user gesture the browser
   *  wants, so connect() reaches `requestDevice` before its first await. */
  private continueToChooser(): void {
    this.focusAfterConnect = true;
    void this.connect("ble");
  }

  private renderNotice(): void {
    const hadFocus = this.notice.contains(document.activeElement);
    fill(
      this.notice,
      this.noticeOpen
        ? realNotice({
            enabledModules: (this.gated?.enabled ?? []).map((m) => m.id),
            onContinue: () => this.continueToChooser(),
            onCancel: () => this.closeNotice(),
            ...(this.known
              ? { reconnect: { name: displayName(this.known.name, brandKind(this.brand.device) ?? undefined), onReconnect: () => this.reconnectToKnown() } }
              : {}),
          })
        : null,
    );
    if (hadFocus && this.noticeOpen) this.notice.querySelector<HTMLElement>('[data-testid="real-notice"]')?.focus();
  }

  private renderNav(): void {
    const enabled = this.gated?.enabled ?? [];
    fill(
      this.nav,
      ...enabled.map((m) =>
        h(
          "button",
          {
            class: "tab",
            "data-testid": `tab-${m.id}`,
            "aria-selected": String(m.id === this.activeId),
            onclick: () => this.select(m.id),
          },
          m.title,
        ),
      ),
    );
  }

  /** How far to trust the numbers, taken from the capabilities' confidence labels. */
  private confidenceNote(): string {
    const available = CAPABILITY_IDS.map((id) => this.capabilities?.[id]).filter((c): c is CapabilityView => !!c?.available);
    if (available.length === 0) return t("confidence.noDevice");
    const verified = available.filter((c) => c.confidence === "verified").length;
    if (verified === 0) return t("confidence.noneVerified");
    if (verified === available.length) return t("confidence.allVerified");
    return t("confidence.someVerified", { verified, total: available.length });
  }

  private renderAbout(): void {
    const open = this.about.open;
    const texts = this.session?.deviceTexts() ?? {};
    const rows: [string, string][] = [
      [t("about.source"), t(this.mode === "sim" ? "about.sourceSim" : "about.sourceBle")],
      [t("about.device"), this.target ? describeTarget(this.target) : "-"],
      [t("about.chosenBy"), this.resolution ? t(VIA_KEY[this.resolution.kind === "device" ? this.resolution.via : this.resolution.kind]) : "-"],
      [t("about.platform"), this.target?.platform ?? "-"],
      [t("about.firmware"), textLine(texts.firmware)],
      [t("about.hardware"), textLine(texts.hardware)],
    ];
    fill(
      this.about,
      h("summary", {}, t("about.summary")),
      h("dl", {}, ...rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
      h("p", { class: "muted", "data-testid": "confidence-note" }, this.confidenceNote()),
      this.gated
        ? h(
            "div",
            {},
            h("h3", {}, t("about.hidden")),
            this.gated.hidden.length === 0
              ? h("p", { class: "muted" }, t("about.none"))
              : h("ul", { "data-testid": "hidden-modules" }, ...this.gated.hidden.map((m) => h("li", {}, `${m.title}: ${m.reason}`))),
          )
        : null,
      this.capabilities
        ? h(
            "div",
            {},
            h("h3", {}, t("about.capabilities")),
            h(
              "ul",
              { "data-testid": "capabilities" },
              ...CAPABILITY_IDS.map((id) => {
                const c = this.capabilities?.[id];
                const verdict = c?.available
                  ? t("about.capYes", { confidence: c.confidence })
                  : t("about.capNo", { reason: c?.reason ?? t("cap.notAvailable") });
                return h("li", {}, `${id}: ${verdict}`);
              }),
            ),
          )
        : null,
      h("h3", {}, t("about.linkLog")),
      h("pre", { "data-testid": "link-log" }, this.linkLog.join("\n")),
    );
    this.about.open = open;
  }
}
