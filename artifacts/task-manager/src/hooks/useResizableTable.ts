import { useState, useCallback, useRef } from "react";

const MIN_COL_PX = 60;

export function useResizableTable(initialWidths: number[]) {
  const widthsRef = useRef<number[]>([...initialWidths]);
  const [widths, setWidths] = useState<number[]>([...initialWidths]);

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

  return { widths, startResize };
}
