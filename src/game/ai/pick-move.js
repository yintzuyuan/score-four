import { SIZE, columnHeight } from '../board.js';
import { checkWin } from '../check-win.js';
import { evaluate } from './evaluate.js';
import { findBestMove } from './minimax.js';

/**
 * @param {import('../../types.js').Board} board
 * @returns {{x: number, z: number}[]}
 */
export function legalMoves(board) {
  const moves = [];
  for (let x = 0; x < SIZE; x++)
    for (let z = 0; z < SIZE; z++) if (columnHeight(board, x, z) < SIZE) moves.push({ x, z });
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

/**
 * 找出 player 一步就能連線的著手;沒有則回傳 null。
 * @param {import('../../types.js').Board} board
 * @param {import('../../types.js').Player} player
 * @returns {{x: number, z: number} | null}
 */
export function findWinningMove(board, player) {
  for (const m of legalMoves(board)) {
    const wins = withMove(board, m.x, m.z, player, () => checkWin(board, player) !== null);
    if (wins) return m;
  }
  return null;
}

// 送子:下了之後對手蓋在正上方即獲勝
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

/**
 * NPC 著手入口。三級難度:
 * - easy(隨手):贏 > 擋 > 隨機(不做不送子與位置評分)
 * - medium(穩健):贏 > 擋 > 不送子 > evaluate 位置評分
 * - hard(深算):贏 > minimax 搜尋(見 findBestMove)
 *
 * @param {import('../../types.js').Board} board
 * @param {import('../../types.js').Player} aiPlayer
 * @param {'easy' | 'medium' | 'hard'} difficulty
 * @param {() => number} [rng] 注入亂數源,測試以固定值重現
 * @returns {{x: number, z: number} | null} 滿盤回傳 null
 */
export function pickMove(board, aiPlayer, difficulty, rng = Math.random) {
  const moves = legalMoves(board);
  if (moves.length === 0) return null;
  const win = findWinningMove(board, aiPlayer);
  if (win) return win;
  if (difficulty === 'hard') return findBestMove(board, aiPlayer, { rng });
  const opponent = aiPlayer === 1 ? 2 : 1;
  const block = findWinningMove(board, opponent);
  if (block) return block;
  if (difficulty === 'easy') return pickRandom(moves, rng);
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
