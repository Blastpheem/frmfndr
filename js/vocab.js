// Vocabulary: how chips and the form slider map onto words found in post tags and captions.
// `syn` terms are matched against the library. `q` is the short keyword used for the optional open-web search.

// Each aesthetic is defined three ways:
//   labels — precise words that reliably mean this look when they appear in tags/titles/captions.
//            Used to find training examples for the chip's image classifier and for keyword mode.
//   vis    — descriptions of what it looks like (CLIP), several angles on the same idea.
//   neg    — what it is easily confused with, so the visual score measures the difference.
// The build (scripts/chips.mjs) turns these into an explicit chip tag on every image.
export const AESTHETICS = [
  { id: 'solarpunk', label: 'Solarpunk', q: 'solarpunk',
    labels: ['solarpunk', 'solar punk', 'ecofuturism', 'eco futurism', 'biophilic', 'green roof', 'vertical garden', 'living wall', 'vertical forest', 'eco architecture'],
    vis: ['a futuristic building overgrown with plants and trees', 'an eco-futuristic city with greenery and solar panels', 'architecture with hanging gardens and green terraces'],
    neg: ['a plain potted plant', 'a forest landscape', 'a normal office building'] },
  { id: 'midcentury', label: 'Mid-Century', q: 'mid-century modern',
    labels: ['mid century', 'midcentury', 'mid century modern', 'mcm', 'eames', 'saarinen', 'george nelson', 'arne jacobsen', 'hans wegner', 'danish modern', 'scandinavian modern', 'atomic age', 'space age', 'finn juhl', 'jens risom', 'bertoia', 'noguchi'],
    vis: ['a mid-century modern chair with tapered wooden legs', 'a 1950s modernist teak sideboard', 'a mid-century modern living room with walnut furniture', 'an Eames style molded plywood chair'],
    neg: ['a contemporary minimalist white product', 'an antique ornate Victorian chair', 'a modern office chair'] },
  { id: 'parametric', label: 'Parametric', q: 'parametric',
    labels: ['parametric', 'parametricism', 'grasshopper', 'voronoi', 'computational design', 'algorithmic design', 'zaha hadid', 'diagrid', 'tessellation', 'gyroid'],
    vis: ['a parametric architectural facade with flowing repeated panels', 'a computational lattice structure of varying cells', 'a voronoi patterned object', 'a curving parametric pavilion made of ribs'],
    neg: ['a regular brick wall', 'a plain grid pattern', 'a simple box building'] },
  { id: 'generative', label: 'Generative', q: 'generative',
    labels: ['generative', 'generative design', 'generative art', 'procedural', 'creative coding', 'topology optimization', 'topology optimized', 'algorithmic art', 'reaction diffusion', 'l system'],
    vis: ['an intricate algorithmically generated form', 'a topology optimized structure that looks like bone', 'generative art made of thousands of lines', 'a procedurally generated 3D pattern'],
    neg: ['a hand drawn sketch', 'a simple geometric logo', 'a photo of a plain object'] },
  { id: 'glossy', label: 'Glossy', q: 'glossy',
    labels: ['glossy', 'high gloss', 'high-gloss', 'gloss', 'glossy finish', 'gloss finish', 'gloss white', 'gloss black', 'glossy plastic', 'lacquered', 'patent leather', 'piano black', 'gloss lacquer', 'high shine'], maxShare: 0.01,
    vis: ['a modern high-gloss plastic product shining under studio light', 'a glossy lacquered contemporary object with sharp bright reflections', 'a shiny wet-look candy-colored surface with mirror-like highlights', 'a glossy car body or product render'],
    neg: ['a matte object with no reflections', 'a rough textured surface', 'a soft fabric object', 'an antique ornate decorative object', 'a traditional glazed ceramic bowl or vase'] },
  { id: 'techy', label: 'Techy', q: 'futuristic gadget',
    labels: ['gadget', 'consumer electronics', 'electronics', 'smartphone', 'headphones', 'earbuds', 'speaker', 'keyboard', 'wearable', 'drone', 'robot', 'controller', 'console', 'vr headset', 'sci fi', 'cyberpunk', 'futuristic'],
    vis: ['a sleek futuristic consumer electronics device', 'a high-tech gadget with a screen and controls', 'a sci-fi product render with glowing details', 'a robot or drone product design'],
    neg: ['a wooden chair', 'a ceramic vase', 'a handmade craft object', 'a drinking glass or glass vessel', 'an antique decorative object'] },
  { id: 'soft', label: 'Soft', q: 'soft',
    labels: ['plush', 'upholstered', 'pillow', 'cushion', 'cushioned', 'padded', 'puffy', 'puffer', 'inflatable', 'boucle', 'squishy', 'quilted', 'pillowy', 'soft form', 'soft furniture', 'soft seating'],
    vis: ['a soft puffy upholstered object', 'a plush pillowy sofa with rounded cushions', 'a squishy inflatable rounded product', 'a quilted padded soft form'],
    neg: ['a hard metal object with sharp edges', 'a rigid glass object', 'a concrete block', 'a flat carpet or rug', 'a dress or garment'] },
  { id: 'angular', label: 'Angular', q: 'angular',
    labels: ['angular', 'faceted', 'polygonal', 'low poly', 'origami', 'wedge', 'folded', 'crystalline', 'deconstructivist', 'zigzag'],
    vis: ['a sharply faceted angular object with flat planes', 'a wedge shaped product with hard pointed corners', 'a folded origami-like form with crisp creases', 'a low poly crystalline sculpture'],
    neg: ['a smooth round blob', 'a soft cushion', 'a sphere'] },
  { id: 'emotive', label: 'Emotive', q: 'expressive sculptural',
    labels: ['emotive', 'expressive', 'whimsical', 'playful', 'anthropomorphic', 'poetic', 'cute', 'character design', 'surreal', 'surrealist'],
    vis: ['an expressive sculptural object full of personality', 'a playful whimsical product with a face or character', 'a surreal poetic design object', 'an anthropomorphic product that looks alive'],
    neg: ['a plain generic product photo', 'a technical diagram', 'an ordinary office object', 'a wall light fixture'], maxShare: 0.012 },
  { id: 'juxtaposed', label: 'Juxtaposed', q: 'contrasting materials',
    labels: ['juxtaposition', 'juxtaposed', 'juxtaposes', 'contrasting materials', 'mixed materials', 'material contrast', 'contrasts'],
    vis: ['an object combining two strongly contrasting materials', 'rough stone joined with polished metal', 'natural wood fused with bright plastic', 'an object half raw and half refined'],
    neg: ['an object made of a single material', 'a plain white object', 'a uniform surface', 'a house exterior'], maxShare: 0.008 },
  { id: 'brutalist', label: 'Brutalist', q: 'brutalist',
    labels: ['brutalist', 'brutalism', 'beton brut', 'raw concrete', 'board formed concrete', 'monolithic'],
    vis: ['a massive brutalist building of raw board-marked concrete', 'a heavy monolithic concrete object', 'blocky brutalist architecture with repetitive concrete forms'],
    neg: ['a light glass office tower', 'a wooden cabin', 'a delicate ornament'] },
  { id: 'bauhaus', label: 'Bauhaus', q: 'bauhaus',
    labels: ['bauhaus', 'dieter rams', 'braun', 'ulm school', 'de stijl', 'marcel breuer', 'mies van der rohe', 'wilhelm wagenfeld', 'marianne brandt', 'functionalism', 'functionalist', 'tubular steel'],
    vis: ['a bauhaus design with primary colors and simple geometric shapes', 'a tubular steel chair in the bauhaus style', 'a functional modernist appliance in the style of Dieter Rams', 'de stijl composition of red yellow and blue rectangles'],
    neg: ['an ornate baroque object', 'an organic blob shaped product', 'a rustic handmade object'] },
  { id: 'biomorphic', label: 'Biomorphic', q: 'biomorphic',
    labels: ['biomorphic', 'biomimicry', 'biomimetic', 'bionic', 'organic form', 'organic forms', 'organic shape', 'zoomorphic', 'bio inspired', 'nature inspired'],
    vis: ['a biomorphic object shaped like a living organism', 'a flowing organic form resembling bone or shell', 'a product inspired by plant or animal anatomy', 'a smooth blob-like organic sculpture'],
    neg: ['a rectangular box', 'a geometric grid structure', 'a straight-lined modernist building'] },
  { id: 'translucent', label: 'Translucent', q: 'translucent',
    labels: ['translucent', 'transparent', 'frosted', 'frosted glass', 'acrylic', 'perspex', 'plexiglass', 'lucite', 'polycarbonate', 'see through', 'clear resin', 'blown glass', 'art glass', 'glass vessel', 'glass vase', 'stained glass', 'murano'],
    vis: ['a translucent frosted object glowing with light', 'a transparent clear acrylic product', 'an object made of colored see-through glass', 'a semi-transparent resin form'],
    neg: ['an opaque painted object', 'a solid wooden object', 'a matte black product'] },
  { id: 'chrome', label: 'Chrome', q: 'chrome',
    labels: ['chrome', 'chromed', 'chrome plated', 'chromium plated', 'mirror polished', 'mirrored', 'liquid metal', 'polished steel', 'polished aluminium', 'polished aluminum', 'stainless steel'],
    vis: ['a mirror-polished chrome object reflecting its surroundings', 'a liquid metal surface with silver reflections', 'a chrome-plated tubular steel frame', 'a shiny polished stainless steel product'],
    neg: ['a matte grey plastic object', 'a painted colorful object', 'a wooden object', 'an antique ornate silver object', 'antique silverware or a silver teapot'] },
  { id: 'minimal', label: 'Minimal', q: 'minimalist',
    labels: ['minimal', 'minimalist', 'minimalism', 'muji', 'reductive', 'less is more', 'pared back', 'pared down'],
    vis: ['a minimalist object with very few parts on an empty background', 'a reduced simple form in a single color', 'a calm minimal interior with almost nothing in it'],
    neg: ['a busy cluttered room', 'an ornate decorated object', 'a complex machine with many parts'] },
  { id: 'branding', label: 'Branding & Logo', q: 'brand identity logo',
    labels: ['branding', 'brand identity', 'visual identity', 'identity design', 'corporate identity', 'rebrand', 'rebranding', 'brand refresh',
      'logo design', 'logotype', 'logomark', 'wordmark', 'lettermark', 'monogram logo', 'new logo', 'packaging design', 'brand guidelines'],
    vis: ['a logo design presented on a plain background', 'a brand identity system shown on business cards, stationery and signage',
      'a bold wordmark logotype', 'a packaging design with brand graphics and typography', 'a grid of logo marks and symbols',
      'a brand identity applied to posters, bags and mockups'],
    neg: ['a photo of a product with no graphics or text', 'an architectural photo of a building', 'a fine art painting', 'a furniture photo in a room'] },
].map((a) => ({ ...a, syn: a.labels }));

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
  { id: 'branding', label: 'Branding & Identity' },
];
