import { createPitchforkOverlay } from "./pitchfork";

/**
 * Modified Schiff pitchfork: the median origin is the midpoint of anchors A
 * and B on both axes, then passes through the midpoint of anchors B and C.
 */
const modifiedSchiffPitchfork = createPitchforkOverlay(
  "modifiedSchiffPitchfork",
  "modifiedSchiff",
);

export default modifiedSchiffPitchfork;
