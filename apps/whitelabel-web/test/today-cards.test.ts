import type { CapabilityId } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { DEFAULT_BRAND } from "../src/brand";
import { brandCards, CARD_IDS, DEFAULT_CARDS, moveCard, resolveCards, sourcesFor, visibleCards, type CardId } from "../src/today/cards";

const brand = (features: string[], home?: { cards: string[] }) => ({ features, ...(home ? { home } : {}) });

describe("the card order of a brand", () => {
  it("is the app's own order when the brand says nothing about cards", () => {
    expect(brandCards(brand(["today"]))).toEqual([...DEFAULT_CARDS]);
    expect(DEFAULT_CARDS).toEqual(["activity", "sleep", "heart", "workouts", "temperature", "spo2"]);
  });

  it("is home.cards when the brand names them: its order, no repeats, unknown ids dropped", () => {
    expect(brandCards(brand(["today"], { cards: ["spo2", "nope", "activity", "spo2"] }))).toEqual(["spo2", "activity"]);
  });

  it("falls back to the features when home.cards names no known card", () => {
    expect(brandCards(brand(["today", "sleep"], { cards: ["nope"] }))).toEqual(["sleep", "activity", "heart", "workouts", "temperature", "spo2"]);
  });

  it("maps features to cards in the features' order, then the cards left over", () => {
    expect(brandCards(brand(["today", "workouts", "live", "steps", "history", "integrations"]))).toEqual([
      "workouts",
      "heart",
      "activity",
      "sleep",
      "temperature",
      "spo2",
    ]);
    // studio words map too, and two words for one card give it one place
    expect(brandCards(brand(["hr", "routine", "goals", "minutes", "zones"]))).toEqual(["heart", "sleep", "activity", "workouts", "temperature", "spo2"]);
  });

  it("the shipped default brand shows the default order", () => {
    expect(brandCards(DEFAULT_BRAND)).toEqual([...DEFAULT_CARDS]);
  });
});

describe("the order the person saved", () => {
  const base: CardId[] = ["activity", "sleep", "heart", "workouts", "spo2"];

  it("comes first; cards they have not placed yet follow in the brand's order", () => {
    expect(resolveCards(base, ["heart", "activity"])).toEqual(["heart", "activity", "sleep", "workouts", "spo2"]);
  });

  it("drops unknown ids, ids the brand does not offer and repeats", () => {
    expect(resolveCards(base, ["nope", "temperature", "sleep", "sleep", 7, null])).toEqual(["sleep", "activity", "heart", "workouts", "spo2"]);
  });

  it("is the brand's order when nothing was saved", () => {
    expect(resolveCards(base, undefined)).toEqual(base);
    expect(resolveCards(base, [])).toEqual(base);
  });
});

describe("which cards the device can feed", () => {
  const caps = (missing: CapabilityId[]) => {
    const all: CapabilityId[] = ["steps_history", "sleep_history", "heart_rate_history", "hrv_history", "spo2_history", "temperature"];
    return Object.fromEntries(all.map((id) => [id, { available: !missing.includes(id) }])) as Partial<Record<CapabilityId, { available: boolean }>>;
  };

  it("leaves out the temperature card on a device with no temperature history", () => {
    expect(visibleCards([...CARD_IDS], caps(["temperature"]))).toEqual(["activity", "sleep", "heart", "workouts", "spo2"]);
  });

  it("keeps the temperature card on a ring", () => {
    expect(visibleCards([...CARD_IDS], caps([]))).toEqual([...CARD_IDS]);
  });

  it("always keeps workouts (the app's own history) and drops what the device lacks", () => {
    const none = caps(["steps_history", "sleep_history", "heart_rate_history", "spo2_history", "temperature"]);
    expect(visibleCards([...CARD_IDS], none)).toEqual(["workouts"]);
  });

  it("reads only what the cards and the scores need, and only what the device has", () => {
    expect(sourcesFor(["workouts"], caps([]))).toEqual(["heart", "hrv", "sleep"]); // the scores
    expect(sourcesFor([...CARD_IDS], caps([]))).toEqual(["steps", "heart", "hrv", "sleep", "spo2", "temperature"]);
    expect(sourcesFor([...CARD_IDS], caps(["temperature", "hrv_history"]))).toEqual(["steps", "heart", "sleep", "spo2"]);
  });
});

describe("moving a card", () => {
  it("moves it one place up or down and never past the ends", () => {
    expect(moveCard(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveCard(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
    expect(moveCard(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moveCard(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
    expect(moveCard(["a", "b", "c"], 5, 1)).toEqual(["a", "b", "c"]);
  });

  it("does not change the list it was given", () => {
    const list = ["a", "b"];
    moveCard(list, 0, 1);
    expect(list).toEqual(["a", "b"]);
  });
});
