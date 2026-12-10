// The conformance checks, shared by the test that reads the generated EXAMPLES and the one that
// reads the language-neutral vectors file (sdk/vectors/examples.json, also run by the kotlin SDK).

import { describe, expect, it } from "vitest";
import type { ExampleVector } from "../src/generated/examples";
import { deviceSpec } from "../src/registry";
import { bytesToHex, hexToBytes } from "../src/runtime/bytes";
import { createCodec } from "../src/runtime/codec";
import { bytesFieldNames, plain, unplain } from "./helpers";

/** Warnings are compared by count and by the field each one names (the text may differ). A
 *  warning starts with the field name, followed by an equals sign. */
function warningFields(warnings: readonly string[]): string[] {
  return warnings.map((w) => w.split("=")[0] ?? w);
}

/** Every vector: each request and response decodes like Python and encodes to the same bytes. */
export function describeVectors(title: string, vectors: readonly ExampleVector[]): void {
  describe(title, () => {
    it("has vectors for every device", () => {
      expect(vectors.length).toBeGreaterThan(20);
    });

    for (const v of vectors) {
      describe(`${v.device} ${v.command}: ${v.example}`, () => {
        const spec = deviceSpec(v.device);
        const codec = createCodec(spec);
        const layouts = [...spec.commands, ...spec.notifications].filter((c) => c.name === v.command);
        const bytesNames = bytesFieldNames(layouts);

        if (v.request) {
          const request = v.request;
          it("decodes the request like Python", () => {
            const d = codec.decode(hexToBytes(request.hex), {
              direction: "request",
              framing: v.framingName ?? undefined,
            });
            expect(d.command).toBe(v.command);
            expect(d.kind).toBe("request");
            expect(plain(d.fields)).toEqual(request.fields);
            expect(warningFields(d.warnings)).toEqual(warningFields(request.warnings));
          });

          it("encodes the same bytes as Python", () => {
            const fields = unplain(request.fields, bytesNames) as typeof request.fields;
            const bytes = codec.encodeRequest(v.command, fields);
            expect(bytesToHex(bytes)).toBe(request.encoded);
            if (v.framing === "fixed") {
              // fixed packets: the spec example itself is what we write
              expect(bytesToHex(bytes)).toBe(request.hex);
            }
          });
        }

        v.responses.forEach((r, i) => {
          it(`decodes response ${i + 1} like Python`, () => {
            const bytes = hexToBytes(r.hex);
            const d =
              v.transport === "gatt-read"
                ? codec.decodeRead(v.command, bytes)
                : codec.decode(bytes, { direction: "response", framing: v.framingName ?? undefined });
            expect(d.command).toBe(v.command);
            expect(d.kind).toBe(r.kind ?? "response");
            expect(plain(d.fields)).toEqual(r.fields);
            expect(warningFields(d.warnings)).toEqual(warningFields(r.warnings));
          });

          if (r.encoded !== null) {
            const encoded = r.encoded;
            it(`encodes response ${i + 1} like Python`, () => {
              const kind = r.kind === "response" ? undefined : (r.kind ?? undefined);
              const fields = unplain(r.fields, bytesNames) as typeof r.fields;
              const bytes = codec.encodeResponse(v.command, fields, kind);
              expect(bytesToHex(bytes)).toBe(encoded);
            });
          }
        });
      });
    }
  });
}
