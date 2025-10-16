# Duel 25 Online

Vite + TypeScript 前端、Supabase Realtime 同步、部署到 Netlify 的雙人撲克牌對戰（生命上限 25）。

規則摘要：
- 黑色 ♠/♣：攻擊，傷害=牌面（A=1, J=11, Q=12, K=13）
- 方塊 ♦：反擊，只在對手出攻擊時生效，完全閃避並反傷=牌面
- 紅心 ♥：回血=牌面，生命上限 25
- 同回合攻擊 vs 回血：攻擊先結算；若致死則直接結束不再回
- 回合結束且雙方存活：各抽 1 張，維持 5 張手牌
- 勝利：對手 HP<=0；同回合雙亡或抽牌堆用盡為平手

## 本機開發
```bash
npm i
cp .env.example .env.local
# 編輯 .env.local，填入 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
npm run dev
```
建置與預覽：
```bash
npm run build
npm run preview
```

## Supabase 設定
1. 於 https://supabase.com 建立專案
2. Project Settings → API：
   - Project URL → VITE_SUPABASE_URL
   - anon public key → VITE_SUPABASE_ANON_KEY
3. 本專案只用 Realtime（Presence + Broadcast），無需資料表

## Netlify 部署
- Build command: `npm run build`
- Publish directory: `dist`
- 設定環境變數：VITE_SUPABASE_URL、VITE_SUPABASE_ANON_KEY
- 已附上 `netlify.toml`，支援 SPA 刷新

## 使用方式
- 玩家 A 按「建立房間」產生 ID，點「複製房間連結」給玩家 B
- 玩家 B 輸入房間 ID 或用連結「加入房間」
- 兩邊各自從手牌點擊要出的牌；雙方都選定後自動翻牌、結算與抽牌
- 右側「戰鬥記錄」顯示每回合詳細結算
- 「重新開始」會由房主重新初始化新局（沿用同房間）

## 技術重點
- Supabase Realtime Channel：Presence 同步人員、Broadcast 傳遞事件（init/select/round_result/restart）
- 以相同 seed 產生同一副洗牌後的牌組，確保雙端一致
- UI：深色玻璃擬物風格、卡片 hover 動效、響應式

## 疑難排解
- 連不到對手：確認雙方 roomId 一致、Supabase Key 正確、網路允許 wss
- 無法開始：需等對手加入後由房主廣播 init；或點「重新開始」
- 部署後空白：檢查 Netlify 環境變數；重新部署；看 Deploy Logs

