/**
 * Виртуализация длинных таблиц (фаза 10): расчёт окна отображаемых строк
 * по позиции прокрутки. Чистая функция, используется в таблицах помещений и каталогов.
 */

export interface VirtualWindowOptions {
  count: number;
  rowHeight: number;
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
  /** Если строк не больше этого числа — виртуализация не применяется. */
  maxRows?: number;
}

export interface VirtualWindow {
  start: number;
  end: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  virtualized: boolean;
}

export function computeVirtualWindow(opts: VirtualWindowOptions): VirtualWindow {
  const count = Math.max(0, Math.floor(opts.count));
  const rowHeight = Math.max(1, opts.rowHeight);
  const overscan = Math.max(0, Math.floor(opts.overscan ?? 5));
  const threshold = Math.max(1, Math.floor(opts.maxRows ?? 120));
  if (count <= threshold) {
    return { start: 0, end: count, topSpacerHeight: 0, bottomSpacerHeight: 0, virtualized: false };
  }
  const viewportHeight = Math.max(rowHeight, opts.viewportHeight);
  const firstVisible = Math.floor(Math.max(0, opts.scrollTop) / rowHeight);
  const visibleRows = Math.ceil(viewportHeight / rowHeight);
  const start = Math.max(0, Math.min(count, firstVisible - overscan));
  const end = Math.max(start, Math.min(count, firstVisible + visibleRows + overscan));
  return {
    start,
    end,
    topSpacerHeight: start * rowHeight,
    bottomSpacerHeight: Math.max(0, (count - end) * rowHeight),
    virtualized: true,
  };
}
