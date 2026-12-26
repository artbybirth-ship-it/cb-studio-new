/** The sizes and frame rates a new project can have (New project screen). */

export type AspectId = '16:9' | '9:16';
export type ResolutionId = '720p' | '1080p';

export const ASPECTS: { id: AspectId; label: string; hint: string }[] = [
  { id: '16:9', label: 'Landscape', hint: 'YouTube, TV' },
  { id: '9:16', label: 'Vertical', hint: 'Reels, Shorts, Status' },
];

/** The short side of the picture, in pixels. */
export const RESOLUTIONS: { id: ResolutionId; label: string; shortSide: number }[] = [
  { id: '720p', label: '720p', shortSide: 720 },
  { id: '1080p', label: '1080p', shortSide: 1080 },
];

/** Characters' actions are made at 30 fps (frontend/lib/frameRate.ts DEFAULT_FPS). */
export const FPS_OPTIONS = [12, 24, 30] as const;

export const DEFAULTS = { aspect: '16:9' as AspectId, resolution: '1080p' as ResolutionId, fps: 30 };

export function projectSize(aspect: AspectId, resolution: ResolutionId): { width: number; height: number } {
  const short = RESOLUTIONS.find((item) => item.id === resolution)?.shortSide ?? 1080;
  const long = Math.round((short * 16) / 9);
  return aspect === '16:9' ? { width: long, height: short } : { width: short, height: long };
}

/** "16:9 · 1080p · 30 fps" for a project's width, height and frame rate. */
export function describeFormat(width: number, height: number, fps: number): string {
  const aspect = width >= height ? '16:9' : '9:16';
  return `${aspect} · ${Math.min(width, height)}p · ${fps} fps`;
}
