import { SIZE, columnHeight, isBoardFull } from '../board.js';
import { checkWin } from '../check-win.js';
import { evaluate, WIN_SCORE } from './evaluate.js';

const TIMEOUT = Symbol('timeout');

// 中央優先排序:中央柱參與較多勝利線,先搜提升 alpha-beta 剪枝效率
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
  // 上一手是 opp 下的:加 depth 讓「越快分出勝負」的路徑分數越極端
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

/**
 * 困難級搜尋:negamax + alpha-beta 剪枝 + 迭代加深,時間預算制。
 * 超時時採用最後一輪完整搜完的結果;同分手以 rng 挑選。
 * board 於搜尋期間就地修改、結束前完整還原。
 *
 * @param {import('../../types.js').Board} board
 * @param {import('../../types.js').Player} aiPlayer
 * @param {{timeBudgetMs?: number, maxDepth?: number, rng?: () => number, now?: () => number}} [options]
 * @returns {{x: number, z: number}}
 */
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
          score = -negamax(
            board,
            opponentOf(aiPlayer),
            depth - 1,
            -Infinity,
            Infinity,
            deadline,
            now
          );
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
  const pool = bestMoves ?? [ORDERED_CELLS.find(({ x, z }) => columnHeight(board, x, z) < SIZE)];
  return pool[Math.floor(rng() * pool.length)];
}
