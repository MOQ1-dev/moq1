# demo checklist

for the [10-minute script](script.md). everything except the front door runs locally.

## the night before

- [ ] **fresh clone** on the demo machine: `git clone https://github.com/MOQ1-dev/moq1 && cd moq1`.
- [ ] `uv sync`.
- [ ] `npm ci` in `apps/whitelabel-web`, `apps/playground` and `sdk/ts`
  (`npm --prefix apps/whitelabel-web ci`, `npm --prefix apps/playground ci`,
  `npm --prefix sdk/ts ci`).
- [ ] build the browser twin for the local copy of the front door:
  `npm --prefix apps/whitelabel-web run build:site`, then `npm --prefix apps/playground run build`
  (both write into `site/`; the output is not in git, so a fresh clone has none until you build).
- [ ] `uv run moq1 demo --check`: every row says PASS (ports free, panel answers, battery over
  `/ble`, live values), exit 0. add `--json` for a machine-readable copy.
- [ ] `uv run python tools/demo_rehearsal.py`: every segment says PASS, exit 0. it walks the
  script headless and times each segment. the browser clicks and the live agent build are
  rehearsed by hand.
- [ ] start the app once: `npm --prefix apps/whitelabel-web run dev`, open
  `http://localhost:5173/?brand=gym-chain` and see the gym brand with the demo running.
- [ ] **agent** configured with the MCP server as in [../agents/mcp.md](../agents/mcp.md); ask it
  for `get_state` once while `uv run moq1 demo` is running and confirm `mode` is `attached`.
- [ ] ask the agent the demo request once in a scratch folder to see how long it takes. if it is
  over 90 seconds, use the fallback below on the day.
- [ ] **browser tabs** pre-opened in this order: moq1.dev, the README rendered locally, panel
  http://localhost:4242, app `http://localhost:5173/?brand=gym-chain`, ring device page, ring
  panel http://localhost:4243, `ORDERING.md`. put the playground tab
  (`http://127.0.0.1:8000/playground/`, whose right side is the studio) between the app and the
  ring device page.
- [ ] local copy of the front door ready: `node apps/playground/scripts/serve-site.mjs 8000`, then
  http://127.0.0.1:8000/playground/: the playground opens with the app config preview (this is the
  browser fallback in the [script](script.md)). a plain `python3 -m http.server -d site` shows the
  front door but not the playground or the app. the command must print
  `serve-site: http://127.0.0.1:8000/ ...`; if it exits with no line, the clone is under a linked
  folder (such as `/tmp` on a mac): clone into a folder in your home directory and run it there.
- [ ] **studio segment** (4b in the [script](script.md)): open each of its links once on the
  local copy and once on https://moq1.dev/playground/ (the live site has the studio once this
  version is published). check: the plain playground link shows **app config** on the right with
  its preview (the one app on the page, no hosted app in a phone frame), no fragment in the
  address and no tab to switch on a wide window; play a recording and check that the packet log's
  **in** rows appear (the preview asking the twin);
  `#studio&t=gym` shows "peak club" on a dark (night) app; **[↑]** on trainer view moves it up the
  screen (the preview and `m=` in the address follow); `&th=clear` turns it light; `&pf=ios`
  shows the studio's phone frame with the "preview" badge under the app, not over it; **[S]** opens
  **start building** -> **copy agent prompt** says "agent prompt copied" (on another address than
  `127.0.0.1` or `https://`, the browser may refuse the clipboard: the panel then shows the text to
  copy by hand). the one **privacy and disclaimer** link in the page footer opens the disclaimer
  page. press **play sample** once: the twin plays "workout" at 10x.
- [ ] optional: `npm --prefix apps/playground run e2e` walks the browser steps of the script on the
  in-browser twin (`apps/playground/e2e/demo-path.spec.ts`) and the studio (`studio.spec.ts`,
  `templates.spec.ts`, `build.spec.ts`). run it on a quiet machine: the 60x recording rows are
  timing-sensitive.
- [ ] screen resolution 1920 x 1080 (or the projector's), browser zoom and terminal font large
  enough to read from the back of the room.
- [ ] notifications off (do not disturb, chat and mail closed), no personal data visible in
  tabs, bookmarks or the shell prompt.
- [ ] charger plugged in, battery above 80 percent, sleep and screen lock disabled.
- [ ] backup video recorded and open in a player ([backup-video.md](backup-video.md)).

## 30 minutes before

- [ ] quit stale processes: nothing else on ports 4242, 4243 and 5173.
- [ ] `uv run moq1 demo --check` once more, then start `uv run moq1 demo` and leave it running.
- [ ] open the panels; the heart rate moves.
- [ ] reload the app tab: it shows the device id and battery within a few seconds.
- [ ] agent: fresh session, MCP server attached, working folder is the repository root.
- [ ] walk the first and last line of each script segment once, silently.
- [ ] water, the HDMI adapter and the backup video within reach.

## if something fails

| what fails | what to do |
|---|---|
| **wi-fi fails** | nothing but the front door needs it. use the pre-opened tabs and the local copy of the front door (`site/` via the local server above) and the README rendered locally. |
| **python or the demo command fails** | open `/playground/` on the site (or `http://127.0.0.1:8000/playground/`): the twin runs in the browser. walk segments 2 to 5 as in "the same path in the browser" in the [script](script.md). the MCP part of segment 4 needs the python twin: press the fault buttons instead. |
| **bluetooth fails** | stay on the twin. it is the product, and no segment needs bluetooth. do not troubleshoot the radio on stage. |
| **the agent stalls** | time box 90 seconds. then switch to the pre-built path: run `npm --prefix apps/whitelabel-web run dev`, open `http://localhost:5173/?brand=gym-chain` and narrate what the agent would have done. or play the backup video. |
| **a port is busy** | `uv run moq1 demo --check` names the port. stop the process using it, or start on another base port: `uv run moq1 demo --port 4342` (then point the app at it with `MOQ1_TWIN_URL=ws://127.0.0.1:4342` and the MCP server with `--url ws://127.0.0.1:4342`). |
| **the twin crashes** | press Ctrl-C if needed and run `uv run moq1 demo` again. reload the panel and the app tab. |
| **the MCP server is not attached** | start `uv run moq1 demo` before the agent's MCP server (it attaches to a running twin; otherwise it starts its own on 4242 and the panel will not match). restart the MCP server from the agent. |
| **the manual does not open** | open the README from the checkout. |
| **the studio does not load** (blank right side of the page under "app config"; the device side still works) | reload the page with the step's link from segment 4b; if the local copy fails, use the same link on https://moq1.dev/playground/. still nothing: skip 4b, say "the studio builds this same app from a template", and go on to segment 5. |
| **the clipboard refuses the agent prompt** | the panel shows the prompt in a box: select it and copy by hand, or show it on screen and skip the paste. |
