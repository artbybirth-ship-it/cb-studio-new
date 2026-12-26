import { useEffect } from "react";
import type { StageViewApi } from "@/components/StageCanvas";

/**
 * The canvas's zoom and pan, shared with the phone's two-finger gestures (canvasTouch.ts). The editor (EditorShell) offers
 * it here; on the desktop app nothing asks for it.
 */
type StageViewRef = { readonly current: StageViewApi | null };
let shared: StageViewRef | null = null;

export function useSharedStageView(ref: StageViewRef) {
  useEffect(() => {
    shared = ref;
    return () => { if (shared === ref) shared = null; };
  }, [ref]);
}

/** Two fingers are on the canvas (canvasTouch.ts): the view moves with them until they lift. */
let pinching = false;
export const setPinching = (on: boolean) => { pinching = on; };
export const isPinching = () => pinching;

export const stageView = (): StageViewApi | null => shared?.current ?? null;
