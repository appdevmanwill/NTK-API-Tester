/**
 * Service-worker registration with a safe update flow.
 *
 * When a redeploy ships a new worker:
 *   - the page shows a small "Update available — Reload" prompt;
 *   - clicking it asks the waiting worker to SKIP_WAITING and reloads ONCE
 *     when the controller changes (guarded so a second controllerchange
 *     within the same page life can never loop);
 *   - nothing reloads automatically — no reload loops, ever.
 * The registration is also re-checked on window focus so a tab left open
 * across a deploy still learns about the update.
 */
export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;

  let reloading = false;
  let promptEl: HTMLElement | null = null;

  function showUpdatePrompt(registration: ServiceWorkerRegistration): void {
    if (promptEl) return; // one prompt at a time
    promptEl = document.createElement("div");
    promptEl.setAttribute("role", "status");
    promptEl.style.cssText =
      "position:fixed;bottom:1rem;right:1rem;z-index:200;display:flex;gap:0.75rem;align-items:center;" +
      "background:#111827;color:#fff;padding:0.75rem 1rem;border-radius:0.75rem;box-shadow:0 10px 30px rgba(0,0,0,.35);" +
      "font:13px/1.4 system-ui,sans-serif;";
    const text = document.createElement("span");
    text.textContent = "A new version of NTK API Tester is available.";
    const button = document.createElement("button");
    button.textContent = "Reload";
    button.style.cssText =
      "background:#2563eb;color:#fff;border:0;border-radius:0.5rem;padding:0.4rem 0.9rem;font-weight:600;cursor:pointer;";
    button.addEventListener("click", () => {
      const waiting = registration.waiting;
      if (waiting) {
        waiting.postMessage({ type: "SKIP_WAITING" });
      } else {
        // No waiting worker (already active) — a plain reload refreshes assets.
        window.location.reload();
      }
    });
    promptEl.append(text, button);
    document.body.append(promptEl);

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        // A worker from a previous deploy is already waiting -> prompt now.
        if (registration.waiting && navigator.serviceWorker.controller) {
          showUpdatePrompt(registration);
        }
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed"
              && registration.waiting
              && navigator.serviceWorker.controller) {
              showUpdatePrompt(registration);
            }
          });
        });
        // Re-check after focus/visibility so long-lived tabs notice deploys.
        const checkForUpdate = () => registration.update().catch(() => undefined);
        window.addEventListener("focus", checkForUpdate);
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") checkForUpdate();
        });
      })
      .catch(() => {
        // Service worker registration failed - app still works.
      });
  });
}
