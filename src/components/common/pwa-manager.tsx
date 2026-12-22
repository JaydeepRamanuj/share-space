"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { serviceWorkerUrl } from "@/lib/pwa";

const UPDATE_TOAST_ID = "sw-update";

/**
 * Registers the service worker (production builds only) and shows "A new version is
 * available" when an updated worker is waiting (docs/specs/12-v2-improvements.md §Phase 15).
 * Renders nothing.
 */
export function PwaManager() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    let reloading = false;
    let registration: ServiceWorkerRegistration | null = null;

    const offerUpdate = (worker: ServiceWorker) => {
      toast("A new version is available", {
        id: UPDATE_TOAST_ID,
        duration: Infinity,
        action: {
          label: "Reload",
          onClick: () => {
            // Reload once the new worker has taken control (controllerchange below).
            sw.addEventListener("controllerchange", () => {
              if (reloading) return;
              reloading = true;
              window.location.reload();
            });
            worker.postMessage({ type: "SKIP_WAITING" });
          },
        },
      });
    };

    const watch = (reg: ServiceWorkerRegistration) => {
      // An update only counts when a worker already controls this page (not the first install).
      if (reg.waiting && sw.controller) offerUpdate(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const installing = reg.installing;
        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed" && sw.controller) offerUpdate(installing);
        });
      });
    };

    sw.register(serviceWorkerUrl(process.env.NEXT_PUBLIC_APP_VERSION), { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        registration = reg;
        watch(reg);
      })
      .catch(() => {
        // No worker (private mode, blocked): the site works the same without it.
      });

    // Check for a new deploy when the app comes back to the foreground.
    const onVisible = () => {
      if (document.visibilityState === "visible") registration?.update().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  return null;
}
