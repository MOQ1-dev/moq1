// The device-information texts (firmware and hardware revision) hold the maker's model code, which the
// app never shows. Only the version number in them is drawn.

/** The version number in a device-information text ("2.00.37" in "XX99_V2.00.37_240101"), or null.
 *  Only a number after a "v" marker counts (the last one), so a dotted model code such as "XX1.2" is
 *  never taken for a version; with no marker there is no version. */
export function versionOf(text: string | undefined): string | null {
  if (text === undefined) return null;
  const found = [...text.matchAll(/[vV](\d+(?:\.\d+)+)/g)];
  return found.at(-1)?.[1] ?? null;
}
