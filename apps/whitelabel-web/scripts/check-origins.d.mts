export const TEXT_EXTENSIONS: string[];
export const ALLOWED: { why: string; test: (host: string, url: string) => boolean }[];
export function hostOf(url: string): string | null;
export function badUrls(text: string): string[];
export function scanDir(dir: string): { scanned: number; violations: { file: string; url: string }[] };
