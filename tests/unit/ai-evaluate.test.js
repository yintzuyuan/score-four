import { describe, test, expect } from 'vitest';
import { newBoard } from '../../src/game/board.js';
import { evaluate, WIN_SCORE } from '../../src/game/ai/evaluate.js';

describe('evaluate', () => {
  test('空盤為 0', () => {
    expect(evaluate(newBoard(), 1)).toBe(0);
  });

  test('己方單子為正分', () => {
    const board = newBoard();
    board[1][1][0] = 1;
    expect(evaluate(board, 1)).toBeGreaterThan(0);
  });

  test('對稱性:evaluate(b, 1) === -evaluate(b, 2)', () => {
    const board = newBoard();
    board[1][1][0] = 1;
    board[0][0][0] = 2;
    board[2][3][0] = 1;
    expect(evaluate(board, 1)).toBe(-evaluate(board, 2));
  });

  test('死線(雙方都有子)不計分', () => {
    const board = newBoard();
    // 底層同排 z=0 線:[0,0,0][1,0,0][2,0,0][3,0,0](y=0)
    board[0][0][0] = 1;
    board[1][0][0] = 2; // 同線混色 → 該線死
    const single = newBoard();
    single[3][3][0] = 1; // 角落單子作為對照(參與線數最少)
    // 死線貢獻 0:混色盤面的分數應等於「各自單子分」相加(僅各自活線)
    const mixedScore = evaluate(board, 1);
    board[1][0][0] = 0;
    const aloneScore = evaluate(board, 1);
    expect(mixedScore).toBeLessThan(aloneScore);
  });

  test('三連線分數高於三顆散子(權重遞增)', () => {
    const lineBoard = newBoard();
    // 同柱三連:(1,1) y=0..2
    lineBoard[1][1][0] = 1;
    lineBoard[1][1][1] = 1;
    lineBoard[1][1][2] = 1;
    const scatterBoard = newBoard();
    scatterBoard[0][0][0] = 1;
    scatterBoard[3][0][0] = 1;
    scatterBoard[0][3][0] = 1;
    expect(evaluate(lineBoard, 1)).toBeGreaterThan(evaluate(scatterBoard, 1));
  });

  test('四連(已勝)給 WIN_SCORE 級分數', () => {
    const board = newBoard();
    for (let y = 0; y < 4; y++) board[2][2][y] = 1;
    expect(evaluate(board, 1)).toBeGreaterThanOrEqual(WIN_SCORE);
  });
});
