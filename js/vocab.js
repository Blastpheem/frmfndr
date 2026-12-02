// Vocabulary: how chips and the form slider map onto words found in post tags and captions.
// `syn` terms are matched against the library. `q` is the short keyword used for the optional open-web search.

export const AESTHETICS = [
  { id: 'solarpunk', label: 'Solarpunk', q: 'solarpunk', vis: ["a solarpunk building covered in plants", "an optimistic eco-futuristic design with greenery and solar panels"], syn: ['solarpunk', 'solar punk', 'eco futurism', 'ecofuturism', 'green architecture', 'biophilic', 'plants'] },
  { id: 'midcentury', label: 'Mid-Century', q: 'mid-century modern', vis: ["a mid-century modern design object from the 1960s", "a mid-century modern chair in teak and walnut"], syn: ['mid-century', 'midcentury', 'mid century', 'mcm', '1950s', '1960s', '60s', '50s', 'eames', 'vintage design', 'retro'] },
  { id: 'parametric', label: 'Parametric', q: 'parametric', vis: ["a parametric design with a computational lattice pattern", "a complex algorithmic surface made of repeating cells"], syn: ['parametric', 'grasshopper', 'computational', 'algorithmic', 'voronoi', 'lattice', 'rhino'] },
  { id: 'generative', label: 'Generative', q: 'generative', vis: ["a generative design form created by an algorithm", "an intricate generatively designed structure"], syn: ['generative', 'procedural', 'algorithmic', 'creative coding', 'generative design'] },
  { id: 'glossy', label: 'Glossy', q: 'glossy', vis: ["a glossy, shiny, reflective product", "a high-gloss lacquered object with bright reflections"], syn: ['glossy', 'gloss', 'shiny', 'lacquer', 'lacquered', 'polished', 'high gloss', 'reflective'] },
  { id: 'techy', label: 'Techy', q: 'futuristic', vis: ["a futuristic consumer electronics device", "a high-tech gadget with screens and buttons"], syn: ['tech', 'techy', 'futuristic', 'electronics', 'gadget', 'device', 'consumer electronics', 'sci-fi', 'scifi', 'cyber', 'robot'] },
  { id: 'soft', label: 'Soft', q: 'soft', vis: ["a soft, rounded, pillowy product", "a gentle, plush, upholstered object"], syn: ['soft', 'rounded', 'pillowy', 'plush', 'upholstered', 'pastel', 'gentle', 'cushion'] },
  { id: 'angular', label: 'Angular', q: 'angular', vis: ["a sharp, angular, faceted object", "a product with hard edges and triangular facets"], syn: ['angular', 'sharp', 'faceted', 'wedge', 'edgy', 'polygonal', 'origami'] },
  { id: 'emotive', label: 'Emotive', q: 'sculptural', vis: ["an expressive, emotive sculptural design object", "a playful product with character and personality"], syn: ['emotive', 'emotional', 'sculptural', 'expressive', 'poetic', 'moody', 'playful', 'whimsical', 'character'] },
  { id: 'juxtaposed', label: 'Juxtaposed', q: 'contrast', vis: ["a design that juxtaposes contrasting materials", "an object combining two very different materials"], syn: ['juxtaposed', 'juxtaposition', 'contrast', 'contrasting', 'mixed materials', 'hybrid', 'unexpected'] },
  { id: 'brutalist', label: 'Brutalist', q: 'brutalist', vis: ["a brutalist object made of raw concrete", "a heavy monolithic brutalist form"], syn: ['brutalist', 'brutalism', 'concrete', 'monolithic', 'raw', 'heavy'] },
  { id: 'bauhaus', label: 'Bauhaus', q: 'bauhaus', vis: ["a bauhaus style design with primary colors and simple geometry", "a functional modernist product in the style of Dieter Rams"], syn: ['bauhaus', 'modernist', 'modernism', 'functionalism', 'dieter rams', 'braun'] },
  { id: 'biomorphic', label: 'Biomorphic', q: 'biomorphic', vis: ["a biomorphic form inspired by living organisms", "an organic shape that looks like a shell, bone or plant"], syn: ['biomorphic', 'biomimicry', 'biomimetic', 'organic', 'nature inspired', 'bionic', 'cellular'] },
  { id: 'translucent', label: 'Translucent', q: 'translucent', vis: ["a translucent frosted glass or acrylic object", "a transparent product you can see through"], syn: ['translucent', 'transparent', 'frosted', 'glass', 'acrylic', 'clear', 'resin'] },
  { id: 'chrome', label: 'Chrome', q: 'chrome', vis: ["a chrome mirror-finish metallic object", "a polished liquid-metal surface"], syn: ['chrome', 'metallic', 'liquid metal', 'mirror', 'aluminium', 'aluminum', 'steel', 'anodized'] },
  { id: 'minimal', label: 'Minimal', q: 'minimalist', vis: ["a minimalist product with clean simple lines", "a minimal object on a plain white background"], syn: ['minimal', 'minimalist', 'minimalism', 'simple', 'clean', 'essential', 'muji'] },
];

// Visual anchors for the form slider (used with image embeddings).
export const FORM_VIS = {
  soft: ['a soft organic rounded form', 'a smooth biomorphic object with flowing curves', 'a pebble-shaped product with no sharp edges'],
  primitive: ['a simple geometric object made of basic shapes like a sphere, cube and cylinder', 'a minimal form built from pure geometric primitives'],
  angular: ['a sharp angular faceted object', 'a product with hard straight edges and triangular facets', 'an angular wedge-shaped design with pointed corners'],
};

// Visual anchors used to push non-design images (memes, screenshots, selfies) down.
export const QUALITY_VIS = {
  good: ['a product design photo of an object', 'an industrial design sketch', 'a 3D render of a designed object', 'a photo of furniture', 'an interior design photo', 'a photo of architecture', 'a concept car design', 'a color palette swatch', 'a close-up of a material texture'],
  junk: ['a screenshot of a social media post', 'a meme with text', 'a page of text', 'a selfie of a person', 'a cartoon or anime drawing', 'a photo of food', 'a logo or icon'],
};

// The form slider blends three vocabularies. Position 0 = soft, 50 = primitive, 100 = angular.
export const FORM_SETS = {
  soft: ['organic', 'curved', 'curve', 'curvy', 'fluid', 'flowing', 'soft', 'rounded', 'round', 'blob', 'pebble', 'biomorphic', 'smooth', 'wave', 'sculptural', 'amorphous'],
  primitive: ['geometric', 'geometry', 'primitive', 'sphere', 'cube', 'cylinder', 'cone', 'circle', 'square', 'circular', 'pure form', 'shapes', 'minimal', 'simple', 'modular'],
  angular: ['angular', 'faceted', 'sharp', 'edge', 'edges', 'polygon', 'polygonal', 'low poly', 'wedge', 'crystal', 'shard', 'brutalist', 'origami', 'folded', 'triangular'],
};

const FORM_ZONES = [
  { max: 15, name: 'organic' },
  { max: 38, name: 'soft curved' },
  { max: 62, name: 'geometric primitive' },
  { max: 85, name: 'faceted' },
  { max: 101, name: 'angular' },
];
export const formZone = (v) => FORM_ZONES.find((z) => v < z.max);
// v === null means "any form": the slider is switched off.
export const formWeights = (v) => (v === null || v === undefined ? { soft: 0, primitive: 0, angular: 0 } : {
  soft: Math.max(0, (50 - v) / 50),
  primitive: Math.max(0, 1 - Math.abs(v - 50) / 50),
  angular: Math.max(0, (v - 50) / 50),
});

// Fallback categories, used until the library loads (the library carries its own list).
export const DEFAULT_GROUPS = [
  { id: 'product', label: 'Product & ID' },
  { id: 'cmf', label: 'CMF' },
  { id: 'auto', label: 'Automotive' },
  { id: 'interiors', label: 'Interiors & Architecture' },
  { id: 'computational', label: 'Biomimicry & Computational' },
];
