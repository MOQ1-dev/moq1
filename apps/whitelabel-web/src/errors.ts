// Errors the app itself raises ("session closed", "link lost", ...) carry a message key, so they can
// be shown in the language that is current when they are drawn. The English text is still the
// `message` (for logs and tests). Text that comes from the browser or from the schema checker has
// no key and is shown as it came.

import { msg, translate, type Key, type Message, type Param, type Params } from "./i18n";

export class AppError extends Error {
  readonly text: Message;

  constructor(key: Key, params?: Params) {
    super(translate("en", key, params));
    this.name = "AppError";
    this.text = msg(key, params);
  }
}

function messageOf(err: unknown): Message | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const text = (err as { text?: unknown }).text;
  if (typeof text !== "object" || text === null || typeof (text as { key?: unknown }).key !== "string") return undefined;
  return text as Message;
}

/** An error as a parameter of a translated sentence: its message when it has one, else its text. */
export function errorParam(err: unknown): Param {
  return messageOf(err) ?? (err instanceof Error ? err.message : String(err));
}
