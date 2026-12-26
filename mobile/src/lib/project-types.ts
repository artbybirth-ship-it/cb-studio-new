/**
 * A project as the editor reads and writes it: the same shape as the desktop app's Project and Scene
 * (frontend/types/index.ts), so the editor can open a phone project as it is (docs/APP_PLAN.md, Part A, Step 3).
 * The phone app never looks inside editor_data: only the editor changes it.
 */
export type EditorData = {
  background: string;
  backgroundImage?: string | null;
  objects: unknown[];
  [key: string]: unknown;
};

export type Scene = {
  id: string;
  project: string;
  name: string;
  order: number;
  duration_seconds: number;
  editor_data: EditorData;
  created_at: string;
  updated_at: string;
};

export type Project = {
  id: string;
  title: string;
  width: number;
  height: number;
  fps: number;
  status: 'draft' | 'rendering' | 'complete';
  thumbnail_url: string;
  scenes: Scene[];
  created_at: string;
  updated_at: string;
};

/** What the Projects grid shows: one row of the project index (src/lib/project-store.ts). */
export type ProjectSummary = Pick<Project, 'id' | 'title' | 'width' | 'height' | 'fps' | 'thumbnail_url' | 'created_at' | 'updated_at'>;
