import { applyCanvasInteraction } from "./teaching-canvas-core";
import type { ComposableTeachingCanvas } from "./api-types";

export function updateTeachingCanvas(
  canvas: ComposableTeachingCanvas,
  componentId: string,
  value: number,
): ComposableTeachingCanvas | null {
  return applyCanvasInteraction(canvas, componentId, value);
}
