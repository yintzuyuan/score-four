import { describe, test, expect } from 'vitest';
import { newBoard, columnHeight, SIZE } from '../../src/game/board.js';
import { checkWin } from '../../src/game/check-win.js';
import { findBestMove } from '../../src/game/ai/minimax.js';

const fixedRng = () => 0;

function countWinningMoves(board, player) {
  let count = 0;
  for (let x = 0; x < SIZE; x++) {
    for (let z = 0; z < SIZE; z++) {
      const y = columnHeight(board, x, z);
      if (y >= SIZE) continue;
      board[x][z][y] = player;
      if (checkWin(board, player)) count++;
      board[x][z][y] = 0;
    }
  }
  return count;
}

describe('findBestMove', () => {
  test('一步必勝:自行搜出勝著', () => {
    const board = newBoard();
    board[2][2][0] = 1;
    board[2][2][1] = 1;
    board[2][2][2] = 1;
    board[0][0][0] = 2;
    board[0][1][0] = 2;
    const move = findBestMove(board, 1, { timeBudgetMs: 2000, rng: fixedRng });
    expect(move).toEqual({ x: 2, z: 2 });
  });

  test('對手一步必勝:擋下', () => {
    const board = newBoard();
    board[1][1][0] = 2;
    board[1][1][1] = 2;
    board[1][1][2] = 2;
    board[0][0][0] = 1;
    board[3][3][0] = 1;
    const move = findBestMove(board, 1, { timeBudgetMs: 2000, rng: fixedRng });
    expect(move).toEqual({ x: 1, z: 1 });
  });

  test('雙威脅強制勝:選出製造兩條活三的那手', () => {
    const board = newBoard();
    // AI(1) 底層:row z=0 有 (1,0)(2,0)、col x=0 有 (0,1)(0,2)
    // 下 (0,0) 同時形成兩條活三,對手只能擋一邊
    board[1][0][0] = 1;
    board[2][0][0] = 1;
    board[0][1][0] = 1;
    board[0][2][0] = 1;
    // 對手中性子(不構成威脅)
    board[3][3][0] = 2;
    board[2][3][0] = 2;
    board[3][2][0] = 2;
    const move = findBestMove(board, 1, { timeBudgetMs: 3000, maxDepth: 4, rng: fixedRng });
    const y = columnHeight(board, move.x, move.z);
    board[move.x][move.z][y] = 1;
    expect(countWinningMoves(board, 1)).toBeGreaterThanOrEqual(2);
  });

  test('時間預算歸零:仍回傳合法著手(fallback)', () => {
    const board = newBoard();
    board[1][1][0] = 1;
    let t = 0;
    const now = () => {
      t += 500;
      return t;
    };
    const move = findBestMove(board, 2, { timeBudgetMs: 100, now, rng: fixedRng });
    expect(move).not.toBeNull();
    expect(columnHeight(board, move.x, move.z)).toBeLessThan(SIZE);
  });

  test('固定 rng:同盤面同結果(確定性)', () => {
    const board = newBoard();
    board[1][2][0] = 1;
    board[2][1][0] = 2;
    const a = findBestMove(board, 1, { timeBudgetMs: 300, maxDepth: 4, rng: fixedRng });
    const b = findBestMove(board, 1, { timeBudgetMs: 300, maxDepth: 4, rng: fixedRng });
    expect(a).toEqual(b);
  });
});
