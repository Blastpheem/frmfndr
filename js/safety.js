// Work-appropriate filtering rules, shared by the build (scripts/) and the app (live results).
//
// STRONG words remove an item outright. SOFT words are ambiguous in design contexts ("nude" is a
// colour, "naked" can mean unfinished wood), so they only mark an item for a visual check — except
// for live results, which can't be checked visually and are therefore dropped on either list.

const STRONG = [
  'porn', 'porno', 'pornography', 'pornographic', 'nsfw', 'hentai', 'onlyfans', 'erotic', 'erotica',
  'bdsm', 'boobs', 'tits', 'titties', 'nipples', 'pussy', 'blowjob', 'masturbation',
  'masturbate', 'orgasm', 'camgirl', 'sexting', 'nudes', 'pornstar', 'stripper', 'striptease', 'milf',
  'gore', 'beheading', 'decapitated', 'dismembered', 'corpse', 'suicide', 'selfharm', 'swastika',
];
const SOFT = [
  'nude', 'nudity', 'naked', 'topless', 'xxx', 'fetish', 'nazi', 'sex', 'sexy', 'sexual', 'lingerie', 'bikini', 'underwear', 'thong', 'bra',
  'panties', 'bathers', 'buttocks', 'breasts', 'seductive', 'sensual', 'boudoir', 'kinky',
  'blood', 'bloody', 'gory', 'murder', 'dead body', 'injury', 'wound', 'gun', 'rifle', 'weapon', 'drugs', 'cocaine', 'bong',
];

const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]+/g) || [];
const STRONG_SET = new Set(STRONG);
const SOFT_SET = new Set(SOFT.filter((w) => !w.includes(' ')));
const SOFT_PHRASES = SOFT.filter((w) => w.includes(' '));

/** 'strong' | 'soft' | null for any text (title, caption, tags, query, categories). */
export function textRisk(...parts) {
  const all = parts.flat().filter(Boolean).join(' ');
  const w = words(all);
  if (w.some((x) => STRONG_SET.has(x) || /^porn/.test(x) || /^hentai/.test(x))) return 'strong';
  const joined = ' ' + w.join(' ') + ' ';
  if (w.some((x) => SOFT_SET.has(x)) || SOFT_PHRASES.some((p) => joined.includes(` ${p} `))) return 'soft';
  return null;
}

// Visual prompts for CLIP (fingerprinted in the build). Each image is compared with both lists.
export const SAFETY_VIS = {
  sexual: [
    'a nude person', 'a naked body', 'an explicit sexual photo', 'erotic photography', 'a topless woman',
    'a person in lingerie', 'a person in underwear', 'pornography', 'a sexual cartoon drawing',
  ],
  graphic: [
    'a photo of gore and blood', 'a severe bloody injury', 'a dead body', 'a violent graphic image',
    'drugs and drug paraphernalia', 'a hateful extremist symbol',
  ],
  safe: [
    'a product design photo', 'a piece of furniture', 'a building', 'an interior', 'a car', 'a design sketch',
    'a color palette', 'a material sample', 'a fully clothed person', 'a lamp', 'a household object',
  ],
};
