# web: add the band to an existing web app

for a web app written in typescript or javascript that is built with a bundler (vite, esbuild,
webpack, next.js and similar). you add the MOQ1 typescript SDK as a dependency, talk to the twin
over its websocket endpoint today, and to a real band over web bluetooth later with the same
encode and decode code.

start with [README.md](README.md) for the routes and the confidence caveat. everything the twin
returns is simulated, and only a few commands are verified on a real band and ring so far.

## 1. get the SDK as a dependency

the SDK is `sdk/ts/` in this repository (package name `@moq1/sdk`). it is **private and not
published**: there is nothing to install from the npm registry. it is generated from the specs by
`uv run moq1 sdk`; never edit `src/generated/`.

clone this repository next to your app (or anywhere), then use one of these routes.

| route | how | status |
|---|---|---|
| local path | `npm install /absolute/path/to/moq1/sdk/ts` | tried: types and run time work |
| `file:` in `package.json` | `"@moq1/sdk": "file:../moq1/sdk/ts"`, then `npm install` | same as above (npm writes this form itself) |
| git submodule | `git submodule add https://github.com/MOQ1-dev/moq1 vendor/moq1`, then `"@moq1/sdk": "file:./vendor/moq1/sdk/ts"` | the submodule is plain git; the `file:` part is the tried route |
| tarball | `npm pack /path/to/moq1/sdk/ts`, then `npm install ./moq1-sdk-0.0.0.tgz` | the tarball contents are checked (`package.json` and `src/` only); the install step is untested |
| path alias, no install | `paths` in `tsconfig.json` and `resolve.alias` in vite, both pointing at `moq1/sdk/ts/src/index.ts` | this is what `apps/whitelabel-web/` does ([vite.config.ts](../../apps/whitelabel-web/vite.config.ts)) |

**what does not work:** `npm install github:MOQ1-dev/moq1`. npm cannot install a folder inside a
repository, and the repository root is not an npm package. pnpm documents a `#path:` form
(`github:MOQ1-dev/moq1#path:/sdk/ts`); we have not tried it. registry publishing is not planned for
now.

**the SDK ships typescript sources, not compiled javascript.** `package.json` has an `exports` map
that points at `src/index.ts`. this works as it is with:

- vite, esbuild and anything built on them;
- webpack with a typescript loader, next.js (add `transpilePackages: ["@moq1/sdk"]`), metro;
- `tsx` for node scripts (tried);
- `tsc` for type checking, with `"moduleResolution": "Bundler"` and `"module": "ESNext"` (the SDK
  imports its own files without extensions; the `node16` resolution mode refuses that).

it does **not** work in plain `node` without a typescript step. we do not ship a compiled build yet.

with a `file:` or local-path install, npm links the folder. vite's dev server only serves files
inside your project, so add the folder to `server.fs.allow`:

```ts
// vite.config.ts
import path from "node:path";
export default defineConfig({
  server: { fs: { allow: [".", path.resolve("../moq1/sdk")] } },
});
```

## 2. start the twin and reach it from the browser

```sh
uv run --directory /path/to/moq1 moq1 twin band-qc-01     # panel http://127.0.0.1:4242/, bytes at ws://127.0.0.1:4242/ble
```

the twin protects itself from other web pages: from a browser it **only accepts connections whose
`Origin` is its own page** (http://127.0.0.1:4242). a page on your dev server (for example
http://localhost:5173) is refused with a 403. scripts that are not browsers (node, python) send no
`Origin` and connect directly.

so in development, let your dev server forward a path to the twin and rewrite the `Origin`. this is
the proxy the white-label app uses:

```ts
// vite.config.ts (dev server)
const twinUrl = "ws://127.0.0.1:4242";
const twinOrigin = twinUrl.replace(/^ws/, "http");
export default defineConfig({
  server: {
    proxy: {
      "/twin": {
        target: twinUrl,
        ws: true,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/twin/, ""),
        configure: (proxy) => {
          proxy.on("proxyReqWs", (req) => req.setHeader("Origin", twinOrigin));
        },
      },
    },
  },
});
```

your page then connects to `ws://<your host>/twin/ble`. do not ship this to production: the twin is
a development tool.

two traps with this snippet:

- it uses `node:path` and `process`, so in an app whose `tsconfig.json` has
  `"types": ["vite/client"]` the typecheck fails until you run `npm install -D @types/node`.
- vite's `localhost` may resolve to IPv6 only (`::1`). a test that connects to
  `ws://127.0.0.1:5173/twin/ble` is then refused while `ws://localhost:5173/twin/ble` works. use the
  same host name vite printed, or start vite with `--host 127.0.0.1`.

the wire format of `/ble` (JSON frames with the characteristic UUID and the packet as hex) is in
[twin/transports/README.md](../../twin/transports/README.md).

## 3. a minimal working example

this file asks the SDK what the band can do, builds the "start live heart rate" request from the
spec, sends it to the twin and decodes the answers. it contains no protocol bytes: the
characteristic UUIDs, the command and the packet layout all come from the spec through the SDK.
it has been typechecked against the SDK and run against a live twin (it printed one reading per
second).

```ts
import { bytesToHex, createDeviceCodec, hasCapability, hexToBytes } from "@moq1/sdk";

const DEVICE = "band-qc-01";

export interface HeartRateReading {
  bpm: number;
  at: string; // ISO 8601, UTC
}

/** Live heart rate from the twin. Returns a function that stops it. `url` is the twin's /ble
 *  endpoint: "ws://127.0.0.1:4242/ble" from Node, or `ws://${location.host}/twin/ble` from a
 *  page behind the dev-server proxy above. */
export function watchHeartRate(
  url: string,
  onReading: (reading: HeartRateReading) => void,
  onLink: (up: boolean) => void = () => {},
): () => void {
  if (!hasCapability(DEVICE, "live_heart_rate")) throw new Error(`${DEVICE} cannot stream heart rate`);
  const codec = createDeviceCodec(DEVICE);
  const write = codec.characteristic("uart.write").uuid; // UUIDs come from the spec
  const notify = codec.characteristic("uart.notify").uuid;
  const ws = new WebSocket(url);
  const send = (op: object) => ws.send(JSON.stringify(op));

  ws.onopen = () => send({ op: "subscribe", char: notify });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data)) as { op: string; char?: string; hex?: string; up?: boolean };
    if (msg.op === "subscribed") {
      const start = codec.encode("realtime_start", { data_type: "heart_rate", action: "start" });
      send({ op: "write", char: write, hex: bytesToHex(start) });
    } else if (msg.op === "notify" && msg.char?.toLowerCase() === notify && msg.hex) {
      const packet = codec.decode(hexToBytes(msg.hex), { char: "uart.notify" });
      const { value, error_code } = packet.fields;
      // error_code is confidence "unknown" in the spec: treat anything but "ok" as no reading.
      if (packet.command === "realtime_start" && error_code === "ok" && typeof value === "number" && value > 0) {
        onReading({ bpm: value, at: new Date().toISOString() });
      }
    } else if (msg.op === "link") {
      onLink(msg.up === true);
    }
  };
  return () => {
    if (ws.readyState === WebSocket.OPEN) {
      send({ op: "write", char: write, hex: bytesToHex(codec.encode("realtime_stop", { data_type: "heart_rate" })) });
    }
    ws.close();
  };
}
```

use it from your page, then hand the reading to **your own** data layer, not the other way round:

```ts
const stop = watchHeartRate(`ws://${location.host}/twin/ble`, (r) => myApp.saveHeartRate(r.bpm, r.at));
```

things to know:

- `codec.encode(command, fields)` is typed per device: a wrong command or field name is a compile
  error.
- enum fields decode to their spec names (`"ok"`, `"heart_rate"`), as in the CLI.
- `packet.unknownFields` lists the spec entries a packet relies on whose confidence is `unknown`
  (here `error_code`). keep it next to the data if your users need to know.
- the example above is the minimum. keep-alive, battery and reconnect are in the next section.
- multi-packet answers (step and heart-rate history) go through `codec.assembler(command)`;
  big-data answers (sleep, SpO2) arrive in chunks of at most MTU minus 3 bytes and go through
  `codec.reassembler()` first. the tests in `sdk/ts/test/` show both, and
  [sdk/README.md](../../sdk/README.md) describes the API.

## 3b. keep-alive, battery, one command at a time, reconnect

all of this uses SDK calls you already saw (`codec.encode`, `codec.decode`, `hasCapability`); the
command names come from the spec, and each has a confidence you can read in
[protocol.txt](../../devices/band/band-qc-01/protocol.txt). the snippets are sketches; a complete,
unit-tested version (battery before live start, timers, reconnect, stale readings) is
[examples/existing-app-web/src/band/band.ts](../../examples/existing-app-web/src/band/band.ts).

**keep-alive.** `realtime_keepalive` (id from the spec, confidence `vendor-doc`) "holds" a live
heart-rate measurement. the spec says the app sends it periodically; the vendor demo, as the spec
records it, sends it every 20 seconds. whether the band **stops streaming without it** is not in the
spec, and whether the band **answers** it is `unknown` (conflict C04; the spec says no answer). the
twin accepts it and ignores it, so a twin test can not tell you the band needs it. send it on a timer
and do not depend on an answer:

```ts
const keepAlive = setInterval(() => {
  send({ op: "write", char: write, hex: bytesToHex(codec.encode("realtime_keepalive")) });
}, 20_000); // 20 s: from the vendor demo, per the spec. Clear it on stop and on link loss.
```

**battery.** the `battery` command (confidence `vendor-doc`; the level scale has a recorded
conflict, C01) answers on the same notify characteristic as a packet whose `command` is `"battery"`
with `level` (percent) and `charging`. the band can also push a `device_report` packet whose `kind`
is `"battery"`, with the same two fields; handle both:

```ts
send({ op: "write", char: write, hex: bytesToHex(codec.encode("battery")) });
// in onmessage, after codec.decode(...):
if (packet.command === "battery" || (packet.command === "device_report" && packet.kind === "battery")) {
  const { level, charging } = packet.fields; // level 0 to 100
}
```

do not assume an answer will come: show "unknown" if none does.

**one command at a time.** the vendor documents say a second command sent before the first is
answered fails (confidence `vendor-doc`, an EDGE entry in protocol.txt). so queue writes: send the
battery request, wait for its answer (with a timeout of a couple of seconds), then send
`realtime_start`. keep-alive and later battery polls go through the same queue.

**reconnect.** the link drops on a `disconnect` fault (and on a real band, for example when charging
starts). the twin sends `{"op":"link","up":false}` and closes the socket; opening a new one works.
the pattern:

1. on `close`, clear every timer (keep-alive, battery poll) and forget the old socket. ignore any
   packet that arrives from a socket that is no longer the current one.
2. wait with a growing delay (for example 0.5, 1, 2, then 5 s, and stay at 5 s), then open a new
   socket. reset the delay to the first step when a connection succeeds.
3. after `open`, subscribe to the notify characteristic again; subscriptions do not carry over.
4. after `subscribed`, restart the live measurement (`realtime_start`) and the timers. the band does
   not resume it by itself.
5. drop the last heart-rate reading when the link goes down, and treat a reading older than a few
   seconds as stale, so the UI never shows a number that is no longer current.
6. stop reconnecting when your code calls stop (send `realtime_stop` first if the link is up).

error codes: `error_code` is `unknown` in the spec. `"ok"` with `value` above 0 is a reading;
`"not_worn"` (confidence `community`) means the band is off the wrist and there is no reading;
anything else is an error to log, not to show as a number.

## 4. later: the real band over web bluetooth

web bluetooth works in chrome on desktop and android, on `https://` pages and on `localhost`, and
the user must start it with a click. the SDK gives you what to ask for; the protocol code does not
change, only where the bytes go:

```ts
import { requestDeviceOptions } from "@moq1/sdk";

const device = await (navigator as any).bluetooth.requestDevice(requestDeviceOptions("qc-wireless"));
const server = await device.gatt.connect();
// find the service of each characteristic from the spec (codec.characteristic(...).serviceUuid),
// write encoded packets to the write characteristic, startNotifications() on the notify one and
// pass every notification to codec.decode(...)
```

a complete implementation, with errors, reconnect and the big-data characteristic, is
[apps/whitelabel-web/src/transport/webbluetooth.ts](../../apps/whitelabel-web/src/transport/webbluetooth.ts).
put the twin and the real band behind one small interface (`write`, `subscribe`, `onNotify`) in
your app so the rest of your code does not know which one it has. until a real band has been used
to verify the spec, treat the real path as untested.

## 5. fit it into your app

- keep your login and data model as they are. add a thin adapter that turns decoded values into
  the records your app already stores, and add columns or fields for `source` (`twin` or `real`) and
  `confidence` rather than changing existing ones. the shape in
  [wellness-data.schema.json](wellness-data.schema.json) is a ready-made target.
- if your app has features per device, ask the SDK instead of hard-coding: `hasCapability(id, ...)`
  and `availableCapabilities(id)` say what a device can do and why not.
- test with the twin through the MCP server ([docs/agents/mcp.md](../agents/mcp.md)): send
  `realtime_start`, inject a `disconnect` or `low_battery` fault, and read `get_packet_log` to see
  what was sent. without an MCP client, use the twin's control socket, described next.

### testing without a browser

your app's tests do not need a browser: a node test can open the twin's two sockets.

- unit tests: give your band code a socket factory (an object with `send`, `close`, `onopen`,
  `onmessage`, `onclose`) so a test can feed it packets. build the packets with
  `codec.encodeResponse(...)` rather than typing hex.
- against a live twin (start it first): connect to `ws://127.0.0.1:4242/ble` for bytes and to
  `ws://127.0.0.1:4242/control` to drive it. node sends no `Origin`, so no proxy is needed there. to
  test the proxy too, point the same test at `ws://localhost:<vite port>/twin` (see the IPv6 note).
  make such tests skip when an environment variable such as `MOQ1_TWIN_URL` is unset, so your normal
  test run does not need a twin.
- control messages (JSON text frames to `/control`):

  ```json
  {"type": "set", "field": "heart_rate", "value": 118}
  {"type": "fault", "name": "not_worn", "on": true}
  {"type": "fault", "name": "disconnect", "on": true}
  {"type": "fault", "name": "low_battery", "on": true}
  {"type": "fault", "name": "disconnect", "on": false}
  ```

  `set` fields: `heart_rate`, `hrv`, `spo2`, `battery`, `steps`, `calories`, `distance`, `charging`,
  `worn`. other faults: `charging`, `packet_loss`, `latency`, `mtu`. the full list, the parameters
  and the state the twin reports are in [twin/transports/README.md](../../twin/transports/README.md).
- if your app has no test runner yet, add one that runs typescript and works with vite
  (`npm install -D vitest`, a `"test": "vitest run"` script) and keep the twin tests in their own
  file. do not change your existing build for it.
- `moq1 device send <command> --sim --json` is a quick cross-check of what the twin answers. it writes
  a packet log into the MOQ1 checkout's `captures/` folder; pass `--capture-dir <folder>` (a folder
  outside the checkout, or a temporary one) to put it elsewhere.
