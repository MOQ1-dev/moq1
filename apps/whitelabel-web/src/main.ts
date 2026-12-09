import { App } from "./app";
import { applyBrand, brandChoice, loadBrand } from "./brand";
import { detectLang, installLangMessageHook, setLang } from "./i18n";
import { installEmbedLifecycle } from "./lifecycle";
import { isEmbedded } from "./transport";
import "./style.css";

async function boot(): Promise<void> {
  const root = document.getElementById("app");
  if (!root) throw new Error("index.html has no #app element");
  // language first: `?lang=`, then the browser's languages, else English. Not written to the URL
  // until the user switches (the same rule as the front door).
  setLang(detectLang(), { persist: false });
  installLangMessageHook();
  const { brand, messages } = await loadBrand(brandChoice(location.search));
  applyBrand(brand);
  const app = new App(root, brand, messages);
  app.start();
  // Embedded: the twin host belongs to the page around us. When this page goes away, leave no
  // listeners behind on it.
  // (A page kept in the back/forward cache is not disposed; it reloads when shown again.)
  if (isEmbedded(location.search)) installEmbedLifecycle(window, () => app.dispose(), () => location.reload());
}

void boot();
