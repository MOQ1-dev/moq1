import { describe, expect, it, vi } from "vitest";
import { installEmbedLifecycle, type PageEvents } from "../src/lifecycle";

function page() {
  const listeners: Record<string, ((e: { persisted: boolean }) => void)[]> = {};
  const win: PageEvents = { addEventListener: (type, fn) => void (listeners[type] ??= []).push(fn) };
  const fire = (type: string, persisted: boolean) => listeners[type]?.forEach((fn) => fn({ persisted }));
  return { win, fire };
}

describe("embedded page lifecycle", () => {
  it("disposes on a real unload", () => {
    const { win, fire } = page();
    const dispose = vi.fn();
    const reload = vi.fn();
    installEmbedLifecycle(win, dispose, reload);
    fire("pagehide", false);
    expect(dispose).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });

  it("keeps a page that enters the back/forward cache and reloads it when it is shown again", () => {
    const { win, fire } = page();
    const dispose = vi.fn();
    const reload = vi.fn();
    installEmbedLifecycle(win, dispose, reload);
    fire("pagehide", true);
    expect(dispose).not.toHaveBeenCalled();
    fire("pageshow", false); // a normal load is not a restore
    expect(reload).not.toHaveBeenCalled();
    fire("pageshow", true);
    expect(reload).toHaveBeenCalledOnce();
  });
});
