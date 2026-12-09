// What an embedded app does when its page goes away. The twin host belongs to the page around us,
// so a real unload must leave no listeners on it. A page that only enters the back/forward cache
// (`persisted`) may come back: it is kept as it is, and when it is shown again it reloads, which
// reconnects to the parent's host from a clean start.

export interface PageEvents {
  addEventListener(type: "pagehide" | "pageshow", listener: (event: { persisted: boolean }) => void): void;
}

export function installEmbedLifecycle(win: PageEvents, dispose: () => void, reload: () => void): void {
  win.addEventListener("pagehide", (event) => {
    if (!event.persisted) dispose();
  });
  win.addEventListener("pageshow", (event) => {
    if (event.persisted) reload();
  });
}
