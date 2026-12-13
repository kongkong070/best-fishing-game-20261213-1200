// Lantern Pier — the pier's fish, baits and tackle. Every name, colour and
// price here is invented for this game; the bay keeps its own ledger.

export const SURFACE_Y = 252;      // where sky meets water on the canvas
export const FLOOR_Y = 688;        // sandy bottom
export const PIER_X = 238;         // end of the pier the angler stands on
export const ROD_TIP = { x: 318, y: 128 };

// depth: 0 = just under the surface, 1 = hugging the sand.
// rarity: 0 common … 3 legendary. weight in kg, value in coins per kg.
export const SPECIES = [
  { id: 'guppy',    name: 'Ember Guppy',    rarity: 0, depth: 0.12, size: 26, kg: [0.05, 0.3],  coins: 14,  body: '#ff9a5c', belly: '#ffd9a8', fin: '#ff6b4a', pattern: 'spots',  fight: 0.25, blurb: 'Warm as a coal, quick as gossip.' },
  { id: 'minnow',   name: 'Moon Minnow',    rarity: 0, depth: 0.2,  size: 30, kg: [0.08, 0.45], coins: 16,  body: '#cfd8ef', belly: '#ffffff', fin: '#8fa3cc', pattern: 'stripe', fight: 0.3,  blurb: 'It carries a little borrowed moonlight.' },
  { id: 'perch',    name: 'Coral Perch',    rarity: 0, depth: 0.35, size: 44, kg: [0.3, 1.4],   coins: 22,  body: '#ff7d9c', belly: '#ffe3ec', fin: '#e34d78', pattern: 'bands',  fight: 0.45, blurb: 'Striped like the awning at the market.' },
  { id: 'darter',   name: 'Glass Darter',   rarity: 1, depth: 0.28, size: 40, kg: [0.2, 0.9],   coins: 38,  body: '#9fe8e2', belly: '#eafffb', fin: '#37b8ad', pattern: 'stripe', fight: 0.6,  blurb: 'Half fish, half windowpane.' },
  { id: 'mullet',   name: 'Harbour Mullet', rarity: 0, depth: 0.45, size: 56, kg: [0.6, 2.6],   coins: 20,  body: '#7d9bb3', belly: '#e8f1f7', fin: '#4d6f88', pattern: 'scales', fight: 0.55, blurb: 'Knows every boat by its shadow.' },
  { id: 'bream',    name: 'Honey Bream',    rarity: 1, depth: 0.55, size: 58, kg: [0.8, 3.4],   coins: 34,  body: '#f2c14e', belly: '#fff0c4', fin: '#d98a1f', pattern: 'scales', fight: 0.65, blurb: 'Golden, round, and quietly proud.' },
  { id: 'pikelet',  name: 'Reed Pikelet',   rarity: 1, depth: 0.4,  size: 72, kg: [0.9, 4.2],   coins: 44,  body: '#5da85f', belly: '#e4f3d8', fin: '#2f7a3d', pattern: 'spots',  fight: 0.85, blurb: 'A green arrow hiding in the reeds.' },
  { id: 'catfish',  name: 'Lantern Catfish',rarity: 2, depth: 0.82, size: 84, kg: [2.0, 9.0],   coins: 58,  body: '#5b5f97', belly: '#c9cbe8', fin: '#34376b', pattern: 'plain',  fight: 1.05, blurb: 'Its whiskers glow when the pier lamps do.' },
  { id: 'eel',      name: 'Velvet Eel',     rarity: 2, depth: 0.7,  size: 96, kg: [1.2, 5.5],   coins: 66,  body: '#7a4a8c', belly: '#d9bfe8', fin: '#4c2a5e', pattern: 'stripe', fight: 1.1,  blurb: 'A ribbon that decided to be a fish.' },
  { id: 'koi',      name: 'Paper Koi',      rarity: 2, depth: 0.3,  size: 66, kg: [1.0, 4.8],   coins: 92,  body: '#fff4e0', belly: '#ffffff', fin: '#ff8a5c', pattern: 'koi',    fight: 0.8,  blurb: 'Folded by somebody patient, long ago.' },
  { id: 'sturgeon', name: 'Old Bell Sturgeon', rarity: 3, depth: 0.9, size: 118, kg: [6.0, 22.0], coins: 120, body: '#4a5d68', belly: '#d7e2e8', fin: '#2c3a42', pattern: 'scales', fight: 1.5,  blurb: 'Older than the pier. It rings faintly.' },
  { id: 'aurora',   name: 'Aurora Trout',   rarity: 3, depth: 0.5,  size: 78, kg: [1.6, 7.0],   coins: 160, body: '#54d8b0', belly: '#eafff5', fin: '#7a5cff', pattern: 'aurora', fight: 1.35, blurb: 'It only bites when the sky is showing off.' },
];

export const RARITY_NAMES = ['Common', 'Uncommon', 'Rare', 'Legendary'];
export const RARITY_COLOURS = ['#b8c4d8', '#7fe0a8', '#6fc3ff', '#ffd166'];

export const BAITS = [
  { id: 'crumb',  name: 'Bread Crumb',  price: 0,  depthBias: 0.15, rareBoost: 0,    note: 'Free. The guppies approve.' },
  { id: 'worm',   name: 'Garden Worm',  price: 6,  depthBias: 0.45, rareBoost: 0.06, note: 'Honest bait for honest fish.' },
  { id: 'shrimp', name: 'Pink Shrimp',  price: 16, depthBias: 0.65, rareBoost: 0.14, note: 'Smells like a harbour festival.' },
  { id: 'glow',   name: 'Glow Moth',    price: 34, depthBias: 0.85, rareBoost: 0.26, note: 'For the deep and the curious.' },
];

export const RODS = [
  { id: 'twig',  name: 'Willow Twig',   price: 0,   power: 1.0,  line: 100, note: 'Bends like it means it.' },
  { id: 'bamboo',name: 'Bamboo Rod',    price: 120, power: 1.35, line: 130, note: 'Reels faster, forgives more.' },
  { id: 'lantern',name: 'Lantern Rod',  price: 340, power: 1.8,  line: 170, note: 'The tip glows. Fish notice.' },
];

export const QUESTS = [
  { id: 'first',  text: 'Land your first fish',        goal: 1,  kind: 'catches', reward: 15 },
  { id: 'five',   text: 'Catch 5 fish today',          goal: 5,  kind: 'catches', reward: 40 },
  { id: 'heavy',  text: 'Catch a fish over 3 kg',      goal: 3,  kind: 'heaviest', reward: 60 },
  { id: 'rare',   text: 'Catch a Rare or better',      goal: 2,  kind: 'rarity',  reward: 90 },
  { id: 'rich',   text: 'Earn 250 coins from fish',    goal: 250, kind: 'earned', reward: 80 },
  { id: 'twelve', text: 'Catch 12 fish today',         goal: 12, kind: 'catches', reward: 150 },
];

// A tiny deterministic RNG so screenshot staging (and replays) are stable.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
