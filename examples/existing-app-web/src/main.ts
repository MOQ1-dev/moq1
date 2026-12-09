import { currentUser, signIn, signOut } from "./auth";
import { disposeBand, mountBandPanel } from "./band/panel";
import { addWorkout, removeWorkout, totalMinutes, workoutsOf, type Kind, type Workout } from "./model";

const app = document.getElementById("app") as HTMLElement;
const KINDS: Kind[] = ["walk", "run", "ride", "gym"];

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** " &middot; avg 128 bpm (simulated)" for a workout recorded with a band, "" otherwise. */
function bandNote(w: Workout): string {
  if (!w.band) return "";
  const sim = w.band.source === "twin" ? " (simulated)" : "";
  return w.band.avgBpm === null
    ? ` &middot; no heart-rate reading${sim}`
    : ` &middot; avg ${w.band.avgBpm} bpm${sim}`;
}

function renderLogin(): void {
  app.innerHTML = `
    <h1>my activity</h1>
    <p class="muted">sign in with any username (kept only in this browser).</p>
    <form id="login">
      <input name="username" placeholder="username" required autofocus />
      <button>sign in</button>
    </form>`;
  app.querySelector("form")?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const name = String(new FormData(ev.target as HTMLFormElement).get("username") ?? "").trim();
    if (name) {
      signIn(name);
      render();
    }
  });
}

function renderActivity(user: string): void {
  const workouts = workoutsOf(user);
  const items = workouts
    .map(
      (w) => `<li><span>${esc(w.day)} &middot; ${esc(w.kind)} &middot; ${w.minutes} min${bandNote(w)}</span>
        <button data-remove="${esc(w.id)}">remove</button></li>`,
    )
    .join("");
  app.innerHTML = `
    <header><h1>my activity</h1><span>${esc(user)} <button id="out">sign out</button></span></header>
    <form id="add">
      <input type="date" name="day" value="${today()}" required />
      <select name="kind">${KINDS.map((k) => `<option>${k}</option>`).join("")}</select>
      <input type="number" name="minutes" min="1" max="600" value="30" required />
      <button>add workout</button>
    </form>
    <section id="band"></section>
    <p class="muted">${workouts.length} workouts, ${totalMinutes(workouts)} minutes in total</p>
    <ul>${items || `<li class="muted">nothing yet.</li>`}</ul>`;
  mountBandPanel(app.querySelector("#band") as HTMLElement, user, render);
  app.querySelector("#out")?.addEventListener("click", () => {
    disposeBand();
    signOut();
    render();
  });
  app.querySelector("#add")?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const form = new FormData(ev.target as HTMLFormElement);
    addWorkout(user, form.get("kind") as Kind, String(form.get("day")), Number(form.get("minutes")));
    render();
  });
  app.querySelectorAll<HTMLButtonElement>("[data-remove]").forEach((b) =>
    b.addEventListener("click", () => {
      removeWorkout(b.dataset.remove ?? "");
      render();
    }),
  );
}

function render(): void {
  const user = currentUser();
  if (user) renderActivity(user);
  else renderLogin();
}

render();
