// The cards of the Today screen and their order. The order comes from, in this priority: what the
// person saved, the brand's `home.cards`, the brand's `features` mapped to cards, the app's own
// default. A card the app does not know is dropped; a card the device cannot feed is not shown.

import type { CapabilityId } from "@moq1/sdk";
import type { Brand } from "../brand";
import type { CapabilityView } from "../device";
import type { Key } from "../i18n";
import type { SourceKey } from "./model";

export const CARD_IDS = ["activity", "sleep", "heart", "workouts", "temperature", "spo2"] as const;
export type CardId = (typeof CARD_IDS)[number];
/** The app's own default order. */
export const DEFAULT_CARDS: readonly CardId[] = CARD_IDS;

/** The key of each card's name in the dictionary. */
export const CARD_NAME: Record<CardId, Key> = {
  activity: "today.card.activity",
  sleep: "today.card.sleep",
  heart: "today.card.heart",
  workouts: "today.card.workouts",
  temperature: "today.card.temperature",
  spo2: "today.card.spo2",
};

export function isCardId(v: unknown): v is CardId {
  return typeof v === "string" && (CARD_IDS as readonly string[]).includes(v);
}

/** Brand feature (or studio module) -> the card it stands for. */
const FEATURE_CARD: Record<string, CardId> = {
  live: "heart",
  hr: "heart",
  steps: "activity",
  goals: "activity",
  minutes: "activity",
  sleep: "sleep",
  routine: "sleep",
  workouts: "workouts",
  zones: "workouts",
};

function unique(ids: readonly CardId[]): CardId[] {
  return [...new Set(ids)];
}

/** The brand's order: `home.cards` when it names any card the app knows, else the `features`
 *  mapped to cards; the cards left over follow in the app's order. */
export function brandCards(brand: Pick<Brand, "home" | "features">): CardId[] {
  const named = brand.home ? unique(brand.home.cards.filter(isCardId)) : [];
  if (named.length > 0) return named;
  const mapped = unique(brand.features.flatMap((f) => (Object.hasOwn(FEATURE_CARD, f) ? [FEATURE_CARD[f] as CardId] : [])));
  return [...mapped, ...DEFAULT_CARDS.filter((c) => !mapped.includes(c))];
}

/** The order to show: the saved order (known cards of the brand's set only), then the brand's
 *  cards the person has not placed yet. */
export function resolveCards(base: readonly CardId[], saved: readonly unknown[] | undefined): CardId[] {
  const own = unique((saved ?? []).filter(isCardId).filter((c) => base.includes(c)));
  return [...own, ...base.filter((c) => !own.includes(c))];
}

/** What a card needs from the device. `workouts` reads the app's own history only. */
const NEEDS: Record<CardId, { capability: CapabilityId | null; sources: SourceKey[] }> = {
  activity: { capability: "steps_history", sources: ["steps"] },
  sleep: { capability: "sleep_history", sources: ["sleep"] },
  heart: { capability: "heart_rate_history", sources: ["heart", "hrv"] },
  workouts: { capability: null, sources: [] },
  temperature: { capability: "temperature", sources: ["temperature"] },
  spo2: { capability: "spo2_history", sources: ["spo2"] },
};

export function cardCapability(card: CardId): CapabilityId | null {
  return NEEDS[card].capability;
}

export function cardSources(card: CardId): SourceKey[] {
  return NEEDS[card].sources;
}

/** The cards to draw, in order: those the device can feed. */
export function visibleCards(order: readonly CardId[], capabilities: Partial<Record<CapabilityId, Pick<CapabilityView, "available">>>): CardId[] {
  return order.filter((c) => {
    const needed = NEEDS[c].capability;
    return needed === null || capabilities[needed]?.available === true;
  });
}

/** The history sources to read for these cards, plus what the scores need (sleep, heart rate and
 *  HRV), without repeats and in a fixed order. */
export function sourcesFor(cards: readonly CardId[], capabilities: Partial<Record<CapabilityId, Pick<CapabilityView, "available">>>): SourceKey[] {
  const wanted = new Set<SourceKey>(["sleep", "heart", "hrv", ...cards.flatMap(cardSources)]);
  const order: SourceKey[] = ["steps", "heart", "hrv", "sleep", "spo2", "temperature"];
  const capabilityOf: Record<SourceKey, CapabilityId> = {
    steps: "steps_history",
    heart: "heart_rate_history",
    hrv: "hrv_history",
    sleep: "sleep_history",
    spo2: "spo2_history",
    temperature: "temperature",
  };
  return order.filter((s) => wanted.has(s) && capabilities[capabilityOf[s]]?.available === true);
}

/** Move the card at `from` one place up (-1) or down (+1). The same list when it cannot move. */
export function moveCard<T>(order: readonly T[], from: number, by: -1 | 1): T[] {
  const to = from + by;
  if (from < 0 || from >= order.length || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  const [item] = next.splice(from, 1) as [T];
  next.splice(to, 0, item);
  return next;
}
