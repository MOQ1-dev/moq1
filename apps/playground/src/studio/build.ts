// The "start building" panel of the studio: what to do with the layout once it looks right. Download it
// as moq1.app.json, open a config file, copy the share link, save it in this browser, copy a prompt for
// the builder's agent, copy the CLI command. Everything stays in the browser: a download is a blob: link
// made here, saved layouts go to localStorage, nothing is sent anywhere. Every action reports through
// the studio's message line (host.say), so one place speaks to the builder.

import { DEVICE_IDS } from "../../../../sdk/ts/src/generated/devices.ts";
import { h } from "../dom.ts";
import { htmlLang, type Lang } from "../lang.ts";
import { bt, type BuildKey } from "./build-i18n.ts";
import {
  CONFIG_FILE,
  CONFIG_MAX_BYTES,
  agentPrompt,
  cliCommand,
  configText,
  fromConfig,
  toConfig,
} from "./config.ts";
import { SAVED_MAX, SAVED_NAME_MAX, addSaved, getStorage, newId, readSaved, writeSaved, type SavedLayout } from "./saved.ts";
import type { StudioState } from "./state.ts";

type Params = Record<string, string | number>;

// This file, its words (build-i18n.ts), the config checker and the saved layouts are the panel's own
// chunk: the studio loads it the first time the panel opens, so the studio itself stays small.
export interface BuildHost {
  lang(): Lang;
  state(): StudioState;
  deviceId(): string;
  /** the app's name, or the template's title: what a saved layout is called by default */
  defaultName(): string;
  /** a message for the studio's status line (already in the page's language) */
  say(text: string): void;
  copyLink(): Promise<void>;
  /** take a checked config's state as the studio's state (the logo and the open tab stay) */
  setState(state: StudioState): void;
}

const valid = (json: unknown): boolean => fromConfig(json, DEVICE_IDS).ok;

export class BuildPanel {
  readonly el: HTMLElement;
  private readonly texts: (() => void)[] = [];
  private nameDirty = false;
  private switchTo = "";
  private readonly nameInput = h("input", { type: "text", maxlength: SAVED_NAME_MAX, autocomplete: "off", spellcheck: "false", "data-testid": "st-save-name" });
  private readonly list = h("ul", { class: "st-saved", "data-testid": "st-saved" });
  private readonly promptText = h("textarea", { readonly: true, rows: 8, "data-testid": "st-prompt-text" });
  private readonly cli = h("code", { "data-testid": "st-cli" });
  private readonly cliPlanned = h("p", { class: "st-hint", hidden: true, "data-testid": "st-cli-planned" });
  private readonly switchBtn = h("button", { type: "button", hidden: true, "data-testid": "st-switch-device" });
  private readonly fileInput = h("input", { type: "file", accept: ".json,application/json", "data-testid": "st-open-config" });

  constructor(
    private readonly host: BuildHost,
    id: string,
  ) {
    this.nameInput.id = `${id}-save-name`;
    this.promptText.id = `${id}-prompt`;
    this.fileInput.id = `${id}-open`;
    const btn = (key: BuildKey, testid: string, onclick: () => void, cls = "") =>
      this.lab(h("button", { type: "button", class: cls, "data-testid": testid, onclick }), key);

    this.nameInput.addEventListener("input", () => (this.nameDirty = true));
    this.fileInput.addEventListener("change", () => void this.takeFile());
    this.switchBtn.addEventListener("click", () => this.switchDevice());
    this.texts.push(() => {
      this.switchBtn.textContent = this.t("switchDevice", { id: this.switchTo });
      this.cliPlanned.textContent = this.t("cliPlanned");
    });

    this.el = h(
      "section",
      { class: "st-build", id: `${id}-build`, role: "region", hidden: true, "data-testid": "st-build" },
      this.lab(h("p", { class: "st-hint st-build-intro" }), "buildIntro"),
      h(
        "div",
        { class: "st-build-row" },
        btn("downloadConfig", "st-download", () => this.download()),
        btn("shareLink", "st-share", () => void this.host.copyLink()),
      ),
      this.lab(h("p", { class: "st-hint" }), "shareNote"),
      h(
        "div",
        { class: "st-build-row" },
        this.lab(h("label", { for: this.fileInput.id }), "openConfig"),
        this.fileInput,
        this.switchBtn,
      ),
      h(
        "div",
        { class: "st-build-block" },
        this.lab(h("h3", {}), "saveHeading"),
        h(
          "div",
          { class: "st-build-row" },
          this.lab(h("label", { for: this.nameInput.id }), "saveNameLabel"),
          this.nameInput,
          btn("saveButton", "st-save", () => this.save()),
        ),
        this.list,
        this.lab(h("p", { class: "st-hint" }), "savedNote"),
      ),
      h(
        "div",
        { class: "st-build-block" },
        this.lab(h("label", { for: this.promptText.id }), "promptLabel"),
        this.promptText,
        h("div", { class: "st-build-row" }, btn("promptCopy", "st-prompt", () => void this.copyPrompt())),
      ),
      h(
        "div",
        { class: "st-build-block" },
        this.lab(h("h3", {}), "cliHeading"),
        h("div", { class: "st-build-row" }, this.cli, btn("cliCopy", "st-cli-copy", () => void this.copyCli())),
        this.lab(h("p", { class: "st-hint" }), "cliNote"),
        this.cliPlanned,
      ),
    );
    this.lab(this.el, "buildAria", "aria-label");
    this.list.setAttribute("aria-label", "");
    this.texts.push(() => this.list.setAttribute("aria-label", this.t("savedListAria")));
    this.refresh();
  }

  private t(key: BuildKey, p?: Params): string {
    return bt(this.host.lang(), key, p);
  }

  private say(key: BuildKey, p?: Params): void {
    this.host.say(this.t(key, p));
  }

  private lab<E extends HTMLElement>(el: E, key: BuildKey, attr: "text" | "aria-label" = "text"): E {
    this.texts.push(() => {
      if (attr === "text") el.textContent = this.t(key);
      else el.setAttribute(attr, this.t(key));
    });
    return el;
  }

  /** Called when the panel opens: the name starts from the app's name again. */
  reset(): void {
    this.nameDirty = false;
    this.refresh();
  }

  /** Redraw the words and everything that follows the state: the prompt, the command, the list. */
  refresh(): void {
    for (const apply of this.texts) apply();
    const state = this.host.state();
    const config = toConfig(state, this.host.deviceId());
    this.promptText.value = agentPrompt(config, this.host.lang());
    this.cli.textContent = cliCommand(state.platform);
    this.cliPlanned.hidden = state.platform !== "ios";
    if (!this.nameDirty) this.nameInput.value = this.host.defaultName().slice(0, SAVED_NAME_MAX);
    this.drawSaved();
  }

  /** Offer to reload the page on another device (null hides the button). */
  showSwitch(id: string | null): void {
    this.switchTo = id ?? "";
    this.switchBtn.hidden = id === null;
    this.switchBtn.textContent = this.t("switchDevice", { id: this.switchTo });
  }

  // --- actions

  /** Take a config (a file or a saved layout) as the studio's state; say what happened. */
  private apply(json: unknown, label: string): void {
    this.showSwitch(null);
    const got = fromConfig(json, DEVICE_IDS);
    if (!got.ok) {
      this.say("configInvalid", { why: got.errors.slice(0, 3).join("; ") });
      return;
    }
    this.host.setState(got.state);
    const now = this.host.deviceId();
    if (got.device === now) {
      this.say("configOpened", { name: label });
    } else {
      this.showSwitch(got.device);
      this.say("configOtherDevice", { id: got.device, now });
    }
  }

  private download(): void {
    const config = toConfig(this.host.state(), this.host.deviceId());
    const url = URL.createObjectURL(new Blob([configText(config)], { type: "application/json" }));
    const a = h("a", { href: url, download: CONFIG_FILE, class: "st-hidden-link" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.say("downloadDone");
  }

  private async takeFile(): Promise<void> {
    const file = this.fileInput.files?.[0];
    this.fileInput.value = "";
    this.showSwitch(null);
    if (!file) return;
    if (file.size > CONFIG_MAX_BYTES) return this.say("configTooBig");
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      return this.say("configNotJson");
    }
    this.apply(json, file.name);
  }

  private switchDevice(): void {
    if (!this.switchTo) return;
    // only the query changes: the page reloads on the other device, and the fragment (the layout) comes along
    const url = new URL(location.href);
    url.searchParams.set("device", this.switchTo);
    location.assign(url.toString());
  }

  private save(): void {
    const storage = getStorage();
    const read = readSaved(storage, valid);
    if (!read.ok) return this.say("storageRefused");
    // saved names cap at 40 (a free label in a list); app names cap at 32 (NAME_MAX, the schema's limit)
    const name = this.nameInput.value.trim().slice(0, SAVED_NAME_MAX) || this.host.defaultName().slice(0, SAVED_NAME_MAX);
    const item: SavedLayout = {
      id: newId(),
      name,
      savedAt: new Date().toISOString(),
      config: toConfig(this.host.state(), this.host.deviceId()),
    };
    const next = addSaved(read.items, item);
    if (!writeSaved(storage, next.items, valid)) return this.say("storageRefused");
    this.nameDirty = false;
    this.drawSaved();
    this.say(next.dropped ? "savedDropped" : "savedOk", { name, max: SAVED_MAX });
  }

  private drawSaved(): void {
    const read = readSaved(getStorage(), valid);
    if (!read.ok || read.items.length === 0) {
      this.list.replaceChildren(h("li", { class: "st-hint" }, this.t(read.ok ? "savedEmpty" : "storageRefused")));
      return;
    }
    const lang = htmlLang(this.host.lang());
    const when = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" });
    this.list.replaceChildren(
      ...read.items.map((it) =>
        h(
          "li",
          { "data-id": it.id },
          h("span", { class: "st-saved-name" }, it.name),
          h("small", {}, when.format(new Date(it.savedAt)).toLocaleLowerCase(lang)),
          h("button", {
            type: "button",
            "aria-label": this.t("savedOpenAria", { name: it.name }),
            "data-testid": "st-saved-open",
            onclick: () => this.apply(it.config, it.name),
          }, this.t("savedOpen")),
          h("button", {
            type: "button",
            "aria-label": this.t("savedDeleteAria", { name: it.name }),
            "data-testid": "st-saved-delete",
            onclick: () => this.remove(it.id, it.name),
          }, this.t("savedDelete")),
        ),
      ),
    );
  }

  private remove(id: string, name: string): void {
    const storage = getStorage();
    const read = readSaved(storage, valid);
    if (!read.ok) return this.say("storageRefused");
    const at = read.items.findIndex((it) => it.id === id);
    const items = read.items.filter((it) => it.id !== id);
    if (!writeSaved(storage, items, valid)) return this.say("storageRefused");
    this.drawSaved();
    // the list was redrawn: focus goes to the delete button now at that place (or the one before), else the name box
    const del = this.list.querySelectorAll<HTMLElement>('[data-testid="st-saved-delete"]');
    (del[Math.min(at, del.length - 1)] ?? this.nameInput).focus();
    this.say("savedDeleted", { name });
  }

  private async copyPrompt(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.promptText.value);
      this.say("promptDone");
    } catch {
      this.promptText.focus();
      this.promptText.select();
      this.say("promptFail");
    }
  }

  private async copyCli(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.cli.textContent ?? "");
      this.say("cliDone");
    } catch {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(this.cli);
      sel?.removeAllRanges();
      sel?.addRange(range);
      this.say("cliFail");
    }
  }
}
