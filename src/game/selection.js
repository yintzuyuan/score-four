import { SIZE, columnHeight } from './board.js';

export const CENTER = { x: 1, z: 1 };

/**
 * 選擇狀態機:鍵盤/滑鼠/觸控共用的兩步驟「選取 → 確認」reducer。
 * 落子入口唯一收斂在 effect 'drop';輸入鎖定(gameOver / NPC 回合)收斂在 ctx.locked。
 *
 * @param {{x: number, z: number} | null} selected 當前選擇
 * @param {{type: 'point'|'move'|'confirm'|'cancel'|'turnEnd', x?: number, z?: number, dx?: number, dz?: number}} event
 * @param {{board: import('../types.js').Board, locked: boolean}} ctx
 * @returns {{selected: {x: number, z: number} | null, effect: 'select'|'drop'|'reject-full'|'clear'|'none'}}
 */
export function reduceSelection(selected, event, ctx) {
  if (event.type === 'turnEnd') return { selected: null, effect: 'clear' };
  if (ctx.locked) return { selected, effect: 'none' };
  switch (event.type) {
    case 'point': {
      if (columnHeight(ctx.board, event.x, event.z) >= SIZE)
        return { selected, effect: 'reject-full' };
      if (selected && selected.x === event.x && selected.z === event.z)
        return { selected, effect: 'drop' };
      return { selected: { x: event.x, z: event.z }, effect: 'select' };
    }
    case 'move': {
      if (!selected) return { selected: { ...CENTER }, effect: 'select' };
      const x = Math.max(0, Math.min(SIZE - 1, selected.x + event.dx));
      const z = Math.max(0, Math.min(SIZE - 1, selected.z + event.dz));
      return { selected: { x, z }, effect: 'select' };
    }
    case 'confirm': {
      if (!selected) return { selected: { ...CENTER }, effect: 'select' };
      if (columnHeight(ctx.board, selected.x, selected.z) >= SIZE)
        return { selected, effect: 'reject-full' };
      return { selected, effect: 'drop' };
    }
    case 'cancel':
      return { selected: null, effect: selected ? 'clear' : 'none' };
    default:
      return { selected, effect: 'none' };
  }
}
