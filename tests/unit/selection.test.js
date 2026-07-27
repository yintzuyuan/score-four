import { describe, test, expect } from 'vitest';
import { newBoard, SIZE } from '../../src/game/board.js';
import { reduceSelection, CENTER } from '../../src/game/selection.js';

function ctx(overrides = {}) {
  return { board: newBoard(), locked: false, ...overrides };
}

function fullColumnBoard(x, z) {
  const board = newBoard();
  for (let y = 0; y < SIZE; y++) board[x][z][y] = ((y % 2) + 1);
  return board;
}

describe('reduceSelection — point 事件', () => {
  test('未選中且柱未滿:選中該桿,effect select', () => {
    const r = reduceSelection(null, { type: 'point', x: 2, z: 3 }, ctx());
    expect(r.selected).toEqual({ x: 2, z: 3 });
    expect(r.effect).toBe('select');
  });

  test('點同一桿(已選中):effect drop,selected 不變', () => {
    const r = reduceSelection({ x: 2, z: 3 }, { type: 'point', x: 2, z: 3 }, ctx());
    expect(r.selected).toEqual({ x: 2, z: 3 });
    expect(r.effect).toBe('drop');
  });

  test('點已滿柱:effect reject-full,selected 不變', () => {
    const board = fullColumnBoard(1, 1);
    const r = reduceSelection({ x: 0, z: 0 }, { type: 'point', x: 1, z: 1 }, ctx({ board }));
    expect(r.selected).toEqual({ x: 0, z: 0 });
    expect(r.effect).toBe('reject-full');
  });

  test('已選 A 再點 B:改選 B 不落子', () => {
    const r = reduceSelection({ x: 0, z: 0 }, { type: 'point', x: 3, z: 1 }, ctx());
    expect(r.selected).toEqual({ x: 3, z: 1 });
    expect(r.effect).toBe('select');
  });
});

describe('reduceSelection — move 事件', () => {
  test('無選擇:初始化 CENTER,方向值忽略', () => {
    const r = reduceSelection(null, { type: 'move', dx: 1, dz: -1 }, ctx());
    expect(r.selected).toEqual(CENTER);
    expect(r.effect).toBe('select');
  });

  test('有選擇:位移', () => {
    const r = reduceSelection({ x: 1, z: 1 }, { type: 'move', dx: 1, dz: 0 }, ctx());
    expect(r.selected).toEqual({ x: 2, z: 1 });
    expect(r.effect).toBe('select');
  });

  test('位移超界:clamp 在 [0, SIZE-1]', () => {
    const r = reduceSelection({ x: 3, z: 0 }, { type: 'move', dx: 1, dz: -1 }, ctx());
    expect(r.selected).toEqual({ x: 3, z: 0 });
    expect(r.effect).toBe('select');
  });
});

describe('reduceSelection — confirm 事件', () => {
  test('無選擇:初始化 CENTER 不落子', () => {
    const r = reduceSelection(null, { type: 'confirm' }, ctx());
    expect(r.selected).toEqual(CENTER);
    expect(r.effect).toBe('select');
  });

  test('有選擇且柱未滿:effect drop', () => {
    const r = reduceSelection({ x: 1, z: 2 }, { type: 'confirm' }, ctx());
    expect(r.selected).toEqual({ x: 1, z: 2 });
    expect(r.effect).toBe('drop');
  });

  test('已滿柱:effect reject-full', () => {
    const board = fullColumnBoard(1, 2);
    const r = reduceSelection({ x: 1, z: 2 }, { type: 'confirm' }, ctx({ board }));
    expect(r.effect).toBe('reject-full');
  });
});

describe('reduceSelection — cancel / turnEnd', () => {
  test('cancel:清空選擇,effect clear', () => {
    const r = reduceSelection({ x: 1, z: 1 }, { type: 'cancel' }, ctx());
    expect(r.selected).toBeNull();
    expect(r.effect).toBe('clear');
  });

  test('cancel 在無選擇時:冪等,effect none', () => {
    const r = reduceSelection(null, { type: 'cancel' }, ctx());
    expect(r.selected).toBeNull();
    expect(r.effect).toBe('none');
  });

  test('turnEnd:清空選擇,effect clear', () => {
    const r = reduceSelection({ x: 2, z: 2 }, { type: 'turnEnd' }, ctx());
    expect(r.selected).toBeNull();
    expect(r.effect).toBe('clear');
  });

  test('turnEnd 在 locked 時也要清(勝負落子後 gameOver 已 true)', () => {
    const r = reduceSelection({ x: 2, z: 2 }, { type: 'turnEnd' }, ctx({ locked: true }));
    expect(r.selected).toBeNull();
    expect(r.effect).toBe('clear');
  });
});

describe('reduceSelection — locked(gameOver / NPC 回合)', () => {
  test.each([
    [{ type: 'point', x: 1, z: 1 }],
    [{ type: 'move', dx: 1, dz: 0 }],
    [{ type: 'confirm' }],
  ])('locked 時 %o:selected 不變,effect none', (event) => {
    const r = reduceSelection({ x: 0, z: 3 }, event, ctx({ locked: true }));
    expect(r.selected).toEqual({ x: 0, z: 3 });
    expect(r.effect).toBe('none');
  });
});
