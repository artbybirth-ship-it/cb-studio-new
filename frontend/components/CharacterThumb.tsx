"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useCharacterLibrary } from "@/lib/characterLibrary";
import { colourKeyOf, drawnThumbOf, savedThumbOf } from "@/lib/poseThumbs";

/**
 * Library thumbnail for a character pose. In order:
 * 1. the pose's saved picture (action.poseThumb), a plain image;
 * 2. none yet: once the card is on screen, the pose drawn natively from the character's .fla (lib/poseThumbs.ts, one file read for all
 *    its poses), which is then saved for next time;
 * 3. it cannot be drawn: the live HTML5 player, as before. Players load one at a time (each reads the character's whole export script),
 *    and the frame is sized to the pose's own proportions so the character is never stretched or squashed.
 */
export default function CharacterThumb({ thumbUrl, label }: { thumbUrl?: string; label: string }) {
  const { actions, characters } = useCharacterLibrary();
  const action = useMemo(() => (thumbUrl ? actions.find((item) => item.thumbUrl === thumbUrl) : undefined), [actions, thumbUrl]);
  const character = useMemo(() => (action ? characters.find((item) => item.actions.includes(action)) : undefined), [action, characters]);
  const rules = character?.colorReplacements;
  const htmlPreview = Boolean(thumbUrl) && (/\.html(?:\?|$)/i.test(thumbUrl!) || thumbUrl!.includes("cbPreview=1"));
  // A saved picture whose file is gone is drawn again.
  const [broken, setBroken] = useState<string | null>(null);
  const savedUrl = action && htmlPreview ? savedThumbOf(action, rules) : null;
  const saved = savedUrl && savedUrl !== broken ? savedUrl : null;
  const drawKey = action ? `${action.id}|${action.assetUrl}|${colourKeyOf(rules)}` : thumbUrl || "";

  // Drawn once the card is on screen (an All characters list holds every character's poses).
  const [visible, setVisible] = useState(false);
  const observer = useRef<IntersectionObserver | null>(null);
  const watch = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); io.disconnect(); }
    }, { rootMargin: "200px" });
    io.observe(element);
    observer.current = io;
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);

  const [drawn, setDrawn] = useState<{ key: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!visible || saved || !htmlPreview) return;
    if (!action) { setDrawn({ key: drawKey, url: null }); return; }
    let alive = true;
    void drawnThumbOf(action, character).then((url) => { if (alive) setDrawn({ key: drawKey, url }); });
    return () => { alive = false; };
  }, [visible, saved, htmlPreview, drawKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!thumbUrl) return <i>CB</i>;
  if (!htmlPreview) return <img src={thumbUrl} alt={label} className="cb-thumb-fit-image" />;
  if (saved) return <img src={saved} alt={label} className="cb-thumb-fit-image" draggable={false} onError={() => setBroken(saved)} />;
  const result = drawn?.key === drawKey ? drawn : null;
  if (!result) return <i ref={watch} className="cb-thumb-wait" aria-hidden="true" />;
  if (result.url) return <img src={result.url} alt={label} className="cb-thumb-fit-image" draggable={false} />;

  const colorParam = rules?.length ? `cbColors=${encodeURIComponent(JSON.stringify(rules.map(({ from, to, target, scope, match }) => ({ from, to, target, scope, match }))))}` : "";
  const aspect = action && action.sourceWidth > 0 && action.sourceHeight > 0 ? action.sourceWidth / action.sourceHeight : 0.75;
  return <PlayerThumb src={colorParam ? `${thumbUrl}${thumbUrl.includes("?") ? "&" : "?"}${colorParam}` : thumbUrl} label={label} aspect={aspect} />;
}

// ---------- the live player (fallback): one loading at a time
let loading = false;
const waiting: Array<() => void> = [];
function takeTurn(): Promise<() => void> {
  return new Promise((resolve) => {
    const start = () => {
      loading = true;
      let done = false;
      resolve(() => { if (done) return; done = true; loading = false; waiting.shift()?.(); });
    };
    if (!loading) start(); else waiting.push(start);
  });
}

function PlayerThumb({ src, label, aspect }: { src: string; label: string; aspect: number }) {
  const [ready, setReady] = useState(false);
  const release = useRef<(() => void) | null>(null);
  useEffect(() => {
    let alive = true, timer = 0;
    void takeTurn().then((done) => {
      if (!alive) { done(); return; }
      release.current = done;
      setReady(true);
      timer = window.setTimeout(done, 10000); // a player that never says it loaded does not hold the others up
    });
    return () => { alive = false; window.clearTimeout(timer); release.current?.(); release.current = null; };
  }, [src]);
  if (!ready) return <i className="cb-thumb-wait" aria-hidden="true" />;
  return (
    <iframe
      src={src}
      title={`${label} preview`}
      tabIndex={-1}
      aria-hidden="true"
      scrolling="no"
      className="cb-thumb-fit"
      // Its pictures load after the page itself: the next player waits a moment more.
      onLoad={() => { const done = release.current; release.current = null; if (done) window.setTimeout(done, 300); }}
      style={{ ["--cb-thumb-ar" as string]: String(aspect) } as CSSProperties}
    />
  );
}
