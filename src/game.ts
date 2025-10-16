import { cardToString, clampHp, drawCards, isAttack, isCounter, isHeal, makeDeck, rankValue } from './utils';
import type { Card, RoundResolution, Seat } from './types';

export interface DealResult {
  aHand: Card[];
  bHand: Card[];
  drawIndex: number;
}

export function dealInitial(seed: string): DealResult {
  const deck = makeDeck(seed);
  const a = deck.slice(0, 5);
  const b = deck.slice(5, 10);
  return { aHand: a, bHand: b, drawIndex: 10 };
}

export interface RoundInput {
  aHp: number;
  bHp: number;
  aCard: Card | null;
  bCard: Card | null;
  seed: string;
  drawIndex: number;
}

export interface RoundOutcome extends RoundResolution {
  aDraw?: Card | null;
  bDraw?: Card | null;
}

export function resolveRound(inp: RoundInput): RoundOutcome {
  let aHp = inp.aHp;
  let bHp = inp.bHp;
  const a = inp.aCard;
  const b = inp.bCard;
  const deck = makeDeck(inp.seed);

  let log: string[] = [];

  if (!a || !b) {
    return {
      round: 0,
      aHp, bHp, aPlayed: a ?? null, bPlayed: b ?? null,
      drawIndex: inp.drawIndex,
      result: 'ongoing',
      log: '等待雙方出牌…'
    };
  }

  // 攻擊與反擊
  if (isAttack(a.suit)) {
    if (isCounter(b.suit)) {
      const dmg = rankValue(b.rank);
      aHp = aHp - dmg;
      log.push(`A 受到 ${dmg} 點反擊傷害（B 出 ${cardToString(b)}）`);
    } else {
      const dmg = rankValue(a.rank);
      bHp = bHp - dmg;
      log.push(`B 受到 ${dmg} 點攻擊傷害（A 出 ${cardToString(a)}）`);
    }
  }
  if (isAttack(b.suit)) {
    if (isCounter(a.suit)) {
      const dmg = rankValue(a.rank);
      bHp = bHp - dmg;
      log.push(`B 受到 ${dmg} 點反擊傷害（A 出 ${cardToString(a)}）`);
    } else {
      const dmg = rankValue(b.rank);
      aHp = aHp - dmg;
      log.push(`A 受到 ${dmg} 點攻擊傷害（B 出 ${cardToString(b)}）`);
    }
  }

  // 先檢查致死，再處理回血
  if (aHp <= 0 && bHp <= 0) {
    return endRound('draw', aHp, bHp, a, b, inp.drawIndex, log);
  }
  if (aHp <= 0) {
    return endRound('b_win', aHp, bHp, a, b, inp.drawIndex, log);
  }
  if (bHp <= 0) {
    return endRound('a_win', aHp, bHp, a, b, inp.drawIndex, log);
  }

  // 回血（僅存活時）
  if (isHeal(a.suit)) {
    const heal = rankValue(a.rank);
    const old = aHp;
    aHp = clampHp(aHp + heal);
    log.push(`A 回復 ${aHp - old} 點生命（A 出 ${cardToString(a)}）`);
  }
  if (isHeal(b.suit)) {
    const heal = rankValue(b.rank);
    const old = bHp;
    bHp = clampHp(bHp + heal);
    log.push(`B 回復 ${bHp - old} 點生命（B 出 ${cardToString(b)}）`);
  }

  // 抽牌：雙方各 1 張；若不足則平手
  const need = 2;
  if (inp.drawIndex + need > deck.length) {
    log.push('抽牌堆用盡，平手');
    return endRound('draw', aHp, bHp, a, b, inp.drawIndex, log);
  }

  const { cards: aDrawArr, nextIndex: ni1 } = drawCards(deck, inp.drawIndex, 1);
  const { cards: bDrawArr, nextIndex: ni2 } = drawCards(deck, ni1, 1);

  return {
    round: 0,
    aHp, bHp,
    aPlayed: a, bPlayed: b,
    drawIndex: ni2,
    aDraw: aDrawArr[0],
    bDraw: bDrawArr[0],
    result: 'ongoing',
    log: log.join(' \n ')
  };
}

function endRound(result: RoundOutcome['result'], aHp: number, bHp: number, a: Card | null, b: Card | null, drawIndex: number, logArr: string[]): RoundOutcome {
  return {
    round: 0,
    aHp, bHp, aPlayed: a, bPlayed: b, drawIndex,
    result,
    log: logArr.join(' \n ')
  };
}

export function nextSeat(seat: Seat): Seat { return seat === 'A' ? 'B' : 'A'; }

