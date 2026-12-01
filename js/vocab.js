// Vocabulary: how chips and the form slider map onto words found in post tags and captions.
// `syn` terms are matched against the library. `q` is the short keyword used for the optional open-web search.

export const AESTHETICS = [
  { id: 'solarpunk', label: 'Solarpunk', q: 'solarpunk', syn: ['solarpunk', 'solar punk', 'eco futurism', 'ecofuturism', 'green architecture', 'biophilic', 'plants'] },
  { id: 'midcentury', label: 'Mid-Century', q: 'mid-century modern', syn: ['mid-century', 'midcentury', 'mid century', 'mcm', '1950s', '1960s', '60s', '50s', 'eames', 'vintage design', 'retro'] },
  { id: 'parametric', label: 'Parametric', q: 'parametric', syn: ['parametric', 'grasshopper', 'computational', 'algorithmic', 'voronoi', 'lattice', 'rhino'] },
  { id: 'generative', label: 'Generative', q: 'generative', syn: ['generative', 'procedural', 'algorithmic', 'creative coding', 'generative design'] },
  { id: 'glossy', label: 'Glossy', q: 'glossy', syn: ['glossy', 'gloss', 'shiny', 'lacquer', 'lacquered', 'polished', 'high gloss', 'reflective'] },
  { id: 'techy', label: 'Techy', q: 'futuristic', syn: ['tech', 'techy', 'futuristic', 'electronics', 'gadget', 'device', 'consumer electronics', 'sci-fi', 'scifi', 'cyber', 'robot'] },
  { id: 'soft', label: 'Soft', q: 'soft', syn: ['soft', 'rounded', 'pillowy', 'plush', 'upholstered', 'pastel', 'gentle', 'cushion'] },
  { id: 'angular', label: 'Angular', q: 'angular', syn: ['angular', 'sharp', 'faceted', 'wedge', 'edgy', 'polygonal', 'origami'] },
  { id: 'emotive', label: 'Emotive', q: 'sculptural', syn: ['emotive', 'emotional', 'sculptural', 'expressive', 'poetic', 'moody', 'playful', 'whimsical', 'character'] },
  { id: 'juxtaposed', label: 'Juxtaposed', q: 'contrast', syn: ['juxtaposed', 'juxtaposition', 'contrast', 'contrasting', 'mixed materials', 'hybrid', 'unexpected'] },
  { id: 'brutalist', label: 'Brutalist', q: 'brutalist', syn: ['brutalist', 'brutalism', 'concrete', 'monolithic', 'raw', 'heavy'] },
  { id: 'bauhaus', label: 'Bauhaus', q: 'bauhaus', syn: ['bauhaus', 'modernist', 'modernism', 'functionalism', 'dieter rams', 'braun'] },
  { id: 'biomorphic', label: 'Biomorphic', q: 'biomorphic', syn: ['biomorphic', 'biomimicry', 'biomimetic', 'organic', 'nature inspired', 'bionic', 'cellular'] },
  { id: 'translucent', label: 'Translucent', q: 'translucent', syn: ['translucent', 'transparent', 'frosted', 'glass', 'acrylic', 'clear', 'resin'] },
  { id: 'chrome', label: 'Chrome', q: 'chrome', syn: ['chrome', 'metallic', 'liquid metal', 'mirror', 'aluminium', 'aluminum', 'steel', 'anodized'] },
  { id: 'minimal', label: 'Minimal', q: 'minimalist', syn: ['minimal', 'minimalist', 'minimalism', 'simple', 'clean', 'essential', 'muji'] },
];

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
export const formWeights = (v) => ({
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
