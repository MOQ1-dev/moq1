// Conformance: every example of every spec, decoded by the Python codec (the twin's), must decode
// to the same values here and encode to the same bytes.

import { EXAMPLES } from "../src/generated/examples";
import { describeVectors } from "./conformance-suite";

describeVectors("conformance vectors", EXAMPLES);
