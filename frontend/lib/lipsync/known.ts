// The mouth drawings matched for a placed character: on it, and remembered from its earlier uses.
import { loadMemory } from "@/lib/memory";
import { resolvePoseSource } from "@/lib/native/resolve";
import type { EditorObject } from "@/types";
import type { LipSync, MouthChart } from "./mouth";

export async function lipSyncOf(character: EditorObject): Promise<LipSync> {
  const lip = character.lipSync || { charts: {}, keys: [] };
  const [source, memory] = await Promise.all([character.assetUrl ? resolvePoseSource(character.assetUrl).catch(() => null) : null, loadMemory()]);
  const key = source?.flaUrl.split("?")[0] || "", kept = (memory.mouths?.[key] || {}) as Record<string, MouthChart>, own = memory.mouthSounds?.[key] || [];
  const charts: Record<string, MouthChart> = { ...kept };
  for (const [symbol, one] of Object.entries(lip.charts)) charts[symbol] = { ...kept[symbol], ...one };
  return { ...lip, charts, own: [...own, ...(lip.own || []).filter((one) => !own.some((had) => had.id === one.id))] };
}
/** Some mouth drawings are matched to sounds. */
export const hasMouths = (lip: LipSync) => Object.values(lip.charts).some((chart) => Object.keys(chart).length > 0);
