export type Suit = '♠' | '♣' | '♦' | '♥';
export type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';

export interface Card {
  id: string; // unique per deck ordering
  suit: Suit;
  rank: Rank;
}

export type Seat = 'A' | 'B';

export interface PlayerPublic {
  id: string;
  name: string;
  hp: number;
  handCount: number;
  selectedCardId?: string | null;
  lastPlayed?: Card | null;
}

export interface PlayerLocal {
  hp: number;
  hand: Card[];
  selectedIndex: number | null;
  locked: boolean;
  lastPlayed?: Card | null;
}

export interface RevealPair {
  a?: Card | null;
  b?: Card | null;
}

export interface RoundResolution {
  round: number;
  aHp: number;
  bHp: number;
  aPlayed: Card | null;
  bPlayed: Card | null;
  drawIndex: number;
  result: 'ongoing' | 'a_win' | 'b_win' | 'draw';
  log: string;
}

export interface SharedRoomInitPayload {
  version: 1;
  roomId: string;
  hostId: string;
  seed: string;
  drawIndex: number;
}

export interface BroadcastEvent<T = any> {
  type: 'broadcast';
  event: string;
  payload: T;
}

export interface PresenceMeta {
  userId: string;
  name: string;
}

export interface GameSharedState {
  roomId: string | null;
  seat: Seat | null;
  me: PresenceMeta | null;
  opponent: PresenceMeta | null;
  connected: boolean;
  channelReady: boolean;
  seed: string | null;
  drawIndex: number;
  round: number;
}

export interface GameLocalState {
  deck: Card[];
  a: PlayerLocal;
  b: PlayerLocal;
  reveal: RevealPair;
  logs: string[];
}

export interface AppState {
  shared: GameSharedState;
  local: GameLocalState;
}

