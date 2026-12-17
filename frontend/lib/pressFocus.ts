/**
 * Which was pressed last, the stage or the timeline (Animate: keys go to the panel in focus). While frames stay selected on the timeline
 * (Edit multiple frames keeps 7 of them selected), a part or object picked on the stage after them is what Delete, F5–F7 and copy /
 * paste act on, not those frames. A press anywhere else (a panel, the Control bar) leaves it as it was.
 */
let last: "stage" | "timeline" | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (event) => {
    const target = event.target as Element | null;
    if (target?.closest?.(".cb-frame-timeline, .cb-timeline")) last = "timeline";
    else if (target?.closest?.(".studio-stage-host, [data-testid=stage]")) last = "stage";
  }, true);
}
/** The stage was pressed after the timeline: keys act on what is picked there, not on the frames selected on the timeline. */
export const stagePressedLast = () => last === "stage";
