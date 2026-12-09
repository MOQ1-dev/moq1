// The shared device-status widget, in a file of its own so the page shell does not carry it: the
// panel loads this module on demand (see check-size.mjs, which budgets it apart from the shell).
//
// The widgets read the design tokens; the fonts are not loaded here (the widget falls back to the
// sans stack), which keeps this chunk small.

import "../../../design/generated/tokens.css";
import "../../shared/widgets/src/widgets.css";

export { createDeviceStatus } from "@moq1/widgets";
