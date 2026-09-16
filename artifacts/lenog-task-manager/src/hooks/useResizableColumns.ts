import { useState, useCallback, useRef, useLayoutEffect } from "react";

const MIN_COL_PX = 60;

interface ResizableColumnsOptions {
  /**
   * Column indices that should use `minmax(Xpx, 1fr)` — they expand equally
   * to fill available space.  All other columns get a fixed `px` width.
   * When provided, `fillLast` is ignored.
   */
  flexibleIndices?: number[];
  /**
   * When true (default), the last column uses `1fr` to absorb remaining space.
   * Set to false when `flexibleIndices` already handles expansion.
   */
  fillLast?: boolean;
}

export function useResizableColumns(
  frWeights: number[],
  options: ResizableColumnsOptions = {},
) {
  const { flexibleIndices, fillLast = true } = options;
  const containerRef = useRef<HTMLDivElement>(null);
  const widthsRef = useRef<number[]>(frWeights.map(w => w * 120));
  const [widths, setWidths] = useState<number[]>(() => frWeights.map(w => w * 120));

  useLayoutEffect(() => {
    if (!containerRef.current) return;
    const n = frWeights.length;
    const containerPx = containerRef.current.offsetWidth;
    const trackSpace = containerPx - 40 - (n - 1) * 16;
    const totalFr = frWeights.reduce((s, w) => s + w, 0);
    const pxPerFr = trackSpace / totalFr;
    const computed = frWeights.map(w => Math.max(MIN_COL_PX, Math.round(w * pxPerFr)));
    widthsRef.current = computed;
    setWidths(computed);
  }, []);

  const startResize = useCallback((index: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = widthsRef.current[index];

    const onMouseMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      const next = [...widthsRef.current];
      next[index] = Math.max(MIN_COL_PX, startWidth + delta);
      widthsRef.current = next;
      setWidths([...next]);
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, []);

  const flexSet = new Set(flexibleIndices ?? []);

  let gridTemplate: string;
  if (flexSet.size > 0) {
    // Specified columns expand equally; all others are fixed px
    gridTemplate = widths
      .map((w, i) => flexSet.has(i) ? `minmax(${w}px, 1fr)` : `${w}px`)
      .join(" ");
  } else {
    // Default: last column absorbs remaining space
    gridTemplate = [
      ...widths.slice(0, fillLast ? -1 : widths.length).map(w => `${w}px`),
      ...(fillLast ? ["1fr"] : []),
    ].join(" ");
  }

  return { gridTemplate, startResize, containerRef };
}
