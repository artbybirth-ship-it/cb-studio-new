"use client";

/**
 * Edit on a library pose card (Character Pose editor): the pencil shown when the pointer is over the card, and the right-click menu
 * with "Edit pose…". Used by the home Libraries › Characters browser (AssetPanel) and the selected character's panel (CharacterEditPanel).
 * The pencil sits inside the card's thumbnail; its click never reaches the card (which would place the character on the canvas).
 */
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

export function PoseEditPencil({ label, onEdit }: { label: string; onEdit: () => void }) {
  return <CardIcon label={`Edit ${label}`} title="Edit pose" onPress={onEdit}><path d="M10.6 2.6l2.8 2.8M2.5 13.5l.7-3.3 7.9-7.9a1.4 1.4 0 0 1 2 0l.6.6a1.4 1.4 0 0 1 0 2l-7.9 7.9z" /></CardIcon>;
}
/** Change thumbnail on a character's own card, next to the pencil (MasterThumbnailDialog). */
export function MasterThumbIcon({ label, onEdit }: { label: string; onEdit: () => void }) {
  return <CardIcon label={`Change thumbnail of ${label}`} title="Change thumbnail" className="cb-master-edit" onPress={onEdit}><path d="M2.2 3h11.6v10H2.2zM2.4 11.4l3.3-3.6 2.6 2.7 1.9-1.9 3.4 3.3M10.6 5.9v.1" /></CardIcon>;
}

function CardIcon({ label, title, className = "", onPress, children }: { label: string; title: string; className?: string; onPress: () => void; children: ReactNode }) {
  return (
    <span className={`cb-pose-edit ${className}`} role="button" tabIndex={0} aria-label={label} title={title}
      draggable={false}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
      onClick={(event) => { event.stopPropagation(); event.preventDefault(); onPress(); }}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.stopPropagation(); event.preventDefault(); onPress(); } }}>
      <svg viewBox="0 0 16 16" aria-hidden="true">{children}</svg>
    </span>
  );
}

/** The right-click menu: `open` on a card's contextmenu, `menu` rendered once by the panel. A character's own card (`own`) also gets
 *  "Change thumbnail…" (onThumbnail). */
export function usePoseEditMenu(onEdit: ((characterId: string, actionId: string) => void) | undefined, onThumbnail?: (characterId: string) => void): {
  open: (event: MouseEvent, characterId: string, actionId: string, own?: boolean) => void;
  menu: ReactNode;
} {
  const [at, setAt] = useState<{ x: number; y: number; characterId: string; actionId: string; own?: boolean } | null>(null);
  useEffect(() => {
    if (!at) return;
    const shut = () => setAt(null);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") shut(); };
    window.addEventListener("pointerdown", shut);
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", shut, { passive: true });
    window.addEventListener("blur", shut);
    return () => { window.removeEventListener("pointerdown", shut); window.removeEventListener("keydown", onKey); window.removeEventListener("wheel", shut); window.removeEventListener("blur", shut); };
  }, [at]);
  return {
    open: (event, characterId, actionId, own) => { event.preventDefault(); event.stopPropagation(); setAt({ x: event.clientX, y: event.clientY, characterId, actionId, own }); },
    menu: at && onEdit ? (
      <div className="cb-frame-menu cb-symbol-menu" role="menu" style={{ left: at.x, top: at.y }} onPointerDown={(event) => event.stopPropagation()}>
        <button type="button" role="menuitem" autoFocus onClick={() => { const chosen = at; setAt(null); onEdit(chosen.characterId, chosen.actionId); }}>Edit pose…</button>
        {at.own && onThumbnail && <button type="button" role="menuitem" onClick={() => { const chosen = at; setAt(null); onThumbnail(chosen.characterId); }}>Change thumbnail…</button>}
      </div>
    ) : null,
  };
}
