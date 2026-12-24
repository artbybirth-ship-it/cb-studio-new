"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { desktopBridge, runBeforeLeave } from "@/lib/desktopFiles";
import { openDesktopProjectFile } from "@/lib/projectFile";

/**
 * Desktop app: .cb files double-clicked in Finder (or dropped on the Dock icon) open here, on any
 * page — like File › Open, straight into the editor. Mounted once, in app/layout. Does nothing in a browser.
 */
export default function DesktopFileOpener() {
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);

  useEffect(() => {
    const bridge = desktopBridge();
    if (!bridge) return;
    let busy = false;
    let again = false;
    const takeAll = async () => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        do {
          again = false;
          const files = await bridge.takeOpenFiles();
          let lastId: string | null = null;
          for (const file of files) {
            try {
              lastId = await openDesktopProjectFile(file, runBeforeLeave);
            } catch (cause) {
              setNotice({ id: Date.now(), text: cause instanceof Error ? cause.message : `Could not open ${file.name}` });
            }
          }
          if (lastId && pathRef.current !== `/editor/${lastId}`) router.push(`/editor/${lastId}`);
        } while (again);
      } finally { busy = false; }
    };
    const stop = bridge.onOpenFilesWaiting(() => { void takeAll(); });
    void takeAll();
    return stop;
  }, [router]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  return (
    <div key={notice.id} className="cb-canvas-notice error" role="alert" style={{ position: "fixed", zIndex: 10000, animationDuration: "6s" }}>
      {notice.text}
    </div>
  );
}
