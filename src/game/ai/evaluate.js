import { WIN_LINES } from '../win-lines.js';

export const WIN_SCORE = 100000;

// 權重遞增:接近連線的子指數增值;雙威脅(兩條活三)靠加法自然浮現(64+64)
const LINE_WEIGHT = [0, 1, 8, 64, WIN_SCORE];

/**
 * 盤面評分:走訪 76 條勝利線,只有單方棋子的線依子數給分,混色死線 0 分。
 * 正分 = player 優勢。中等難度拿它排序候選、困難難度當葉節點估值。
 *
 * @param {import('../../types.js').Board} board
 * @param {import('../../types.js').Player} player
 * @returns {number}
 */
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
