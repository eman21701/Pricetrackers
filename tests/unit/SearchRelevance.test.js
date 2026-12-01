import test from "node:test";
import assert from "node:assert/strict";
import {
  isNoise,
  isRelevant,
  parseQuery,
  tokenize
} from "../../src/SearchRelevance.js";

test("splits text into lowercase words", () => {
  assert.deepEqual(tokenize("Shure SM-7B, Black!"), [
    "shure",
    "sm",
    "7b",
    "black"
  ]);
});

test("separates model numbers from plain words and drops filler words", () => {
  const parsed = parseQuery(
    "the Audio-Technica AT2020 microphones for podcast"
  );
  assert.deepEqual(parsed.models, ["at2020"]);
  assert.deepEqual(parsed.plain, [
    "audio",
    "technica",
    "microphone",
    "podcast"
  ]);
  assert.equal(parsed.all.has("for"), false);
});

test("requires every model number, ignoring spaces and dashes", () => {
  assert.equal(isRelevant("sm7b", "Shure SM 7B Microphone"), true);
  assert.equal(isRelevant("sm7b", "Shure SM58 Microphone"), false);
  assert.equal(isRelevant("iphone 15 pro", "Apple iPhone 15 Pro 128GB"), true);
  assert.equal(isRelevant("iphone 15 pro", "Apple iPhone 14 Pro"), false);
});

test("requires at least half of the plain words", () => {
  assert.equal(
    isRelevant("cheap wireless headphones", "Sony Wireless Headphones"),
    true
  );
  assert.equal(isRelevant("wireless headphones", "Bluetooth Speaker"), false);
  assert.equal(isRelevant("headphone", "Kids Headphones"), true);
});

test("removes accessories, bundles and third-party parts", () => {
  const searched = "blue yeti microphone";
  assert.equal(isNoise("Shock Mount for Blue Yeti", searched), true);
  assert.equal(isNoise("Blue Yeti Streaming Kit", searched), true);
  assert.equal(isNoise("Foam Cover compatible with Blue Yeti", searched), true);
  assert.equal(isNoise("Designed for Blue Yeti Microphone", searched), true);
  assert.equal(isNoise("Blue Yeti USB Microphone", searched), false);
});

test("keeps a product that comes with an accessory", () => {
  assert.equal(
    isRelevant(
      "sony headphones",
      "Sony WH-1000XM5 Headphones with Carrying Case"
    ),
    true
  );
});

test("keeps accessories and bundles when the shopper asks for them", () => {
  assert.equal(
    isRelevant("sm7b pop filter", "Pop Filter for Shure SM7B"),
    true
  );
  assert.equal(isRelevant("drum kit", "Electronic Drum Kit"), true);
  assert.equal(
    isRelevant(
      "case compatible with iphone 15",
      "Clear Case compatible with iPhone 15"
    ),
    true
  );
});

test("a search of only filler words keeps every listing", () => {
  assert.equal(isRelevant("the", "Anything At All"), true);
});
