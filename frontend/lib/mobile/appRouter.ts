import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { isPhoneApp, sendToPhone } from "@/lib/mobile/bridge";

/**
 * The editor's page changes (Home, open another project). On the desktop app and in a browser this is Next's router,
 * unchanged. Inside the phone app the editor is a single static page (app/m/editor/page.mobile.tsx): Home goes back to
 * the phone app's Projects screen, and another project opens in the same page.
 */
export function useAppRouter(): { push: (href: string) => void } {
  const router = useRouter();
  return useMemo(() => ({
    push: (href: string) => {
      if (!isPhoneApp()) return router.push(href);
      const project = /^\/editor\/([^/?#]+)/.exec(href);
      if (project) {
        sendToPhone({ type: "navigate", to: "project", id: decodeURIComponent(project[1]) });
        window.location.assign(`/m/editor/?id=${project[1]}`);
        return;
      }
      sendToPhone({ type: "navigate", to: "home" });
    },
  }), [router]);
}
