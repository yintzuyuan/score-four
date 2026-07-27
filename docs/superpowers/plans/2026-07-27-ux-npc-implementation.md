# UX 深化 + NPC 對戰模式 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 兩步驟落子 + 桿位可視化 + 防誤觸/回合指示/觸控 RWD(P5),以及三級難度 NPC 對戰模式(P6),對應 spec `docs/superpowers/specs/2026-07-27-ux-npc-design.md`。

**Architecture:** 選擇邏輯抽成 pure reducer(`src/game/selection.js`),鍵盤/滑鼠/觸控共用;AI 為 `src/game/ai/` 三個純函式模組(evaluate 共用、minimax 只給困難級);模式狀態走 `src/game/session.js` 輕量 store(驗證→localStorage→observer 通知),main.js 只做黏合。

**Tech Stack:** Three.js 0.160、Vite 5、vanilla JS + JSDoc、Vitest、Playwright。

## Global Constraints

- 繁體中文(台灣)註解與 UI 文案;預設零註解,只在 WHY 非顯而易見時寫
- `src/game/` 純函式一律先寫失敗測試(TDD 紅綠重構)
- Conventional Commits;每條 PR 走 `feature/<issue#>-<desc>` 分支 + `closes #N`
- 禁止硬編碼路徑;機密不入 commit
- 每條 PR merge 前:`npm run lint && npm run test:unit && npm run test:e2e` 全綠,視覺 baseline 更新需人工確認
- 落子入口唯一:`tryDrop` 只能由 selection reducer 的 `drop` effect 與 NPC 排程觸發

## PR 依賴

P5a → P5b;P6a 獨立;P6b 依賴 P5a + P6a。執行順序:P5a → P5b → P6a → P6b。

---

## PR 1(P5a):選擇狀態機 + 兩步驟落子 + 桿位可視化

**前置**:`gh issue create` 建 issue(標題「P5a: 選擇狀態機 + 兩步驟落子 + 桿位可視化」),開分支 `feature/<N>-selection-two-step`。

### Task 1.1: `src/game/selection.js` pure reducer(TDD)

**Files:**
- Create: `src/game/selection.js`
- Test: `tests/unit/selection.test.js`

**Interfaces (Produces):**
```js
reduceSelection(selected, event, ctx) → { selected: {x,z}|null, effect: string }
// event: {type:'point',x,z} | {type:'move',dx,dz} | {type:'confirm'} | {type:'cancel'} | {type:'turnEnd'}
// ctx:   { board, locked }   // locked = gameOver || NPC 回合
// effect: 'select' | 'drop' | 'reject-full' | 'clear' | 'none'
export const CENTER = { x: 1, z: 1 };
```

**行為規格(每條都是一個測試案例):**
1. `point` 未選中且柱未滿 → 選中該桿,effect `select`
2. `point` 同一桿(已選中)→ effect `drop`,selected 不變
3. `point` 已滿柱 → effect `reject-full`,selected 不變
4. `point` 已選 A 再點 B → 改選 B,effect `select`(不落子)
5. `move` 無選擇 → 初始化 `CENTER`,effect `select`(方向值忽略)
6. `move` 有選擇 → 位移並 clamp 在 [0, SIZE-1],effect `select`
7. `confirm` 無選擇 → 初始化 `CENTER`,effect `select`(不落子)
8. `confirm` 有選擇且柱未滿 → effect `drop`
9. `confirm` 已滿柱 → effect `reject-full`
10. `cancel` → selected null,effect `clear`
11. `turnEnd` → selected null,effect `clear`(**locked 時也要清**——勝負落子後 gameOver 已為 true)
12. locked 時 `point`/`move`/`confirm` → selected 不變,effect `none`
13. `cancel` 在無選擇時 → selected null,effect `none`(冪等)

- [ ] **Step 1**: 寫 `tests/unit/selection.test.js` 覆蓋上述 13 條(用 `newBoard()` 造 board;滿柱案例先手動填滿一柱)
- [ ] **Step 2**: `npx vitest run tests/unit/selection.test.js` → 全 FAIL(模組不存在)
- [ ] **Step 3**: 實作 `src/game/selection.js`:

```js
import { SIZE, columnHeight } from './board.js';

export const CENTER = { x: 1, z: 1 };

export function reduceSelection(selected, event, ctx) {
  if (event.type === 'turnEnd') return { selected: null, effect: 'clear' };
  if (ctx.locked) return { selected, effect: 'none' };
  switch (event.type) {
    case 'point': {
      if (columnHeight(ctx.board, event.x, event.z) >= SIZE)
        return { selected, effect: 'reject-full' };
      if (selected && selected.x === event.x && selected.z === event.z)
        return { selected, effect: 'drop' };
      return { selected: { x: event.x, z: event.z }, effect: 'select' };
    }
    case 'move': {
      if (!selected) return { selected: { ...CENTER }, effect: 'select' };
      const x = Math.max(0, Math.min(SIZE - 1, selected.x + event.dx));
      const z = Math.max(0, Math.min(SIZE - 1, selected.z + event.dz));
      return { selected: { x, z }, effect: 'select' };
    }
    case 'confirm': {
      if (!selected) return { selected: { ...CENTER }, effect: 'select' };
      if (columnHeight(ctx.board, selected.x, selected.z) >= SIZE)
        return { selected, effect: 'reject-full' };
      return { selected, effect: 'drop' };
    }
    case 'cancel':
      return { selected: null, effect: selected ? 'clear' : 'none' };
    default:
      return { selected, effect: 'none' };
  }
}
```

- [ ] **Step 4**: 跑測試 → 全 PASS
- [ ] **Step 5**: `git commit -m "feat: selection reducer 兩步驟落子狀態機 (TDD)"`

### Task 1.2: main.js 輸入層重接 — 事件全走 reducer

**Files:**
- Modify: `src/main.js:26`(selected 宣告處)、`:358-414`(pointer 事件)、`:758-838`(鍵盤)、`:419-470`(tryDrop)、`:637-658`(newGame)

**Interfaces (Consumes):** Task 1.1 的 `reduceSelection` / `CENTER`。
**Interfaces (Produces):** `dispatchSelection(event)` — 之後 P6b 的輸入鎖定也走它;`inputLocked()` 佔位函式(P5a 回傳 `false`,P6b 改讀 session)。

- [ ] **Step 1**: main.js 加入 dispatcher(取代散落的 `selected = ...` 寫入):

```js
import { reduceSelection } from './game/selection.js';

function inputLocked() {
  return false; // P6b: NPC 思考中 → true
}

function dispatchSelection(event) {
  const r = reduceSelection(selected, event, { board, locked: gameOver || inputLocked() });
  selected = r.selected;
  switch (r.effect) {
    case 'select':
    case 'clear':
      updateSelectionVisuals();
      break;
    case 'drop':
      tryDrop(selected.x, selected.z);
      break;
    case 'reject-full':
      flashInvalid(event.x ?? selected?.x, event.z ?? selected?.z);
      break;
  }
}
```

- [ ] **Step 2**: 改寫事件處理:
  - `onPointerMove`:移除 `selected` 寫入(`:380-383` 刪除),改呼叫 `setHoverTile(pole)`(Task 1.3);cursor 樣式邏輯保留
  - `onClick`:命中桿 → `dispatchSelection({ type: 'point', x: pole.x, z: pole.z })`;未命中 → `dispatchSelection({ type: 'cancel' })`
  - `onPointerLeave`:額外呼叫 `setHoverTile(null)`
  - 鍵盤 Arrow*:`const { dx, dz } = screenDirToBoardDir(camera, sdx, sdz); dispatchSelection({ type: 'move', dx, dz })`——注意首按初始化在 reducer 內,不再由 `moveSelection` 處理
  - Enter/Space → `dispatchSelection({ type: 'confirm' })`;Escape(無 overlay 時)→ `dispatchSelection({ type: 'cancel' })`
  - 刪除 `moveSelection` / `confirmSelection` 函式(邏輯已入 reducer)
- [ ] **Step 3**: `tryDrop` 尾端三個分支(勝/和/換手)之後統一 `dispatchSelection({ type: 'turnEnd' })`;`newGame` 內 `selected = null; updateCursor()` 改為 `dispatchSelection({ type: 'turnEnd' })`
- [ ] **Step 4**: `index.html:53` 提示文字改「拖拽旋轉視角 · 點一下選柱、再點一下落子 · 方向鍵 + Enter」;footer hint 同步(`<kbd>Enter</kbd> 落子` 前加「點兩下落子 ·」語意)
- [ ] **Step 5**: `npm run dev` 手動驗證:點一下出現預覽、再點落子、點別桿改選、Esc 取消、鍵盤流程不變
- [ ] **Step 6**: commit `feat: 滑鼠/觸控併入選擇狀態機,兩步驟落子`

### Task 1.3: 桿位可視化 — 地磚 + 常駐格線 + 光柱 + 放大命中

**Files:**
- Modify: `src/main.js:194-204`(hitbox)、`:206-249` 附近(游標區塊後)、`:727-756`(updateCursor → updateSelectionVisuals)、`animate()`(flash 衰減)

- [ ] **Step 1**: hitbox 半徑 `BEAD_R * 0.95` → `SPACING * 0.49`(整格柱狀範圍可點,相鄰不重疊)
- [ ] **Step 2**: 建立地磚、格線、光柱(游標區塊後):

```js
const TILE_SIZE = SPACING * 0.94;
const tiles = [];
const tileGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
for (let x = 0; x < SIZE; x++) {
  for (let z = 0; z < SIZE; z++) {
    const tile = new THREE.Mesh(
      tileGeo,
      new THREE.MeshBasicMaterial({
        color: 0xc84238,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    tile.rotation.x = -Math.PI / 2;
    tile.position.set((x - (SIZE - 1) / 2) * SPACING, 0.015, (z - (SIZE - 1) / 2) * SPACING);
    boardGroup.add(tile);
    tiles.push({ mesh: tile, x, z, flashStart: 0 });
  }
}

// 常駐格線:把 16 格可點範圍畫在底座頂面(手機可視化的「治本」)
const cellGridPts = [];
const half = (SIZE / 2) * SPACING;
for (let i = 0; i <= SIZE; i++) {
  const v = -half + i * SPACING;
  cellGridPts.push(-half, 0, v, half, 0, v, v, 0, -half, v, 0, half);
}
const cellGridGeo = new THREE.BufferGeometry();
cellGridGeo.setAttribute('position', new THREE.Float32BufferAttribute(cellGridPts, 3));
const cellGrid = new THREE.LineSegments(
  cellGridGeo,
  new THREE.LineBasicMaterial({ color: 0x5a4632, transparent: true, opacity: 0.3 })
);
cellGrid.position.y = 0.012;
boardGroup.add(cellGrid);

const lightColumn = new THREE.Mesh(
  new THREE.CylinderGeometry(BEAD_R * 1.15, BEAD_R * 1.15, POLE_H, 24, 1, true),
  new THREE.MeshBasicMaterial({
    color: 0xc84238,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
);
lightColumn.position.y = POLE_H / 2;
boardGroup.add(lightColumn);
```

- [ ] **Step 3**: `updateCursor` 更名 `updateSelectionVisuals` 並擴充:選中時該格 tile 亮(玩家色 opacity 0.28)+ lightColumn 移到選中桿(玩家色 opacity 0.1);未選中時兩者 opacity 0。hover:`setHoverTile(pole)` 對未選中格給 opacity 0.1(中性色 `0x8a7c6a`),離開歸零
- [ ] **Step 4**: `flashInvalid(x, z)`:對應 tile 設 `flashStart = performance.now()`,`animate()` 內 300ms 線性衰減 `opacity = 0.5 * (1 - t)`(色 `0xb05548`),結束回 idle 狀態
- [ ] **Step 5**: `npm run dev` 手動驗證(桌面 + DevTools 手機模擬):格線常駐、hover 淡亮、選中亮 + 光柱、滿柱紅閃、放大命中範圍在低視角可點
- [ ] **Step 6**: commit `feat: 桿位範圍可視化(地磚+格線+光柱)與放大命中幾何`

### Task 1.4: E2E 改寫(舊契約 → 兩步驟契約)+ 視覺 baseline

**Files:**
- Modify: `tests/e2e/play.spec.js:75-124`(三條舊契約測試)
- Modify: `tests/e2e/visual.spec.js-snapshots/`(baseline 更新)

- [ ] **Step 1**: 改寫/新增 E2E:
  - 「滑鼠點擊柱子:直接落子」→「滑鼠點擊:第一下選取不落子、第二下落子」:click 中央一次 → `#turn-num` 仍「第 1 手」;同位置再 click → 「第 2 手」
  - 刪除「hover 後按 Enter 直接落子」與「pointerleave sticky selected」(hover 不再寫入 selected)
  - 新增「點 A 再點 B:改選不落子」:click 中央 → click 偏移位置(`box.width*0.35, box.height*0.5`)→ 仍「第 1 手」→ 同 B 位置再 click → 「第 2 手」
  - 新增「點擊選取後 Enter 落子」:click 一次 → `Enter` → 「第 2 手」(選取來源混用鍵盤確認)
  - 既有鍵盤測試(ArrowUp→Enter 等)**不需改**——reducer 保留了首按初始化行為
- [ ] **Step 2**: `npm run test:e2e` 全綠
- [ ] **Step 3**: `npm run test:visual` → 預期 FAIL(新格線);`npm run test:visual:update` 後人工看三張截圖確認格線/無多餘視覺,commit baseline
- [ ] **Step 4**: `npm run lint && npm run test:unit` 全綠;commit `test: E2E 改為兩步驟落子契約 + 視覺 baseline 更新`
- [ ] **Step 5**: push、開 PR(body 含 `closes #N`)、CI 綠後 merge、刪分支

---

## PR 2(P5b):防誤觸確認 + 回合指示 + 觸控 RWD

**前置**:issue「P5b: 防誤觸 + 回合指示 + 觸控 RWD」、分支 `feature/<N>-confirm-turn-touch`。

### Task 2.1: 通用確認卡 + 新局防誤觸

**Files:**
- Modify: `index.html`(rules-overlay 之後加 confirm overlay)、`src/main.js:675`(btn-new)、`:826-829`(N 鍵)、Escape 優先序 `:808-818`
- Modify: `src/styles/main.css`(confirm-card 尺寸微調)
- Test: `tests/e2e/play.spec.js`

**Interfaces (Produces):** `showConfirm({ title, body, okLabel, onOk })` / `hideConfirm()` / `isConfirmOpen()`——P6b 模式切換沿用。

- [ ] **Step 1**: index.html 加(沿用 rules-overlay 樣式系統):

```html
<div class="rules-overlay" id="confirm-overlay" hidden>
  <div class="rules-backdrop" id="confirm-backdrop"></div>
  <aside class="rules-card confirm-card" role="dialog" aria-labelledby="confirm-title" aria-modal="true">
    <div class="rules-eyebrow">確認 · CONFIRM</div>
    <h2 class="rules-title" id="confirm-title">重新開局?</h2>
    <p class="confirm-body" id="confirm-body">目前對局尚未結束,重新開局將清空棋盤。</p>
    <div class="winner-actions">
      <button class="btn primary" id="confirm-ok">重新開局</button>
      <button class="btn" id="confirm-cancel">繼續對局</button>
    </div>
  </aside>
</div>
```

- [ ] **Step 2**: main.js:

```js
const confirmOverlay = document.getElementById('confirm-overlay');
let confirmOnOk = null;

function showConfirm({ title, body, okLabel, onOk }) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-body').textContent = body;
  document.getElementById('confirm-ok').textContent = okLabel;
  confirmOnOk = onOk;
  confirmOverlay.hidden = false;
}
function hideConfirm() {
  confirmOverlay.hidden = true;
  confirmOnOk = null;
}
function isConfirmOpen() {
  return !confirmOverlay.hidden;
}
document.getElementById('confirm-ok').addEventListener('click', () => {
  const fn = confirmOnOk;
  hideConfirm();
  fn?.();
});
document.getElementById('confirm-cancel').addEventListener('click', hideConfirm);
document.getElementById('confirm-backdrop').addEventListener('click', hideConfirm);

function requestNewGame() {
  if (!gameOver && moveHistory.length >= 2) {
    showConfirm({
      title: '重新開局?',
      body: '目前對局尚未結束,重新開局將清空棋盤。',
      okLabel: '重新開局',
      onOk: () => newGame(true),
    });
  } else {
    newGame(true);
  }
}
```

`btn-new` 與 `N` 鍵改呼叫 `requestNewGame`;Escape 優先序改為:confirm > rules > winner > cancel selection。
- [ ] **Step 3**: E2E 三條:①落 2 子後點新局 → confirm 出現、點取消 → 局面不變;②同前但點確認 → 回到第 1 手;③空盤點新局 → 直接重開無 confirm。`npm run test:e2e` 綠
- [ ] **Step 4**: commit `feat: 對局中新局需確認(通用確認卡)`

### Task 2.2: 回合指示強化

**Files:**
- Modify: `src/styles/main.css`(turn-dot 呼吸動效、score-cell active)、`src/main.js:663-673`(updateTurnUI/updateScoreboard)
- Test: `tests/e2e/play.spec.js`

- [ ] **Step 1**: CSS:

```css
@keyframes turn-pulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.22); }
}
.turn-card .dot { animation: turn-pulse 2.4s ease-in-out infinite; }
.scoreboard .score-cell { opacity: 0.45; transition: opacity 0.3s ease; }
.scoreboard .score-cell.active { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .turn-card .dot { animation: none; }
}
```

- [ ] **Step 2**: `updateTurnUI` 同步 score-cell active class:

```js
document.querySelector('.score-cell.p1').classList.toggle('active', currentPlayer === 1);
document.querySelector('.score-cell.p2').classList.toggle('active', currentPlayer === 2);
```

`newGame` 已呼叫 `updateTurnUI` → 初始態正確。
- [ ] **Step 3**: E2E:落一子後 `.score-cell.p2` 有 active、`.score-cell.p1` 沒有
- [ ] **Step 4**: 視覺 baseline:visual.spec.js 的 `toHaveScreenshot` 全部加 `animations: 'disabled'` 選項(呼吸動效會讓截圖不穩),重跑 update + 人工確認
- [ ] **Step 5**: commit `feat: 回合指示強化(呼吸動效+記分板 active 態)`

### Task 2.3: 觸控目標與直向排版

**Files:**
- Modify: `src/styles/main.css`(footer 按鈕、媒體查詢)、`index.html`(viewport meta 確認已有)

- [ ] **Step 1**: CSS(具體值以現有 tokens 為準微調):

```css
@media (pointer: coarse) {
  footer .btn { min-height: 44px; padding: 10px 16px; }
  footer .controls { gap: 10px; }
}
@media (max-width: 600px) {
  footer .hint { display: none; }
  header .meta { display: none; }
  .hud.tl-sub { display: none; }
}
```

- [ ] **Step 2**: 手機模擬(DevTools iPhone viewport)手動驗證:按鈕可點、HUD 不擠壓 canvas、pinch zoom / 單指拖旋轉正常、輕點選取不誤觸旋轉
- [ ] **Step 3**: `npm run lint && npm run test` 全綠;commit `style: 觸控目標 44px + 直向手機排版`
- [ ] **Step 4**: push、PR、CI 綠、merge

---

## PR 3(P6a):AI 純函式模組(TDD,與 P5 無依賴)

**前置**:issue「P6a: NPC AI 純函式(evaluate/minimax/pick-move)」、分支 `feature/<N>-ai-core`。

### Task 3.1: `ai/evaluate.js`(TDD)

**Files:**
- Create: `src/game/ai/evaluate.js`
- Test: `tests/unit/ai-evaluate.test.js`

**Interfaces (Produces):** `evaluate(board, player) → number`(正 = player 優勢)、`WIN_SCORE = 100000`。

- [ ] **Step 1**: 測試案例:①空盤 = 0;②己方單子 > 0;③死線(雙方都有子)貢獻 0——構造:同一條線上放 1 顆朱 1 顆青,該線分數不計;④對稱性:`evaluate(b,1) === -evaluate(b,2)`;⑤三連線分數 > 三顆散子總和(權重遞增)
- [ ] **Step 2**: 跑 → FAIL
- [ ] **Step 3**: 實作:

```js
import { WIN_LINES } from '../win-lines.js';

export const WIN_SCORE = 100000;
const LINE_WEIGHT = [0, 1, 8, 64, WIN_SCORE];

export function evaluate(board, player) {
  const opponent = player === 1 ? 2 : 1;
  let score = 0;
  for (const line of WIN_LINES) {
    let mine = 0;
    let theirs = 0;
    for (const [x, y, z] of line) {
      const v = board[x][z][y];
      if (v === player) mine++;
      else if (v === opponent) theirs++;
    }
    if (mine > 0 && theirs > 0) continue;
    if (mine > 0) score += LINE_WEIGHT[mine];
    else if (theirs > 0) score -= LINE_WEIGHT[theirs];
  }
  return score;
}
```

雙威脅靠加法自然浮現(兩條活三 = 128),搜尋層負責看穿強制手。
- [ ] **Step 4**: PASS;commit `feat: AI 盤面評分函式 evaluate (TDD)`

### Task 3.2: `ai/minimax.js`(TDD)

**Files:**
- Create: `src/game/ai/minimax.js`
- Test: `tests/unit/ai-minimax.test.js`

**Interfaces (Produces):** `findBestMove(board, aiPlayer, { timeBudgetMs=200, maxDepth=8, rng, now }) → {x,z}`。

- [ ] **Step 1**: 測試案例:①一步必勝盤面 → 選勝著(搜尋自己找到,不靠外部 shortcut);②對手一步必勝 → 擋(depth≥2);③雙威脅強制勝(兩條活三共用一格的經典局)→ 在 2 手內完成——斷言選的是製造雙威脅的那手;④時間預算:注入假 `now`(遞增計數器)使 deadline 立即超時 → 仍回傳合法著手(fallback);⑤固定 rng → 結果確定性
- [ ] **Step 2**: FAIL
- [ ] **Step 3**: 實作(negamax + alpha-beta + 迭代加深 + 中央優先排序):

```js
import { SIZE, columnHeight, isBoardFull } from '../board.js';
import { checkWin } from '../check-win.js';
import { evaluate, WIN_SCORE } from './evaluate.js';

const TIMEOUT = Symbol('timeout');

const ORDERED_CELLS = (() => {
  const cells = [];
  for (let x = 0; x < SIZE; x++) for (let z = 0; z < SIZE; z++) cells.push({ x, z });
  const c = (SIZE - 1) / 2;
  cells.sort(
    (a, b) => Math.abs(a.x - c) + Math.abs(a.z - c) - (Math.abs(b.x - c) + Math.abs(b.z - c))
  );
  return cells;
})();

function opponentOf(p) {
  return p === 1 ? 2 : 1;
}

function negamax(board, player, depth, alpha, beta, deadline, now) {
  if (now() > deadline) throw TIMEOUT;
  const opp = opponentOf(player);
  if (checkWin(board, opp)) return -WIN_SCORE - depth;
  if (isBoardFull(board)) return 0;
  if (depth === 0) return evaluate(board, player);
  let best = -Infinity;
  for (const { x, z } of ORDERED_CELLS) {
    const y = columnHeight(board, x, z);
    if (y >= SIZE) continue;
    board[x][z][y] = player;
    let score;
    try {
      score = -negamax(board, opp, depth - 1, -beta, -alpha, deadline, now);
    } finally {
      board[x][z][y] = 0;
    }
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

export function findBestMove(
  board,
  aiPlayer,
  { timeBudgetMs = 200, maxDepth = 8, rng = Math.random, now = () => performance.now() } = {}
) {
  const deadline = now() + timeBudgetMs;
  let bestMoves = null;
  for (let depth = 2; depth <= maxDepth; depth++) {
    const roundBest = [];
    let roundScore = -Infinity;
    try {
      for (const { x, z } of ORDERED_CELLS) {
        const y = columnHeight(board, x, z);
        if (y >= SIZE) continue;
        board[x][z][y] = aiPlayer;
        let score;
        try {
          score = -negamax(board, opponentOf(aiPlayer), depth - 1, -Infinity, Infinity, deadline, now);
        } finally {
          board[x][z][y] = 0;
        }
        if (score > roundScore) {
          roundScore = score;
          roundBest.length = 0;
          roundBest.push({ x, z });
        } else if (score === roundScore) {
          roundBest.push({ x, z });
        }
      }
    } catch (e) {
      if (e === TIMEOUT) break;
      throw e;
    }
    bestMoves = roundBest;
    if (roundScore >= WIN_SCORE) break;
  }
  const pool =
    bestMoves ?? [ORDERED_CELLS.find(({ x, z }) => columnHeight(board, x, z) < SIZE)];
  return pool[Math.floor(rng() * pool.length)];
}
```

- [ ] **Step 4**: PASS;commit `feat: minimax + alpha-beta 迭代加深搜尋 (TDD)`

### Task 3.3: `ai/pick-move.js` 三級難度入口(TDD)

**Files:**
- Create: `src/game/ai/pick-move.js`
- Test: `tests/unit/ai-pick-move.test.js`

**Interfaces (Produces):** `pickMove(board, aiPlayer, difficulty, rng=Math.random) → {x,z}|null`(P6b 唯一入口)。
**Interfaces (Consumes):** Task 3.1 `evaluate`、Task 3.2 `findBestMove`。

- [ ] **Step 1**: 測試案例:①三級都會抓一步必勝;②easy 不擋對手必勝(固定 rng 下驗證它選了隨機手而非擋);③medium 擋對手必勝;④medium 不送子——構造某柱高 2、對手在 y=3 落子即勝的局,medium 不下該柱 y=2(其餘柱有安全選項);⑤全部都送子時 medium 仍回傳合法手(fallback);⑥hard 委派 findBestMove(用強制勝局面驗選手正確);⑦滿盤回傳 null;⑧固定 rng 確定性
- [ ] **Step 2**: FAIL
- [ ] **Step 3**: 實作:

```js
import { SIZE, columnHeight } from '../board.js';
import { checkWin } from '../check-win.js';
import { evaluate } from './evaluate.js';
import { findBestMove } from './minimax.js';

export function legalMoves(board) {
  const moves = [];
  for (let x = 0; x < SIZE; x++)
    for (let z = 0; z < SIZE; z++)
      if (columnHeight(board, x, z) < SIZE) moves.push({ x, z });
  return moves;
}

function withMove(board, x, z, player, fn) {
  const y = columnHeight(board, x, z);
  board[x][z][y] = player;
  try {
    return fn(y);
  } finally {
    board[x][z][y] = 0;
  }
}

export function findWinningMove(board, player) {
  for (const m of legalMoves(board)) {
    const wins = withMove(board, m.x, m.z, player, () => checkWin(board, player) !== null);
    if (wins) return m;
  }
  return null;
}

function isSuicide(board, x, z, player) {
  const opponent = player === 1 ? 2 : 1;
  return withMove(board, x, z, player, (y) => {
    if (y + 1 >= SIZE) return false;
    board[x][z][y + 1] = opponent;
    const loses = checkWin(board, opponent) !== null;
    board[x][z][y + 1] = 0;
    return loses;
  });
}

function pickRandom(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

export function pickMove(board, aiPlayer, difficulty, rng = Math.random) {
  const moves = legalMoves(board);
  if (moves.length === 0) return null;
  const win = findWinningMove(board, aiPlayer);
  if (win) return win;
  if (difficulty === 'easy') return pickRandom(moves, rng);
  if (difficulty === 'hard') return findBestMove(board, aiPlayer, { rng });
  const opponent = aiPlayer === 1 ? 2 : 1;
  const block = findWinningMove(board, opponent);
  if (block) return block;
  const safe = moves.filter((m) => !isSuicide(board, m.x, m.z, aiPlayer));
  const pool = safe.length > 0 ? safe : moves;
  let best = [];
  let bestScore = -Infinity;
  for (const m of pool) {
    const s = withMove(board, m.x, m.z, aiPlayer, () => evaluate(board, aiPlayer));
    if (s > bestScore) {
      bestScore = s;
      best = [m];
    } else if (s === bestScore) {
      best.push(m);
    }
  }
  return pickRandom(best, rng);
}
```

- [ ] **Step 4**: PASS;`npm run lint && npm run test:unit` 全綠
- [ ] **Step 5**: commit、push、PR、merge

---

## PR 4(P6b):session store + NPC 整合 + HUD 對戰選單

**前置**:issue「P6b: session store + NPC 整合」、分支 `feature/<N>-npc-integration`。依賴 P5a、P6a 已 merge。

### Task 4.1: `src/game/session.js`(TDD)

**Files:**
- Create: `src/game/session.js`
- Test: `tests/unit/session.test.js`

**Interfaces (Produces):**
```js
createSession({ storage }) → {
  getState() → { mode, difficulty, humanPlayer, phase },
  aiPlayer() → 1|2, isAiTurn(currentPlayer) → boolean,
  setMode(m), setDifficulty(d), setHumanPlayer(p), setPhase(ph),
  subscribe(fn) → unsubscribe
}
```

- [ ] **Step 1**: 測試案例(storage 用假物件 `{ getItem, setItem }` 注入):①預設值 pvp/medium/1/humanTurn;②setter 驗證:非法值 throw、合法值生效;③mode/difficulty/humanPlayer 變更會 persist(檢查假 storage 收到的 JSON),phase 不 persist;④從 storage 載入偏好,壞 JSON / 非法值 fallback 預設;⑤subscribe 收到變更通知、unsubscribe 後不再收、多 subscriber 都收到(observer array);⑥`isAiTurn`:mode=ai 且 currentPlayer=aiPlayer 才 true;⑦storage 為 null(私密模式)不 throw
- [ ] **Step 2**: FAIL
- [ ] **Step 3**: 實作:

```js
const STORAGE_KEY = 'score-four:session';
const MODES = ['pvp', 'ai'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const PHASES = ['humanTurn', 'aiThinking', 'over'];

export function createSession({ storage = null } = {}) {
  const state = { mode: 'pvp', difficulty: 'medium', humanPlayer: 1, phase: 'humanTurn' };
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (MODES.includes(saved.mode)) state.mode = saved.mode;
      if (DIFFICULTIES.includes(saved.difficulty)) state.difficulty = saved.difficulty;
      if (saved.humanPlayer === 1 || saved.humanPlayer === 2) state.humanPlayer = saved.humanPlayer;
    }
  } catch {
    /* 壞資料 → 預設值 */
  }
  const observers = [];
  const getState = () => ({ ...state });
  function persist() {
    try {
      storage?.setItem(
        STORAGE_KEY,
        JSON.stringify({
          mode: state.mode,
          difficulty: state.difficulty,
          humanPlayer: state.humanPlayer,
        })
      );
    } catch {
      /* 私密模式:略過持久化 */
    }
  }
  function commit(patch, { persisted }) {
    Object.assign(state, patch);
    if (persisted) persist();
    observers.forEach((fn) => fn(getState()));
  }
  return {
    getState,
    aiPlayer: () => (state.humanPlayer === 1 ? 2 : 1),
    isAiTurn(currentPlayer) {
      return state.mode === 'ai' && currentPlayer === this.aiPlayer();
    },
    setMode(mode) {
      if (!MODES.includes(mode)) throw new Error(`invalid mode: ${mode}`);
      commit({ mode }, { persisted: true });
    },
    setDifficulty(difficulty) {
      if (!DIFFICULTIES.includes(difficulty)) throw new Error(`invalid difficulty: ${difficulty}`);
      commit({ difficulty }, { persisted: true });
    },
    setHumanPlayer(humanPlayer) {
      if (humanPlayer !== 1 && humanPlayer !== 2)
        throw new Error(`invalid humanPlayer: ${humanPlayer}`);
      commit({ humanPlayer }, { persisted: true });
    },
    setPhase(phase) {
      if (!PHASES.includes(phase)) throw new Error(`invalid phase: ${phase}`);
      commit({ phase }, { persisted: false });
    },
    subscribe(fn) {
      observers.push(fn);
      return () => {
        const i = observers.indexOf(fn);
        if (i >= 0) observers.splice(i, 1);
      };
    },
  };
}
```

- [ ] **Step 4**: PASS;commit `feat: session store(模式/難度/先後手,驗證→持久化→通知)(TDD)`

### Task 4.2: HUD 對戰選單 overlay

**Files:**
- Modify: `index.html`(footer 加 `#btn-mode`、mode overlay)、`src/styles/main.css`(mode-group / seg 樣式)、`src/main.js`

- [ ] **Step 1**: footer `.controls` 加 `<button class="btn" id="btn-mode">對戰</button>`;index.html 加 overlay:

```html
<div class="rules-overlay" id="mode-overlay" hidden>
  <div class="rules-backdrop" id="mode-backdrop"></div>
  <aside class="rules-card mode-card" role="dialog" aria-labelledby="mode-title" aria-modal="true">
    <button class="rules-close" id="mode-close" aria-label="關閉對戰設定">×</button>
    <div class="rules-eyebrow">對戰 · MATCH</div>
    <h2 class="rules-title" id="mode-title">對戰設定</h2>
    <div class="mode-group">
      <div class="mode-group-label">模式</div>
      <button class="btn seg" data-mode="pvp">雙人對戰</button>
      <button class="btn seg" data-mode="ai">NPC 對戰</button>
    </div>
    <div class="mode-group" id="mode-difficulty">
      <div class="mode-group-label">難度</div>
      <button class="btn seg" data-difficulty="easy">簡單</button>
      <button class="btn seg" data-difficulty="medium">中等</button>
      <button class="btn seg" data-difficulty="hard">困難</button>
    </div>
    <div class="mode-group" id="mode-side">
      <div class="mode-group-label">先後手</div>
      <button class="btn seg" data-side="1">執朱先手</button>
      <button class="btn seg" data-side="2">執青後手</button>
    </div>
    <div class="winner-actions">
      <button class="btn primary" id="mode-apply">套用並開新局</button>
    </div>
  </aside>
</div>
```

- [ ] **Step 2**: CSS `.mode-group`(flex 橫排、label 小字)、`.btn.seg.active`(反白選中態)、`#mode-difficulty[hidden]`;pvp 選中時 JS 隱藏難度/先後手兩組
- [ ] **Step 3**: main.js:開啟時以 `session.getState()` 初始化 seg active(pending 為 UI 局部狀態);seg 點擊只改 pending + active class;`#mode-apply` → 對局中(≥2 子未分勝負)先 `showConfirm({ title: '切換對戰設定?', body: '將結束目前對局並重新開始。', okLabel: '開新局', onOk: commitModeChange })`,否則直接 `commitModeChange()`。`commitModeChange` = `session.setMode/setDifficulty/setHumanPlayer` + `hideModeOverlay()` + `newGame(true)`;Escape 優先序:mode > confirm > rules > winner > cancel
- [ ] **Step 4**: header `.meta` 改為動態:`session.subscribe` 更新——pvp:「4 × 4 × 4 · LOCAL HOTSEAT」;ai:「4 × 4 × 4 · VS NPC · 簡單/中等/困難」
- [ ] **Step 5**: 手動驗證後 commit `feat: HUD 對戰選單(模式/難度/先後手)`

### Task 4.3: NPC 回合流程 + 輸入鎖定 + 悔棋規則

**Files:**
- Modify: `src/main.js`(session 接線、maybeScheduleAiMove、undoMove、updateTurnUI、inputLocked)

**Interfaces (Consumes):** `pickMove`(P6a)、`session`(Task 4.1)、`dispatchSelection`/`inputLocked`(P5a)。

- [ ] **Step 1**: 接線:

```js
import { createSession } from './game/session.js';
import { pickMove } from './game/ai/pick-move.js';

const session = createSession({ storage: window.localStorage });

function inputLocked() {
  return session.getState().phase === 'aiThinking';
}

const AI_THINK_MS = 500;
let aiMoveTimer = null;

function cancelPendingAiMove() {
  if (aiMoveTimer) {
    clearTimeout(aiMoveTimer);
    aiMoveTimer = null;
    session.setPhase('humanTurn');
  }
}

function maybeScheduleAiMove() {
  if (gameOver || !session.isAiTurn(currentPlayer)) return;
  session.setPhase('aiThinking');
  updateTurnUI();
  aiMoveTimer = setTimeout(() => {
    aiMoveTimer = null;
    const move = pickMove(board, currentPlayer, session.getState().difficulty);
    session.setPhase('humanTurn');
    if (move) tryDrop(move.x, move.z);
  }, AI_THINK_MS);
}
```

呼叫點:`tryDrop` 換手分支尾端(`updateTurnUI()` 後)加 `maybeScheduleAiMove()`;勝/和分支加 `session.setPhase('over')`;`newGame` 開頭 `cancelPendingAiMove()`、尾端 `session.setPhase('humanTurn'); maybeScheduleAiMove()`(執青後手時 NPC 開局)
- [ ] **Step 2**: `undoMove` 拆出 `popOneMove()`(現有函式體),外層:

```js
function undoMove() {
  if (session.getState().mode === 'ai') {
    if (session.getState().phase === 'aiThinking') return;
    if (moveHistory.length < 2) return;
    popOneMove();
    popOneMove();
  } else {
    popOneMove();
  }
}
```

- [ ] **Step 3**: `updateTurnUI` 擴充:`aiThinking` 時 turn-label 顯示「NPC 思考中…」;`btn-undo.disabled = inputLocked() || (mode === 'ai' && moveHistory.length < 2)`;`btn-undo` 增 disabled 樣式(CSS `.btn:disabled { opacity: .4; pointer-events: none; }`)
- [ ] **Step 4**: 手動驗證 golden path:NPC 三級各下幾手、執青後手 NPC 開局、思考中點擊無效、悔棋退兩手
- [ ] **Step 5**: commit `feat: NPC 回合流程(思考節奏+輸入鎖定+雙手悔棋)`

### Task 4.4: E2E + 視覺 baseline + 收尾

**Files:**
- Modify: `tests/e2e/play.spec.js`、`tests/e2e/visual.spec.js`、baselines

- [ ] **Step 1**: E2E 新增:
  - 「NPC 模式:人落子後 NPC 自動回應」:開 mode overlay → 選 NPC/簡單/執朱 → 套用 → 鍵盤落一子 → `expect(#turn-num).toHaveText('第 3 手', { timeout: 3000 })`(NPC 已回應、輪回人類)
  - 「執青後手:NPC 開局」:選 NPC/簡單/執青 → 套用 → `expect(#turn-num).toHaveText('第 2 手', { timeout: 3000 })` 且 turn-label 為「青方落子」
  - 「NPC 模式悔棋退兩手」:NPC 模式落一子等 NPC 回應(第 3 手)→ 按 Z → 回「第 1 手」
  - 「對局中切換模式需確認」:落 2 子 → 開 mode overlay 改 NPC → 套用 → confirm 出現
  - 「偏好持久化」:選 NPC/困難 → reload → header meta 仍顯示 VS NPC · 困難
- [ ] **Step 2**: `npm run test:e2e` 全綠;`npm run test:visual` FAIL(footer 多按鈕)→ update + 人工確認
- [ ] **Step 3**: `npm run lint && npm run test` 全綠;commit、push、PR、CI 綠、merge
- [ ] **Step 4**: 更新 `CLAUDE.md`「已知議題」與「暫時不做」——AI 對手移出範圍外清單;roadmap spec 補 P5/P6 連結

---

## Self-Review 紀錄

- Spec 覆蓋:兩步驟落子(1.1/1.2)、桿位可視化(1.3)、防誤觸(2.1)、回合指示(2.2)、觸控 RWD(2.3)、三級 AI(3.1-3.3)、session/HUD/回合流程/悔棋(4.1-4.3)、測試計畫(1.4/2.x/4.4)✓;PWA/虛擬方向鍵/issue #15 明確不在範圍 ✓
- 型別一致:`reduceSelection` 簽名 1.1↔1.2;`pickMove` 簽名 3.3↔4.3;`showConfirm` 物件參數 2.1↔4.2 ✓
- 已知風險:E2E 舊契約三條測試在 P5a 改寫(明列於 1.4);視覺 baseline 在 P5a/P5b/P6b 三度更新,均需人工確認;呼吸動效需 `animations: 'disabled'`(2.2 Step 4)
