import type { Card, Rank, Suit } from './types';

export const RANKS: Rank[] = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
export const SUITS: Suit[] = ['♠','♣','♦','♥'];

export function rankValue(rank: Rank): number {
  switch (rank) {
    case 'A': return 1;
    case 'J': return 11;
    case 'Q': return 12;
    case 'K': return 13;
    default: return parseInt(rank, 10);
  }
}

export function isAttack(suit: Suit) { return suit === '♠' || suit === '♣'; }
export function isCounter(suit: Suit) { return suit === '♦'; }
export function isHeal(suit: Suit) { return suit === '♥'; }

export function cardToString(c: Card | null | undefined): string {
  if (!c) return '—';
  return `${c.rank}${c.suit}`;
}

function xmur3(str: string) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function() {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

function mulberry32(a: number) {
  return function() {
    let t = (a += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(arr: T[], seed: string): T[] {
  const out = arr.slice();
  const seedNum = xmur3(seed)();
  const rnd = mulberry32(seedNum);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function makeDeck(seed: string): Card[] {
  const raw: Card[] = [];
  let id = 0;
  for (const s of SUITS) {
    for (const r of RANKS) {
      raw.push({ id: `${id++}`, suit: s, rank: r });
    }
  }
  return seededShuffle(raw, seed);
}

export function drawCards(deck: Card[], startIndex: number, count: number): { cards: Card[]; nextIndex: number } {
  const end = Math.min(startIndex + count, deck.length);
  return { cards: deck.slice(startIndex, end), nextIndex: end };
}

export function clampHp(n: number): number { return Math.max(0, Math.min(25, n)); }

