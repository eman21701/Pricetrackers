/**
 * Keeps only retailer listings that match what the shopper searched for.
 *
 * Retailers return their own idea of "related" products: accessories,
 * bundles and third-party parts made "for" the searched item. The rules
 * below remove that noise so a search for a specific model shows that model.
 */

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "by",
  "for",
  "in",
  "of",
  "on",
  "the",
  "to",
  "with"
]);

/** Products that are usually made to go with something else. */
const ACCESSORY_WORDS = new Set([
  "adapter",
  "arm",
  "bracket",
  "cable",
  "case",
  "charger",
  "cord",
  "cover",
  "cushion",
  "decal",
  "filter",
  "foam",
  "holder",
  "mount",
  "pad",
  "pads",
  "protector",
  "shield",
  "skin",
  "sleeve",
  "stand",
  "strap",
  "windscreen"
]);

/** Words that mark a listing as a multi-item set. */
const BUNDLE_WORDS = new Set(["bundle", "combo", "kit", "set"]);

/** Phrases used by third-party sellers for parts that fit another product. */
const THIRD_PARTY_PHRASES = [
  "compatible with",
  "replacement for",
  "for use with",
  "designed for",
  "fits"
];

/** Share of the query's plain words a title must contain. */
const MIN_WORD_MATCH = 0.5;

/**
 * Lowercases text and splits it into letters-and-digits words.
 * @param {string} text Any text.
 * @returns {string[]}
 */
export function tokenize(text) {
  return String(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Removes a trailing plural "s" so "microphones" matches "microphone".
 * @param {string} word Lowercase word.
 */
function singular(word) {
  return word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
}

/**
 * Splits a search into model numbers (any word with a digit, such as
 * "sm7b" or "2020") and plain words.
 * @param {string} query Shopper's search text.
 */
export function parseQuery(query) {
  const words = tokenize(query).filter((word) => !STOP_WORDS.has(word));
  return {
    all: new Set(words),
    models: words.filter((word) => /\d/.test(word)),
    plain: words.filter((word) => !/\d/.test(word)).map(singular)
  };
}

/**
 * True when every model number appears in the title. Spaces and dashes are
 * ignored, so "SM-7B" and "SM 7B" both match "sm7b".
 * @param {string[]} models Model numbers from the query.
 * @param {string} title Listing title.
 */
function hasAllModels(models, title) {
  const compact = title.toLowerCase().replace(/[^a-z0-9]/g, "");
  return models.every((model) => compact.includes(model));
}

/**
 * Share of the query's plain words that appear in the title.
 * @param {string[]} plain Plain query words, singular.
 * @param {string[]} titleWords Title words.
 */
function wordMatch(plain, titleWords) {
  if (plain.length === 0) {
    return 1;
  }
  const have = new Set(titleWords.map(singular));
  return plain.filter((word) => have.has(word)).length / plain.length;
}

/**
 * True when the title names a word from the list that the shopper did not
 * search for.
 * @param {string[]} words Title words to check.
 * @param {Set<string>} list Words that mark noise.
 * @param {Set<string>} searched Words in the query.
 */
function hasUnsearched(words, list, searched) {
  return words.some((word) => list.has(word) && !searched.has(word));
}

/**
 * True when the listing looks like an accessory, bundle or third-party part
 * the shopper did not ask for. Accessory words are checked only before
 * " with ", so "Headphones with Carrying Case" still counts as headphones.
 * @param {string} title Listing title.
 * @param {string} query Shopper's search text.
 */
export function isNoise(title, query) {
  const lower = title.toLowerCase();
  const mainPart = lower.split(" with ")[0];
  const searched = new Set(tokenize(query));
  const searchedText = tokenize(query).join(" ");

  if (hasUnsearched(tokenize(mainPart), ACCESSORY_WORDS, searched)) {
    return true;
  }
  if (hasUnsearched(tokenize(lower), BUNDLE_WORDS, searched)) {
    return true;
  }
  return THIRD_PARTY_PHRASES.some(
    (phrase) =>
      new RegExp(`\\b${phrase}\\b`).test(lower) &&
      !searchedText.includes(phrase)
  );
}

/**
 * True when a listing title matches the search.
 * @param {string} query Shopper's search text.
 * @param {string} title Listing title.
 */
export function isRelevant(query, title) {
  const parsed = parseQuery(query);
  return (
    hasAllModels(parsed.models, title) &&
    wordMatch(parsed.plain, tokenize(title)) >= MIN_WORD_MATCH &&
    !isNoise(title, query)
  );
}
