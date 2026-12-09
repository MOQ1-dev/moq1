// Drive the twin from the tests through its /control socket (see twin/transports/README.md).
// Node's WebSocket sends no Origin header, which the twin accepts.

const CONTROL_URL = process.env.MOQ1_TWIN_CONTROL ?? "ws://127.0.0.1:4242/control";

/** A change that does not change anything (the value is already set) makes the twin say nothing;
 *  after this long without an answer or an error the message counts as applied. */
const QUIET_MS = 300;

type Message = Record<string, unknown>;

/** Send one control message. Resolves when the twin confirms (a state or fault message) or, when it
 *  stays quiet, after QUIET_MS; rejects when the twin answers with an error. */
export async function control(message: Message): Promise<void> {
  const ws = new WebSocket(CONTROL_URL);
  try {
    await new Promise<void>((resolve, reject) => {
      const giveUp = setTimeout(() => reject(new Error(`twin control: no connection to ${CONTROL_URL}`)), 5000);
      let sent = false;
      let quiet: ReturnType<typeof setTimeout> | undefined;
      ws.onerror = () => {
        clearTimeout(giveUp);
        reject(new Error(`twin control: cannot connect to ${CONTROL_URL}`));
      };
      ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data)) as Message;
        if (!sent) {
          // the first message is the current state: now send ours
          sent = true;
          ws.send(JSON.stringify(message));
          quiet = setTimeout(() => {
            clearTimeout(giveUp);
            resolve();
          }, QUIET_MS);
          return;
        }
        if (msg.type === "error") {
          clearTimeout(giveUp);
          clearTimeout(quiet);
          reject(new Error(`twin control refused ${JSON.stringify(message)}: ${String(msg.message)}`));
        } else if (msg.type === "state" || msg.type === "fault") {
          clearTimeout(giveUp);
          clearTimeout(quiet);
          resolve();
        }
      };
    });
  } finally {
    ws.close();
  }
}

export const setField = (field: string, value: number | boolean) => control({ type: "set", field, value });
export const fault = (name: string, on: boolean, params?: Message) =>
  control({ type: "fault", name, on, ...(params ? { params } : {}) });

/** Put the twin back to a calm state between tests. */
export async function resetTwin(): Promise<void> {
  for (const name of ["disconnect", "low_battery", "not_worn", "charging", "packet_loss", "latency"]) {
    await fault(name, false);
  }
  await setField("heart_rate", 72);
}
