// Hand-written. The generic runtime: a spec interpreter with no protocol constants.

export * from "./types";
export * from "./bytes";
export { checksum, Framing, FixedFraming, LengthPrefixedFraming, Reassembler, makeFraming } from "./framing";
export { decodeFields, encodeFieldsInto } from "./fields";
export { Codec, createCodec, type DecodeOptions, type ErrorAnswer } from "./codec";
export { Assembler, assemble, reassemble, type Assembled } from "./assembler";
export { friendlyName, displayName, standSuffix, selectsName, listedCategory } from "./names";
