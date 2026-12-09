// Records what a page does that the hosted app promises never to do: ask another origin for
// anything, open a socket, or break the Content-Security-Policy of site/_headers.

import type { Page } from "@playwright/test";

export interface Watch {
  /** Origins of every request (data: and blob: URLs are not network requests and are left out). */
  origins(): string[];
  /** Paths that start with /twin: the Python twin's proxy does not exist on the hosted app. */
  twinPaths(): string[];
  sockets(): string[];
  /** Console messages that are Content-Security-Policy violations. */
  violations(): string[];
  /** Page errors (uncaught exceptions). */
  errors(): string[];
}

export function watch(page: Page): Watch {
  const origins = new Set<string>();
  const twinPaths: string[] = [];
  const sockets: string[] = [];
  const violations: string[] = [];
  const errors: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return;
    origins.add(url.origin);
    if (url.pathname.startsWith("/twin")) twinPaths.push(url.pathname);
  });
  page.on("websocket", (ws) => sockets.push(ws.url()));
  page.on("console", (message) => {
    if (/content security policy|violates the following|refused to/i.test(message.text())) violations.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return {
    origins: () => [...origins],
    twinPaths: () => twinPaths,
    sockets: () => sockets,
    violations: () => violations,
    errors: () => errors,
  };
}
