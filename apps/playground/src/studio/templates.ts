// The studio's templates: one folder per template in apps/templates/<id>/ with a template.json (what
// the studio needs: words in four languages, modules, background, sample recordings per device) and
// a brand.json (the white-label brand file: name, colours, theme, corners, font, features). Both are
// bundled into the studio chunk at build time; nothing is fetched.
//
// "starter" is not a folder: it is the studio's own blank layout (the defaults of state.ts).

export type TemplateLang = "en" | "pt-BR" | "es" | "fr";
type Words = Record<TemplateLang, string>;

export interface Sample {
  recording: string;
  speed: number;
}

export interface TemplateDef {
  id: string;
  title: Words;
  summary: Words;
  appName: Words;
  modules: string[];
  keyWidgets: string[];
  background: string;
  devices: string[];
  samples: Record<string, Sample>;
  minors: boolean;
  brand: {
    name: string;
    colors?: { primary?: string; accent?: string };
    theme?: string;
    corners?: string;
    font?: string;
    features?: string[];
    workout?: { maxHr?: number };
  };
}

/** The picker's order. A test checks that every folder is listed and every listed id has a folder. */
export const TEMPLATE_ORDER = ["personal", "gym", "school", "family", "sleep", "team", "calm", "research"] as const;

const TEMPLATE_FILES = import.meta.glob("../../../templates/*/template.json", { eager: true, import: "default" });
const BRAND_FILES = import.meta.glob("../../../templates/*/brand.json", { eager: true, import: "default" });

function folderOf(path: string): string {
  return path.split("/").slice(-2, -1)[0] ?? "";
}

function load(): Map<string, TemplateDef> {
  const brands = new Map(Object.entries(BRAND_FILES).map(([p, b]) => [folderOf(p), b as TemplateDef["brand"]]));
  const out = new Map<string, TemplateDef>();
  for (const [path, raw] of Object.entries(TEMPLATE_FILES)) {
    const id = folderOf(path);
    const brand = brands.get(id);
    if (!brand) continue;
    out.set(id, { ...(raw as Omit<TemplateDef, "brand">), brand });
  }
  return out;
}

export const TEMPLATE_DEFS: ReadonlyMap<string, TemplateDef> = load();

export function templateDef(id: string): TemplateDef | undefined {
  return TEMPLATE_DEFS.get(id);
}

/** A brand colour as the studio keeps it: six lower-case hex digits, or null. */
export function hex6(value: string | undefined): string | null {
  const v = (value ?? "").replace(/^#/, "").toLowerCase();
  return /^[0-9a-f]{6}$/.test(v) ? v : null;
}
