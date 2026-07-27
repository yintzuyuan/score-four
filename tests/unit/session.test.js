import { describe, test, expect } from 'vitest';
import { createSession } from '../../src/game/session.js';

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
  };
}

const KEY = 'score-four:session';

describe('createSession — 預設與載入', () => {
  test('無 storage:預設 pvp / medium / 先手 / humanTurn', () => {
    const s = createSession();
    expect(s.getState()).toEqual({
      mode: 'pvp',
      difficulty: 'medium',
      humanPlayer: 1,
      phase: 'humanTurn',
    });
  });

  test('從 storage 載入偏好', () => {
    const storage = fakeStorage({
      [KEY]: JSON.stringify({ mode: 'ai', difficulty: 'hard', humanPlayer: 2 }),
    });
    const s = createSession({ storage });
    const state = s.getState();
    expect(state.mode).toBe('ai');
    expect(state.difficulty).toBe('hard');
    expect(state.humanPlayer).toBe(2);
    expect(state.phase).toBe('humanTurn');
  });

  test('壞 JSON / 非法值 fallback 預設', () => {
    const bad = createSession({ storage: fakeStorage({ [KEY]: '{not json' }) });
    expect(bad.getState().mode).toBe('pvp');
    const invalid = createSession({
      storage: fakeStorage({
        [KEY]: JSON.stringify({ mode: 'zerg', difficulty: 9, humanPlayer: 3 }),
      }),
    });
    expect(invalid.getState()).toMatchObject({ mode: 'pvp', difficulty: 'medium', humanPlayer: 1 });
  });
});

describe('createSession — setter 驗證與持久化', () => {
  test('合法 setter 生效並持久化(phase 不持久化)', () => {
    const storage = fakeStorage();
    const s = createSession({ storage });
    s.setMode('ai');
    s.setDifficulty('easy');
    s.setHumanPlayer(2);
    s.setPhase('aiThinking');
    expect(s.getState()).toEqual({
      mode: 'ai',
      difficulty: 'easy',
      humanPlayer: 2,
      phase: 'aiThinking',
    });
    expect(JSON.parse(storage.data[KEY])).toEqual({
      mode: 'ai',
      difficulty: 'easy',
      humanPlayer: 2,
    });
  });

  test('非法值 throw', () => {
    const s = createSession();
    expect(() => s.setMode('x')).toThrow();
    expect(() => s.setDifficulty('extreme')).toThrow();
    expect(() => s.setHumanPlayer(0)).toThrow();
    expect(() => s.setPhase('waiting')).toThrow();
  });

  test('storage 為 null 不 throw(私密模式)', () => {
    const s = createSession({ storage: null });
    expect(() => s.setMode('ai')).not.toThrow();
  });
});

describe('createSession — observer 通知', () => {
  test('多 subscriber 都收到、unsubscribe 後不再收', () => {
    const s = createSession();
    const seenA = [];
    const seenB = [];
    const offA = s.subscribe((st) => seenA.push(st.mode));
    s.subscribe((st) => seenB.push(st.mode));
    s.setMode('ai');
    expect(seenA).toEqual(['ai']);
    expect(seenB).toEqual(['ai']);
    offA();
    s.setMode('pvp');
    expect(seenA).toEqual(['ai']);
    expect(seenB).toEqual(['ai', 'pvp']);
  });
});

describe('createSession — aiPlayer / isAiTurn', () => {
  test('aiPlayer 為 humanPlayer 對手', () => {
    const s = createSession();
    expect(s.aiPlayer()).toBe(2);
    s.setHumanPlayer(2);
    expect(s.aiPlayer()).toBe(1);
  });

  test('isAiTurn:mode=ai 且輪到 aiPlayer 才 true', () => {
    const s = createSession();
    expect(s.isAiTurn(2)).toBe(false); // pvp
    s.setMode('ai');
    expect(s.isAiTurn(2)).toBe(true);
    expect(s.isAiTurn(1)).toBe(false);
    s.setHumanPlayer(2);
    expect(s.isAiTurn(1)).toBe(true);
  });
});
