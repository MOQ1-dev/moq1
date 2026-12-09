import { mount } from "../core.ts";
import { h, icon } from "../dom.ts";
import { formatTime } from "../i18n.ts";
import type { Lang, WidgetHandle } from "../types.ts";

export interface CheckInProps {
  checkedIn: boolean;
  /** ISO time of the check-in */
  at?: string;
  onCheckIn?(): void;
}

export function createCheckIn(
  props: CheckInProps,
  opts: { lang: Lang },
): WidgetHandle<CheckInProps> {
  return mount("check-in", "calendar-check", props, opts, (body, { props: p, lang, t }) => {
    if (p.checkedIn) {
      const done = h("div", "moq-w-line moq-w-ok");
      done.append(icon("check-circle", { size: 24 }), h("span", "moq-w-label", t("check-in.done")));
      body.append(done);
      if (p.at) body.append(h("p", "moq-w-muted", t("check-in.at", { time: formatTime(lang, p.at) })));
      return;
    }
    body.append(h("p", "moq-w-muted", t("check-in.not")));
    const button = h("button", "moq-w-btn", t("check-in.button"));
    button.type = "button";
    button.dataset.key = "check-in";
    const handler = p.onCheckIn;
    if (handler) button.addEventListener("click", () => handler());
    else button.disabled = true;
    body.append(button);
  });
}
