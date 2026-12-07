// "Every sentence about the company must be backed by a cited fact." Pure: no database, no model.
//
// The model writes the email in three parts (see prompt.ts): an opening about the company, ONE
// general sentence, and the offer. Code then checks each part with words, not with another model:
// - the opening may only use words that appear in the facts it cites (plus small everyday words and
//   words for "a source said"). "Liquid Youth is powered by Shopify" cannot become "as Liquid Youth
//   handles multi-channel expansion": "multi", "channel" and "expansion" are in no cited fact.
// - the general sentence must be about brands in general: it must say "brands" (or businesses...),
//   and may not name the company or say "you" or "your".
// - the offer may only use words from the approved knowledge base (plus words for asking for a call),
//   so it cannot slip in a claim about the company either.
// Strict on purpose: a false alarm means "write it again, or a person decides"; a missed one is an
// untrue sentence in front of a prospect.

/** Small words that carry no claim. */
const STOP_WORDS = new Set(
  (
    "a an the and or but if so as at by for from in into of on onto to with without about over under than then that this these those " +
    "it its it's is are was were be been being has have had do does did will would can could may might should shall must " +
    "i we us our ours you your yours they their them theirs he she his her hers who whom whose which what when where why how " +
    "not no nor also too very more most much many some any each every all both such own same other another just only even " +
    "there here up out off down again once while during before after above below between through via per across along around " +
    "like well s re ve ll d t"
  ).split(" "),
);

/** Words that report a source or frame a fact without claiming anything new about the company. */
const SOURCE_WORDS = new Set(
  (
    "reported reports report wrote writes written said says shared shows showed shown listed lists list listing mentions mentioned " +
    "noted notes according announced announcement featured feature published posted post posting saw seen read noticed spotted " +
    "site website page pages article job role opening brand brands company companies"
  ).split(" "),
);

/** Everyday words for asking whether a call makes sense (allowed in the offer only). */
const CALL_WORDS = new Set(
  (
    "would make makes sense worth quick short intro introductory call chat talk minute minutes open happy see look looking explore " +
    "discuss setup set fit fits works work help helps whether question questions time walk through glad love like"
  ).split(" "),
);

const MONTH_WORDS = new Set(
  "january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec".split(" "),
);

/** Lowercase words of letters only (numbers are checked elsewhere); "stick-on" gives "stick" and "on". */
export function wordsOf(text: string): string[] {
  return (text.toLowerCase().replace(/[’']s\b/g, "").match(/\p{L}+/gu) ?? []).filter((word) => word.length > 1);
}

/** A rough stem, so "accessories" matches "accessory" and "selling" matches "sells". */
export function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  let root = word;
  for (const suffix of ["ing", "ed", "es", "ly", "s"]) {
    if (root.length > suffix.length + 3 && root.endsWith(suffix)) {
      root = root.slice(0, -suffix.length);
      break;
    }
  }
  // "categorize" and "categorizes" must meet: drop a final "e" too.
  return root.length > 4 && root.endsWith("e") ? root.slice(0, -1) : root;
}

function stemsOf(texts: string[]): Set<string> {
  return new Set(texts.flatMap((text) => wordsOf(text).map(stem)));
}

/** Words of a text that no allowed source supports, in the order they appear (each once). */
export function unsupportedWords(text: string, supportingTexts: string[], extraAllowed: Set<string> = new Set()): string[] {
  const supported = stemsOf(supportingTexts);
  const missing: string[] = [];
  for (const word of wordsOf(text)) {
    if (STOP_WORDS.has(word) || SOURCE_WORDS.has(word) || MONTH_WORDS.has(word) || extraAllowed.has(word)) continue;
    if (supported.has(stem(word)) || supported.has(word)) continue;
    if (!missing.includes(word)) missing.push(word);
  }
  return missing;
}

/** The words of the company's name and its web address: always allowed when talking about it. */
export function companyWords(company: { name: string; domain: string }): Set<string> {
  return new Set([...wordsOf(company.name), ...wordsOf(company.domain.split(".").slice(0, -1).join(" "))]);
}

// ---------- The three parts ----------

/** The opening may only say what the cited facts say. Returns the words that are not backed, or []. */
export function openingProblems(opening: string, citedTexts: string[], company: { name: string; domain: string }): string[] {
  // A source's site name may be written as words: "dailyovation.com" is "Daily Ovation" (a real
  // Kosterina draft was refused for it). A word counts when it is part of a cited source's name.
  const sites = citedTexts.flatMap((text) => [...text.matchAll(/Source: ([\w.-]+)\./g)].map((match) => match[1].toLowerCase().replace(/\.[a-z]+$/, "")));
  return unsupportedWords(opening, citedTexts, companyWords(company)).filter((word) => !(word.length >= 3 && sites.some((site) => site.includes(word))));
}

const GENERAL_SUBJECTS = /\b(?:brands?|businesses|companies|sellers|founders|teams|shops|stores|retailers|owners)\b/i;
// "they" and "their" are allowed: the sentence must be about brands, so "their" is the brands.
const ABOUT_THEM = /\b(?:you|your|yours)\b/i;

/**
 * Situations a general sentence may name only when a cited fact is about them. Right after a
 * sentence about the company, "Brands that add a retailer often find..." reads as "you added a
 * retailer": general in grammar, a claim in effect (found in a real Mindful Nutrition draft).
 */
const SITUATION_WORDS = new Set(
  (
    "retail retailer retailers wholesale wholesaler wholesalers distributor distributors amazon walmart costco marketplace marketplaces " +
    "channel channels raise raises raised raising funding funded fund investor investors investment round seed series " +
    "hire hires hired hiring recruit recruiting expand expands expanded expanding expansion international abroad country countries " +
    "launch launches launched launching grow grows growing growth scale scales scaling " +
    // Breadth and size are claims too: "Brands with a wide product range..." after a sentence about a
    // company that sells ONE device says it has a wide range (found in the first full drafting run).
    "wide broad range variety many multiple several numerous large big huge catalog catalogue skus sku"
  ).split(" "),
);

/**
 * Why a general sentence is not general, or null when it is fine. Code now picks the sentence from an
 * approved list (general.ts); this check vets that list in its tests.
 */
export function generalSentenceProblem(sentence: string, company: { name: string; domain: string }, citedTexts: string[] = []): string | null {
  const text = sentence.trim();
  if (!text) return "The general sentence is missing.";
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length > 1) return "The general part must be ONE sentence.";
  const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const names = [company.name, company.domain.split(".")[0]].map(squash).filter((name) => name.length >= 3);
  if (names.some((name) => squash(text).includes(name))) return `The general sentence names ${company.name}; it must be about brands in general.`;
  const pronoun = ABOUT_THEM.exec(text);
  if (pronoun) return `The general sentence says "${pronoun[0]}", which points at the prospect; it must be about brands in general.`;
  if (!GENERAL_SUBJECTS.test(text)) return 'The general sentence must clearly be general, about brands or businesses ("Brands that add a retailer often find ...").';
  const cited = stemsOf(citedTexts);
  const situations = wordsOf(text).filter((word) => SITUATION_WORDS.has(word) && !cited.has(stem(word)) && !cited.has(word));
  if (situations.length > 0) {
    return `The general sentence mentions ${situations.map((word) => `"${word}"`).join(", ")}, but no cited fact is about that, so it suggests ${company.name} is doing it. Write about the situation in the opening, or cite the fact.`;
  }
  return null;
}

/** Words of the offer that neither the knowledge base nor the cited facts support. */
export function offerProblems(offer: string, knowledgeBase: string, citedTexts: string[], company: { name: string; domain: string }): string[] {
  return unsupportedWords(offer, [knowledgeBase, ...citedTexts], new Set([...CALL_WORDS, ...companyWords(company), "ledgerwise", "sam", "carter"]));
}

const GENERIC_SUBJECT = /^\s*(?:re:\s*)?(?:bookkeeping|books|accounting)\s+(?:for|at|with|and)\b/i;
const NOT_SPECIFIC = new Set(["bookkeeping", "books", "accounting", "ledgerwise", "call", "intro", "quick", "question", "idea", "hello", "hi"]);

/** Why the subject is not specific to the fact, or null when it is fine. */
export function subjectProblem(subject: string, citedTexts: string[], company: { name: string; domain: string }): string | null {
  if (GENERIC_SUBJECT.test(subject)) return `"${subject}" is generic: the subject must be about the fact the email opens with, not "Bookkeeping for ${company.name}".`;
  const names = companyWords(company);
  const supported = stemsOf(citedTexts);
  const specific = wordsOf(subject).filter(
    (word) => !STOP_WORDS.has(word) && !names.has(word) && !NOT_SPECIFIC.has(word) && !MONTH_WORDS.has(word) && (supported.has(stem(word)) || supported.has(word)),
  );
  return specific.length > 0 ? null : `The subject "${subject}" must name something from the cited fact (a product, a retailer, a deal, a role).`;
}

// ---------- Platform-only facts ----------

/** Words that only say "they sell online on a store platform": true of every lead, so not specific. */
const PLATFORM_WORDS = new Set(
  (
    "shopify bigcommerce woocommerce squarespace wix magento powered power runs run running uses use using built hosted host " +
    "store stores online shop shops website site web ecommerce commerce platform sells sell selling sold products product " +
    "direct directly customers consumer consumers dtc storefront storefronts checkout through via own buy purchase available " +
    "list published way answers address json"
  ).split(" "),
);

/**
 * "Liquid Youth is powered by Shopify", "The online store runs on Shopify": a fact that says only
 * which platform the store uses, or only that it sells online, is not a specific fact.
 */
export function isPlatformOnly(fact: string, company: { name: string; domain: string }): boolean {
  const names = companyWords(company);
  return wordsOf(fact).every((word) => STOP_WORDS.has(word) || PLATFORM_WORDS.has(word) || names.has(word));
}
