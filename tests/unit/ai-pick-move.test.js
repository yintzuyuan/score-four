import { describe, test, expect } from 'vitest';
import { newBoard, columnHeight, SIZE } from '../../src/game/board.js';
import { pickMove, legalMoves, findWinningMove } from '../../src/game/ai/pick-move.js';
import { evaluate } from '../../src/game/ai/evaluate.js';

const fixedRng = () => 0;

function boardWithColumn(x, z, player, count) {
  const board = newBoard();
  for (let y = 0; y < count; y++) board[x][z][y] = player;
  return board;
}

describe('legalMoves / findWinningMove', () => {
  test('空盤 16 個合法著手', () => {
    expect(legalMoves(newBoard())).toHaveLength(16);
  });

  test('滿柱不在合法著手內', () => {
    const board = boardWithColumn(0, 0, 1, SIZE);
    const moves = legalMoves(board);
    expect(moves).toHaveLength(15);
    expect(moves).not.toContainEqual({ x: 0, z: 0 });
  });

  test('findWinningMove:三連柱找到勝著', () => {
    const board = boardWithColumn(2, 2, 1, 3);
    expect(findWinningMove(board, 1)).toEqual({ x: 2, z: 2 });
  });

  test('findWinningMove:無勝著回傳 null', () => {
    expect(findWinningMove(newBoard(), 1)).toBeNull();
  });
});

describe('pickMove — 三級共通', () => {
  test.each(['easy', 'medium', 'hard'])('%s:能一步獲勝就下', (difficulty) => {
    const board = boardWithColumn(2, 2, 1, 3);
    board[0][0][0] = 2;
    board[0][1][0] = 2;
    expect(pickMove(board, 1, difficulty, fixedRng)).toEqual({ x: 2, z: 2 });
  });

  test('滿盤回傳 null', () => {
    const board = newBoard();
    for (let x = 0; x < SIZE; x++)
      for (let z = 0; z < SIZE; z++)
        for (let y = 0; y < SIZE; y++) board[x][z][y] = ((x + z + y) % 2) + 1;
    expect(pickMove(board, 1, 'easy', fixedRng)).toBeNull();
  });

  test('固定 rng 確定性:同盤面同結果', () => {
    const board = newBoard();
    board[1][1][0] = 2;
    expect(pickMove(board, 1, 'easy', fixedRng)).toEqual(pickMove(board, 1, 'easy', fixedRng));
    expect(pickMove(board, 1, 'medium', fixedRng)).toEqual(pickMove(board, 1, 'medium', fixedRng));
  });
});

describe('pickMove — easy(隨手)', () => {
  test('擋對手一步必勝(2026-07-27 實機回饋調整)', () => {
    const board = boardWithColumn(1, 1, 2, 3);
    expect(pickMove(board, 1, 'easy', fixedRng)).toEqual({ x: 1, z: 1 });
  });

  test('無立即威脅時隨機(不做位置評分)', () => {
    // 對手僅兩連,不構成一步必勝;easy 用 rng=0 選 legalMoves 第一個 (0,0)
    const board = boardWithColumn(1, 1, 2, 2);
    expect(pickMove(board, 1, 'easy', fixedRng)).toEqual({ x: 0, z: 0 });
  });
});

describe('pickMove — medium(穩健)', () => {
  test('擋對手一步必勝', () => {
    const board = boardWithColumn(1, 1, 2, 3);
    board[0][0][0] = 1;
    expect(pickMove(board, 1, 'medium', fixedRng)).toEqual({ x: 1, z: 1 });
  });

  test('能贏優先於擋(先看自己的勝著)', () => {
    const board = boardWithColumn(2, 2, 1, 3);
    const withThreat = boardWithColumn(1, 1, 2, 3);
    for (let y = 0; y < 3; y++) board[1][1][y] = withThreat[1][1][y];
    expect(pickMove(board, 1, 'medium', fixedRng)).toEqual({ x: 2, z: 2 });
  });

  test('不送子:避開「下了之後對手蓋正上方即勝」的柱', () => {
    // 對手 (1,1) 柱 y=0..1 兩子 + (1,1) 水平三連?構造:對手在 y=2 疊上就勝的局
    // 對手底層 z=1 排:(0,1)(2,1)(3,1) y=2?直接構造垂直:對手 (1,1) y0,y1,y2 已被上面測試涵蓋
    // 這裡構造:對手在 y=2 有水平三連 (0,0)(1,0)(2,0),AI 若下 (3,0) y=1,對手蓋 (3,0) y=2 即勝
    const board = newBoard();
    // 墊高 (0,0)(1,0)(2,0) 到 y=2 為對手子:底下 y=0,1 用 AI 子墊(不形成 AI 連線的散排)
    board[0][0][0] = 1;
    board[0][0][1] = 2;
    board[0][0][2] = 2;
    board[1][0][0] = 2;
    board[1][0][1] = 1;
    board[1][0][2] = 2;
    board[2][0][0] = 2;
    board[2][0][1] = 1;
    board[2][0][2] = 2;
    // (3,0) 目前高度 1(一顆 AI 子),AI 再下 (3,0) 會把高度推到 2,
    // 對手下一手蓋在 (3,0) y=2 → 完成 y=2 水平四連 (0,0)(1,0)(2,0)(3,0)
    board[3][0][0] = 1;
    const move = pickMove(board, 1, 'medium', fixedRng);
    expect(move).not.toEqual({ x: 3, z: 0 });
  });
});

describe('pickMove — medium 位置評分取前三名隨機(2026-07-27 調弱)', () => {
  // 盤面:最佳分並列兩個(雙活二延伸點)、第三名分數較低——
  // 舊行為(argmax 並列隨機)任何 rng 都只挑最佳分,取前三名隨機才會挑到第三名
  function boardUniqueTop() {
    const board = newBoard();
    board[1][1][0] = 1;
    board[2][1][0] = 1;
    board[0][3][0] = 2;
    return board;
  }

  function scoreTable(board) {
    return legalMoves(board)
      .map((m) => {
        const y = columnHeight(board, m.x, m.z);
        board[m.x][m.z][y] = 1;
        const score = evaluate(board, 1);
        board[m.x][m.z][y] = 0;
        return { m, score };
      })
      .sort((a, b) => b.score - a.score);
  }

  test('會挑到非最佳分的前段候選(不再永遠最佳)', () => {
    const scored = scoreTable(boardUniqueTop());
    const bestScore = scored[0].score;
    const pickScores = [0, 0.5, 0.99].map((v) => {
      const pick = pickMove(boardUniqueTop(), 1, 'medium', () => v);
      return scored.find((s) => s.m.x === pick.x && s.m.z === pick.z).score;
    });
    expect(Math.min(...pickScores)).toBeLessThan(bestScore);
  });

  test('任何 rng 都只從前三名挑(不會挑到爛點)', () => {
    const scored = scoreTable(boardUniqueTop());
    const thirdScore = scored[2].score;
    for (const v of [0, 0.25, 0.5, 0.75, 0.99]) {
      const pick = pickMove(boardUniqueTop(), 1, 'medium', () => v);
      const pickScore = scored.find((s) => s.m.x === pick.x && s.m.z === pick.z).score;
      expect(pickScore).toBeGreaterThanOrEqual(thirdScore);
    }
  });
});

describe('pickMove — hard(深算)', () => {
  test('雙威脅強制勝局面:不下出讓對手立刻獲勝的手', () => {
    const board = newBoard();
    board[1][0][0] = 2;
    board[2][0][0] = 2;
    board[0][1][0] = 2;
    board[0][2][0] = 2;
    board[3][3][0] = 1;
    // 對手已有雙活三雛形:hard 至少要擋在關鍵點(0,0)/(3,0)/(0,3) 其中之一
    const move = pickMove(board, 1, 'hard', fixedRng);
    const keyCells = [
      { x: 0, z: 0 },
      { x: 3, z: 0 },
      { x: 0, z: 3 },
    ];
    expect(keyCells).toContainEqual(move);
  });
});
