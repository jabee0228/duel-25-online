import './styles.css';
import { makeDeck, cardToString } from './utils';
import { dealInitial, resolveRound } from './game';
import { createSupabase, joinRoom, RoomConnection } from './realtime';
import type { AppState, Card, PresenceMeta, Seat } from './types';

// ---------- Utilities ----------
const $ = (sel: string, root: Document | HTMLElement = document) => root.querySelector(sel) as HTMLElement | null;
const $$ = (sel: string, root: Document | HTMLElement = document) => Array.from(root.querySelectorAll(sel)) as HTMLElement[];
const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));
const rid = () => (crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)).replace(/-/g, '').slice(0, 8);
const REVEAL_DELAY_MS = 1800; // 延長翻牌顯示時間
const RESULT_DURATION_MS = 2600; // 結果 Overlay 顯示時間
const HP_TRANSITION_MS = 450; // HP 進度條 CSS 過渡時間緩衝

function waitForHpAnimationEnd(): Promise<void> {
  return new Promise((resolve) => {
    const bars = [document.getElementById('hpBarA'), document.getElementById('hpBarB')].filter(Boolean) as HTMLElement[];
    let pending = 0;
    const cleanups: Array<() => void> = [];

    const startListen = (bar: HTMLElement) => {
      const cs = getComputedStyle(bar);
      const dur = parseFloat(cs.transitionDuration) || 0;
      // 若無過渡，略過
      if (dur <= 0) return;
      pending++;
      const onEnd = (e: TransitionEvent) => {
        if (e.propertyName === 'width') {
          bar.removeEventListener('transitionend', onEnd as any);
          pending--;
          if (pending === 0) {
            cleanups.forEach((fn) => fn());
            resolve();
          }
        }
      };
      const cleanup = () => bar.removeEventListener('transitionend', onEnd as any);
      cleanups.push(cleanup);
      bar.addEventListener('transitionend', onEnd as any);
    };

    bars.forEach(startListen);

    // 如果沒有任何待等待的動畫，fallback 以避免永遠不 resolve
    if (pending === 0) {
      window.setTimeout(resolve, HP_TRANSITION_MS);
    } else {
      // 也設置一個最長等待上限，避免某些瀏覽器漏觸發 event
      window.setTimeout(() => {
        if (pending > 0) {
          cleanups.forEach((fn) => fn());
          resolve();
        }
      }, Math.max(HP_TRANSITION_MS, 500));
    }
  });
}

// ---------- State ----------
const state: AppState = {
  shared: {
    roomId: null,
    seat: null,
    me: null,
    opponent: null,
    connected: false,
    channelReady: false,
    seed: null,
    drawIndex: 0,
    round: 1,
  },
  local: {
    deck: [],
    a: { hp: 25, hand: [], selectedIndex: null, locked: false, lastPlayed: null },
    b: { hp: 25, hand: [], selectedIndex: null, locked: false, lastPlayed: null },
    reveal: { a: null, b: null },
    logs: [],
  }
};

let conn: RoomConnection | null = null;
let isHost = false; // true if seat A creator
let didInitBroadcast = false; // 避免重複廣播 init

// ---------- UI Boot ----------
const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="container">
    <div class="header">
      <div class="brand">
        <h1>Duel 25</h1>
        <span class="badge">Online</span>
      </div>
      <div class="controls">
        <input id="name" class="input" placeholder="你的名字" />
        <input id="roomIdInput" class="input" placeholder="房間 ID (8 碼)" />
        <button id="createBtn" class="btn primary">建立房間</button>
        <button id="joinBtn" class="btn">加入房間</button>
        <button id="copyBtn" class="btn ghost">複製房間連結</button>
      </div>
    </div>

    <div class="grid">
      <div class="panel">
        <div class="statusbar"><span id="connDot" class="dot"></span><span id="statusText">尚未連線</span></div>
        <div class="play-area">
          <div class="players">
            <div class="player" id="playerA">
              <h3>A 方 <span id="hpA">HP 25</span></h3>
              <div class="hpbar"><div id="hpBarA" class="hp" style="width:100%"></div></div>
            </div>
            <div class="player" id="playerB">
              <h3>B 方 <span id="hpB">HP 25</span></h3>
              <div class="hpbar"><div id="hpBarB" class="hp" style="width:100%"></div></div>
            </div>
          </div>

          <div class="board">
            <div class="slot" id="slotA">等待 A 出牌</div>
            <div class="slot" id="slotB">等待 B 出牌</div>
          </div>

          <div class="footer">
            <div class="small">房間：<span id="roomLabel">—</span> · 回合 <span id="round">1</span></div>
            <div class="small">提示：點擊你的手牌選擇，雙方都選好即自動結算</div>
          </div>

          <div>
            <h3 style="margin:8px 0 6px">你的手牌</h3>
            <div id="hand" class="cards"></div>
          </div>
        </div>
      </div>

      <div class="panel log">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong>戰鬥記錄</strong>
          <button id="restartBtn" class="btn">重新開始</button>
        </div>
        <ul id="logs"></ul>
      </div>
    </div>
  </div>
  <div id="resultOverlay" class="result-overlay">
    <div class="result-box">
      <div class="title" id="resultTitle"></div>
      <div class="sub" id="resultSub"></div>
    </div>
  </div>
`;

let resultTimer: number | null = null;
function showResultOverlay(title: string, sub: string = '') {
  const overlay = document.getElementById('resultOverlay')!;
  const t = document.getElementById('resultTitle')!;
  const s = document.getElementById('resultSub')!;
  t.textContent = title;
  s.textContent = sub;
  overlay.classList.add('show');
  if (resultTimer) window.clearTimeout(resultTimer);
  resultTimer = window.setTimeout(() => {
    overlay.classList.remove('show');
  }, RESULT_DURATION_MS);
}

// ---------- Renderers ----------
function renderConnection() {
  const dot = $('#connDot')!;
  const text = $('#statusText')!;
  dot.classList.toggle('ok', !!state.shared.connected);
  text.textContent = conn
    ? (state.shared.channelReady ? '已連線 · 等待對手加入' : '連線中…')
    : '尚未連線';
  if (state.shared.opponent) text.textContent = '已連線 · 對手：' + state.shared.opponent.name;
  $('#roomLabel')!.textContent = state.shared.roomId ?? '—';
}

function cardEl(c: Card, selected: boolean, disabled: boolean): HTMLElement {
  const el = document.createElement('div');
  const red = c.suit === '♥' || c.suit === '♦';
  el.className = `card ${red ? 'red' : 'black'}${selected ? ' selected' : ''}${disabled ? ' disabled' : ''}`;
  el.innerHTML = `<div class="rank">${c.rank}</div><div class="suit">${c.suit}</div>`;
  return el;
}

function cardBackEl(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card card-back';
  return el;
}

function renderHP() {
  const { a, b } = state.local;
  $('#hpA')!.textContent = `HP ${a.hp}`;
  $('#hpB')!.textContent = `HP ${b.hp}`;
  ($('#hpBarA') as HTMLElement).style.width = `${(a.hp/25)*100}%`;
  ($('#hpBarB') as HTMLElement).style.width = `${(b.hp/25)*100}%`;
}

function renderSlots() {
  const sA = $('#slotA')!;
  const sB = $('#slotB')!;
  const selA = state.local.a.selectedIndex;
  const selB = state.local.b.selectedIndex;
  const revealA = state.local.reveal.a;
  const revealB = state.local.reveal.b;

  // A slot
  sA.innerHTML = '';
  if (revealA) {
    sA.classList.add('revealed');
    const card = cardEl(revealA, false, true);
    card.classList.add('reveal-anim');
    sA.appendChild(card);
  } else {
    sA.classList.remove('revealed');
    if (selA != null) {
      sA.appendChild(cardBackEl());
    } else {
      sA.textContent = '等待 A 出牌';
    }
  }

  // B slot
  sB.innerHTML = '';
  if (revealB) {
    sB.classList.add('revealed');
    const card = cardEl(revealB, false, true);
    card.classList.add('reveal-anim');
    sB.appendChild(card);
  } else {
    sB.classList.remove('revealed');
    if (selB != null) {
      sB.appendChild(cardBackEl());
    } else {
      sB.textContent = '等待 B 出牌';
    }
  }
}

function renderHand() {
  const mine: Seat = state.shared.seat ?? 'A';
  const me = mine === 'A' ? state.local.a : state.local.b;
  const handWrap = $('#hand')!;
  handWrap.innerHTML = '';

  const hasSelected = me.selectedIndex !== null;

  me.hand.forEach((c, idx) => {
    const isSelected = me.selectedIndex === idx;
    // 如果已經選擇了其他牌，則當前未選中的牌顯示為禁用
    const disabled = me.locked || (hasSelected && !isSelected);
    const el = cardEl(c, isSelected, disabled);
    el.addEventListener('click', () => onSelectCard(idx));
    handWrap.appendChild(el);
  });
}

function renderLogs() {
  const ul = $('#logs')!;
  ul.innerHTML = '';
  for (let i = state.local.logs.length - 1; i >= 0; i--) {
    const li = document.createElement('li');
    li.textContent = state.local.logs[i];
    ul.appendChild(li);
  }
}

function renderAll() {
  renderConnection();
  renderHP();
  renderSlots();
  renderHand();
  renderLogs();
  $('#round')!.textContent = String(state.shared.round);
}

// ---------- Realtime Flow ----------
async function connect(roomId: string, name: string) {
  if (conn) await conn.disconnect();

  const me: PresenceMeta = { userId: rid(), name: name || '玩家' };
  const sb = createSupabase();
  conn = joinRoom(sb, roomId, me, {
    onSubscribed: () => {
      state.shared.channelReady = true;
      renderAll();
    },
    onPresenceSync: (list) => {
      state.shared.connected = true;
      state.shared.me = me;
      const opp = list.find((p: any) => p.userId !== me.userId) as PresenceMeta | undefined;
      state.shared.opponent = opp || null;
      // 對手剛加入時，若我是房主且還沒廣播過，就用目前 seed 廣播 init
      if (isHost && state.shared.opponent && !didInitBroadcast) {
        if (state.shared.seed) {
          // 用現有 seed 同步給對手
          send('init', { seed: state.shared.seed, hostId: conn!.self.userId, drawIndex: 10 });
          didInitBroadcast = true;
        } else {
          // 沒有 seed（例外狀況）則建立一個
          hostInitGame();
          didInitBroadcast = true;
        }
      }
      renderAll();
    },
    onBroadcast: (event, payload) => handleEvent(event, payload)
  });
  state.shared.roomId = roomId;
  renderAll();
}

function send(event: string, data: any) { conn?.send(event, data); }

function handleEvent(event: string, data: any) {
  switch (event) {
    case 'init': return onInit(data);
    case 'select': return onPeerSelect(data);
    case 'round_result': return onRoundResult(data);
    case 'restart': return onRestart(data);
  }
}

function onInit(data: { seed: string; hostId: string; drawIndex: number }) {
  if (!conn) return;
  const me = conn.self;
  isHost = me.userId === data.hostId || isHost;
  state.shared.seat = isHost ? 'A' : 'B';
  state.shared.seed = data.seed;
  state.shared.drawIndex = data.drawIndex;
  const deal = dealInitial(data.seed);
  state.local.deck = makeDeck(data.seed);
  state.local.a.hand = deal.aHand.slice();
  state.local.b.hand = deal.bHand.slice();
  state.local.a.hp = 25; state.local.b.hp = 25;
  state.local.a.selectedIndex = null; state.local.b.selectedIndex = null;
  state.local.a.locked = false; state.local.b.locked = false;
  state.local.reveal = { a: null, b: null };
  state.local.logs = [];
  state.shared.drawIndex = deal.drawIndex;
  state.shared.round = 1;
  renderAll();
}

function onPeerSelect(data: { seat: Seat; cardId: string }) {
  const { seat } = data;
  const target = seat === 'A' ? state.local.a : state.local.b;
  const idx = target.hand.findIndex(c => c.id === data.cardId);
  if (idx >= 0) target.selectedIndex = idx;
  renderSlots();
  tryResolveIfHost();
}

function tryResolveIfHost() {
  if (!isHost) return;
  const aIdx = state.local.a.selectedIndex;
  const bIdx = state.local.b.selectedIndex;
  if (aIdx == null || bIdx == null) return;

  const aCard = state.local.a.hand[aIdx];
  const bCard = state.local.b.hand[bIdx];

  const out = resolveRound({
    aHp: state.local.a.hp,
    bHp: state.local.b.hp,
    aCard, bCard,
    seed: state.shared.seed!,
    drawIndex: state.shared.drawIndex
  });

  const payload = {
    aHp: out.aHp,
    bHp: out.bHp,
    aPlayed: aCard,
    bPlayed: bCard,
    aDraw: out.aDraw ?? null,
    bDraw: out.bDraw ?? null,
    drawIndex: out.drawIndex,
    result: out.result as 'ongoing'|'a_win'|'b_win'|'draw',
    log: out.log,
    round: state.shared.round
  };

  // 對手透過 Realtime 接收結果
  send('round_result', payload);
  // 房主本地同步套用結果（因為 self:false 不回送給自己）
  onRoundResult(payload);
}

async function onRoundResult(data: { aHp: number; bHp: number; aPlayed: Card; bPlayed: Card; aDraw: Card | null; bDraw: Card | null; drawIndex: number; result: 'ongoing'|'a_win'|'b_win'|'draw'; log: string; round: number; }) {
  state.local.reveal = { a: data.aPlayed, b: data.bPlayed };
  state.local.a.lastPlayed = data.aPlayed;
  state.local.b.lastPlayed = data.bPlayed;
  state.local.a.hp = data.aHp;
  state.local.b.hp = data.bHp;
  // 翻牌期間鎖住雙方手牌，避免過早點擊
  state.local.a.locked = true;
  state.local.b.locked = true;
  renderAll();

  // 等待 HP 條動畫完成
  await waitForHpAnimationEnd();

  // 延長顯示時間讓玩家看清楚結果
  await sleep(REVEAL_DELAY_MS);

  if (data.result !== 'ongoing') {
    const endText = data.result === 'a_win' ? 'A 勝利' : data.result === 'b_win' ? 'B 勝利' : '平手';
    state.local.logs.push(`對戰結束：${endText}`);
    renderLogs();
    showResultOverlay(endText, '對戰結束');
    return;
  }

  // 遊戲尚未結束：移除已出牌，補抽，清理揭示/選擇，提升回合並解鎖
  const rm = (hand: Card[], id: string) => {
    const i = hand.findIndex(c => c.id === id);
    if (i >= 0) hand.splice(i, 1);
  };
  rm(state.local.a.hand, data.aPlayed.id);
  rm(state.local.b.hand, data.bPlayed.id);

  // 補牌：檢查是否已經包含該牌，避免重複補牌
  if (data.aDraw && !state.local.a.hand.find(c => c.id === data.aDraw!.id)) {
    state.local.a.hand.push(data.aDraw);
  }
  if (data.bDraw && !state.local.b.hand.find(c => c.id === data.bDraw!.id)) {
    state.local.b.hand.push(data.bDraw);
  }
  state.shared.drawIndex = data.drawIndex;

  state.local.a.selectedIndex = null;
  state.local.b.selectedIndex = null;
  state.local.reveal = { a: null, b: null };

  state.local.logs.push(`回合 ${data.round}: ${data.log}`);
  state.shared.round = state.shared.round + 1;

  // 解鎖手牌，允許下一回合操作
  state.local.a.locked = false;
  state.local.b.locked = false;

  renderAll();
}

function onRestart(_: any) {
  if (isHost) hostInitGame();
}

function hostInitGame() {
  if (!conn) return;
  const seed = rid();
  send('init', { seed, hostId: conn.self.userId, drawIndex: 10 });
  onInit({ seed, hostId: conn.self.userId, drawIndex: 10 });
}

// ---------- Interactions ----------
async function onSelectCard(idx: number) {
  if (!state.shared.seat) return;
  const mine = state.shared.seat;
  const me = mine === 'A' ? state.local.a : state.local.b;
  if (me.locked) return;

  // 如果已經選擇過牌，不允許更換
  if (me.selectedIndex !== null) return;

  me.selectedIndex = idx;
  renderSlots();
  renderHand(); // 重新渲染手牌以顯示選中狀態
  const card = me.hand[idx];
  send('select', { seat: mine, cardId: card.id });
  tryResolveIfHost();
}

function applyUrlRoom(roomId: string) {
  const url = new URL(location.href);
  url.searchParams.set('room', roomId);
  history.replaceState({}, '', url);
}

function currentName(): string {
  const input = $('#name') as HTMLInputElement;
  return (input?.value || '玩家').trim().slice(0, 16);
}

($('#createBtn') as HTMLButtonElement).addEventListener('click', async () => {
  const roomId = rid();
  // 先顯示房間 ID，避免連線延遲時 UI 不更新
  state.shared.roomId = roomId;
  // 鎖定房號輸入框並顯示正確房號
  const roomInput = document.getElementById('roomIdInput') as HTMLInputElement;
  if (roomInput) { roomInput.value = roomId; roomInput.disabled = true; }
  renderAll();

  await connect(roomId, currentName());
  isHost = true;
  state.shared.seat = 'A';
  applyUrlRoom(roomId);
  // 不立即初始化手牌；等待對手加入時再由 presence sync 觸發 hostInitGame()
  didInitBroadcast = false;
  renderAll();
});

($('#joinBtn') as HTMLButtonElement).addEventListener('click', async () => {
  const input = $('#roomIdInput') as HTMLInputElement;
  const roomId = (input.value || '').trim();
  if (!roomId) { alert('請輸入房間 ID'); return; }
  // 先顯示房間 ID，避免連線延遲時 UI 不更新
  state.shared.roomId = roomId;
  // 鎖定房號輸入框，避免連線後被修改
  if (input) { input.value = roomId; input.disabled = true; }
  renderAll();

  await connect(roomId, currentName());
  state.shared.seat = 'B';
  applyUrlRoom(roomId);
  renderAll();
});

($('#copyBtn') as HTMLButtonElement).addEventListener('click', async () => {
  if (!state.shared.roomId) { alert('尚未建立或加入房間'); return; }
  const url = new URL(location.href);
  url.searchParams.set('room', state.shared.roomId);
  await navigator.clipboard.writeText(url.toString());
  ($('#statusText') as HTMLElement).textContent = '已複製連結，邀請朋友加入！';
});

($('#restartBtn') as HTMLButtonElement).addEventListener('click', () => {
  send('restart', {});
  onRestart({});
});

(function bootFromUrl() {
  const url = new URL(location.href);
  const ridParam = url.searchParams.get('room');
  if (ridParam) {
    ($('#roomIdInput') as HTMLInputElement).value = ridParam;
  }
})();

renderAll();
