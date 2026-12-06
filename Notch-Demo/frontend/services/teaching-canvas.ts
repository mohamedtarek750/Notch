import { applyCanvasInteraction } from "../../../engine/src/teaching-canvas";
import type { ComposableTeachingCanvas } from "./api-types";

export function updateTeachingCanvas(
  canvas: ComposableTeachingCanvas,
  componentId: string,
  value: number,
): ComposableTeachingCanvas | null {
  return applyCanvasInteraction(canvas, componentId, value);
}
