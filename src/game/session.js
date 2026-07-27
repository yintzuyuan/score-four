const STORAGE_KEY = 'score-four:session';
const MODES = ['pvp', 'ai'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const PHASES = ['humanTurn', 'aiThinking', 'over'];

/**
 * 對戰 session store:模式 / 難度 / 先後手 / 回合 phase。
 * 職責三步:驗證 → 持久化(偏好進 storage,phase 不持久化)→ 通知 observers。
 * UI 只呼叫 setter 與訂閱,不直接讀寫 storage。
 *
 * @param {{storage?: Pick<Storage, 'getItem' | 'setItem'> | null}} [options]
 */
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
      /* 私密模式等:略過持久化 */
    }
  }
  function commit(patch, { persisted }) {
    Object.assign(state, patch);
    if (persisted) persist();
    for (const fn of [...observers]) fn(getState());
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
