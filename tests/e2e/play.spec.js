import { test, expect } from '@playwright/test';

/**
 * E2E：完整對局流程，全部走鍵盤操作（避開 canvas 像素級點擊）。
 * Page state 透過 DOM 元素文字驗證（turn-label / turn-num / scoreboard）。
 */

test.beforeEach(async ({ page }) => {
  // 預設「規則已讀」避免首次造訪 auto-show overlay 攔截後續互動。
  // 預設「splash 已看過」避免啟動畫面阻擋 canvas 互動。
  // 想驗證 auto-show / splash 首訪行為的測試請另寫。
  await page.addInitScript(() => {
    window.localStorage.setItem('score-four:rules-seen', '1');
    window.localStorage.setItem('score-four:visited', '1');
  });
  await page.goto('/');
  await expect(page.locator('#turn-label')).toBeVisible();
});

test('初始畫面：顯示朱方第 1 手、分數 0:0', async ({ page }) => {
  await expect(page.locator('#turn-label')).toHaveText('朱方落子');
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
  await expect(page.locator('#score-p1')).toHaveText('0');
  await expect(page.locator('#score-p2')).toHaveText('0');
});

test('鍵盤落子：Enter 後切換到青方第 2 手', async ({ page }) => {
  // 先按方向鍵叫出游標選取（從中央 (1, 1) 開始）
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('#turn-label')).toHaveText('青方落子');
  await expect(page.locator('#turn-num')).toHaveText('第 2 手');
});

test('悔棋（Z 鍵）：回到上一手', async ({ page }) => {
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter'); // 朱方落子（落子後選取清空）
  await page.keyboard.press('Enter'); // 青方：初始化選取
  await page.keyboard.press('Enter'); // 青方落子
  await expect(page.locator('#turn-num')).toHaveText('第 3 手');

  await page.keyboard.press('z');
  await expect(page.locator('#turn-num')).toHaveText('第 2 手');
  await expect(page.locator('#turn-label')).toHaveText('青方落子');
});

test('新局按鈕：對局中先確認、確認後重置局面但保留分數', async ({ page }) => {
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // 落子後選取清空：先初始化
  await page.keyboard.press('Enter');
  await expect(page.locator('#turn-num')).toHaveText('第 3 手');

  await page.locator('#btn-new').click();
  await expect(page.locator('#confirm-overlay')).toBeVisible();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#confirm-overlay')).toBeHidden();
  await expect(page.locator('#turn-label')).toHaveText('朱方落子');
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
  await expect(page.locator('#score-p1')).toHaveText('0');
});

test('新局確認卡：取消後局面不變', async ({ page }) => {
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('#turn-num')).toHaveText('第 3 手');

  await page.locator('#btn-new').click();
  await expect(page.locator('#confirm-overlay')).toBeVisible();
  await page.locator('#confirm-cancel').click();
  await expect(page.locator('#confirm-overlay')).toBeHidden();
  await expect(page.locator('#turn-num')).toHaveText('第 3 手');
});

test('空盤按新局：直接重開不出確認卡', async ({ page }) => {
  await page.locator('#btn-new').click();
  await expect(page.locator('#confirm-overlay')).toBeHidden();
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
});

test('回合指示：落子後記分板 active 切到對方', async ({ page }) => {
  await expect(page.locator('.score-cell.p1')).toHaveClass(/active/);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('.score-cell.p2')).toHaveClass(/active/);
  await expect(page.locator('.score-cell.p1')).not.toHaveClass(/active/);
});

test('快捷鍵 N：開新局', async ({ page }) => {
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('#turn-num')).toHaveText('第 2 手');

  await page.keyboard.press('n');
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
});

test('Esc 取消選取（不會落子）', async ({ page }) => {
  await page.keyboard.press('ArrowUp'); // 啟動選取
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter'); // 沒有 selected，confirmSelection 會初始化但不落子
  // 第一次按 Enter 時 selected 為 null，會初始化游標但不落子
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
});

test('滑鼠兩步驟落子：第一下選取不落子、同位置第二下落子', async ({ page }) => {
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  const pos = { x: box.width * 0.5, y: box.height * 0.5 };
  await canvas.click({ position: pos });
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
  await canvas.click({ position: pos });
  await expect(page.locator('#turn-num')).toHaveText('第 2 手');
});

test('點 A 再點 B：改選不落子，B 再點一下才落子', async ({ page }) => {
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  const posA = { x: box.width * 0.5, y: box.height * 0.5 };
  const posB = { x: box.width * 0.6, y: box.height * 0.5 };
  await canvas.click({ position: posA });
  await canvas.click({ position: posB });
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
  await canvas.click({ position: posB });
  await expect(page.locator('#turn-num')).toHaveText('第 2 手');
});

test('滑鼠點擊選取後 Enter 落子（滑鼠選取與鍵盤確認混用）', async ({ page }) => {
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width * 0.5, y: box.height * 0.5 } });
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
  await page.keyboard.press('Enter');
  await expect(page.locator('#turn-num')).toHaveText('第 2 手');
});

test('拖視角不誤觸落子（drag-vs-click 辨識）', async ({ page }) => {
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  // 模擬拖視角：在 canvas 中央按下 → 大幅移動 → 在棋盤範圍內放開
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 80, cy + 30, { steps: 10 });
  await page.mouse.up();
  // 拖視角結束時不該觸發落子，turn-num 仍為「第 1 手」
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
});

test('規則 overlay：點規則按鈕開啟', async ({ page }) => {
  await expect(page.locator('#rules-overlay')).toBeHidden();
  await page.locator('#btn-rules').click();
  await expect(page.locator('#rules-overlay')).toBeVisible();
  await expect(page.locator('#rules-title')).toHaveText('方垛式四子棋');
});

test('規則 overlay：× 按鈕關閉', async ({ page }) => {
  await page.locator('#btn-rules').click();
  await expect(page.locator('#rules-overlay')).toBeVisible();
  await page.locator('#rules-close').click();
  await expect(page.locator('#rules-overlay')).toBeHidden();
});

test('規則 overlay：ESC 關閉（優先於勝負/取消選取）', async ({ page }) => {
  await page.locator('#btn-rules').click();
  await expect(page.locator('#rules-overlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#rules-overlay')).toBeHidden();
});

test('規則 overlay：開著時按 N（新局）會一併關閉', async ({ page }) => {
  await page.locator('#btn-rules').click();
  await expect(page.locator('#rules-overlay')).toBeVisible();
  // overlay 開著時觸發新局：應重置棋盤同時關閉 overlay（避免 overlay 遺留前景）
  await page.keyboard.press('n');
  await expect(page.locator('#rules-overlay')).toBeHidden();
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
});

test('規則 overlay：點背景關閉', async ({ page }) => {
  await page.locator('#btn-rules').click();
  await expect(page.locator('#rules-overlay')).toBeVisible();
  // 用左上角 position 點 backdrop（避開中央被 card 蓋住的區域）
  await page.locator('#rules-backdrop').click({ position: { x: 8, y: 8 } });
  await expect(page.locator('#rules-overlay')).toBeHidden();
});

test('規則 overlay：首次造訪自動顯示，再次造訪不顯示', async ({ browser }) => {
  // 用全新 context 繞過 beforeEach 的 addInitScript（page-scoped 沒辦法在單測試覆蓋）
  const context = await browser.newContext();
  const page = await context.newPage();
  // 焦點是規則 auto-show 行為，預設 splash 已看過避免攔截
  await page.addInitScript(() => {
    window.localStorage.setItem('score-four:visited', '1');
  });
  await page.goto('/');
  await expect(page.locator('#rules-overlay')).toBeVisible({ timeout: 2000 });
  // 關閉應寫入 localStorage
  await page.locator('#rules-close').click();
  await expect(page.locator('#rules-overlay')).toBeHidden();
  // 再次 navigate（同 context 共享 localStorage）：不應自動顯示
  await page.goto('/');
  await expect(page.locator('#turn-label')).toBeVisible();
  await expect(page.locator('#rules-overlay')).toBeHidden();
  await context.close();
});

test('完成同柱 4 連勝：朱方勝畫面顯示', async ({ page }) => {
  // 落子後選取自動清空，所以每手都從「初始化選取」開始：
  // 朱方固定「Enter 初始化 (1,1) + Enter 落子」堆同柱;
  // 青方「ArrowDown 初始化 (1,1) + ArrowLeft 移開 + Enter」落在別柱（固定同一柱）。
  const redDrop = async () => {
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
  };
  const blueDrop = async () => {
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
  };
  await redDrop(); // P1 朱 (1,1) y=0
  await blueDrop(); // P2 青 別柱 y=0
  await redDrop(); // P3 朱 (1,1) y=1
  await blueDrop(); // P4 青 別柱 y=1
  await redDrop(); // P5 朱 (1,1) y=2
  await blueDrop(); // P6 青 別柱 y=2
  await redDrop(); // P7 朱 (1,1) y=3 → 同柱連線勝

  // 等獲勝動畫（600ms 開始連線、1080ms 連線完整、1600ms 卡片入場）
  await expect(page.locator('#winner-card')).toBeVisible({ timeout: 4000 });
  await expect(page.locator('#winner-title')).toHaveText('朱方勝');
  await expect(page.locator('#score-p1')).toHaveText('1');
  await expect(page.locator('#score-p2')).toHaveText('0');

  // 「檢視棋盤」按鈕暫時隱藏卡片，連線本體仍在棋盤
  await page.locator('#winner-view').click();
  await expect(page.locator('#winner-card')).toBeHidden();
});

/* === 羅盤與方位 === */

test('羅盤:預設視角隱藏、拖轉後出現、點擊回正再隱藏', async ({ page }) => {
  await expect(page.locator('#compass')).toBeHidden();
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 40, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('#compass')).toBeVisible();
  await page.locator('#compass').click();
  await expect(page.locator('#compass')).toBeHidden();
});

test('重置視角按鈕已移除(職責併入羅盤,R 鍵保留)', async ({ page }) => {
  await expect(page.locator('#btn-reset-view')).toHaveCount(0);
});

/* === NPC 對戰模式 === */

async function applyNpcMode(page, { difficulty = 'easy', side = '1' } = {}) {
  await page.locator('#btn-mode').click();
  await expect(page.locator('#mode-overlay')).toBeVisible();
  await page.locator('#mode-overlay [data-mode="ai"]').click();
  await page.locator(`#mode-overlay [data-difficulty="${difficulty}"]`).click();
  await page.locator(`#mode-overlay [data-side="${side}"]`).click();
  await page.locator('#mode-apply').click();
}

test('NPC 模式：人類落子後 NPC 自動回應', async ({ page }) => {
  await applyNpcMode(page, { difficulty: 'easy', side: '1' });
  await expect(page.locator('#mode-overlay')).toBeHidden();
  await expect(page.locator('#header-meta')).toHaveText('4 × 4 × 4 · VS NPC · 簡單');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // 人類落子（第 1 手）
  // NPC 思考 500ms 後落子 → 輪回人類第 3 手
  await expect(page.locator('#turn-num')).toHaveText('第 3 手', { timeout: 3000 });
  await expect(page.locator('#turn-label')).toHaveText('朱方落子');
});

test('執青後手：NPC 開局', async ({ page }) => {
  await applyNpcMode(page, { difficulty: 'easy', side: '2' });
  // 新局由 NPC（朱）先落 → 第 2 手輪到人類（青）
  await expect(page.locator('#turn-num')).toHaveText('第 2 手', { timeout: 3000 });
  await expect(page.locator('#turn-label')).toHaveText('青方落子');
});

test('NPC 模式悔棋：一次退兩手回到人類回合', async ({ page }) => {
  await applyNpcMode(page, { difficulty: 'easy', side: '1' });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('#turn-num')).toHaveText('第 3 手', { timeout: 3000 });
  await page.keyboard.press('z');
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
  await expect(page.locator('#turn-label')).toHaveText('朱方落子');
});

test('對局中切換對戰設定：先過確認卡', async ({ page }) => {
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // 雙人模式落 2 子
  await expect(page.locator('#turn-num')).toHaveText('第 3 手');
  await page.locator('#btn-mode').click();
  await page.locator('#mode-overlay [data-mode="ai"]').click();
  await page.locator('#mode-apply').click();
  await expect(page.locator('#confirm-overlay')).toBeVisible();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('#turn-num')).toHaveText('第 1 手');
  await expect(page.locator('#header-meta')).toContainText('VS NPC');
});

test('對戰偏好持久化：reload 後保留模式與難度', async ({ page }) => {
  await applyNpcMode(page, { difficulty: 'hard', side: '1' });
  await expect(page.locator('#header-meta')).toHaveText('4 × 4 × 4 · VS NPC · 困難');
  await page.reload();
  await expect(page.locator('#turn-label')).toBeVisible();
  await expect(page.locator('#header-meta')).toHaveText('4 × 4 × 4 · VS NPC · 困難');
});
