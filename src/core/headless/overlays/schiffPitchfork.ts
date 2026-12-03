import { createPitchforkOverlay } from "./pitchfork";

/**
 * Schiff pitchfork: the median origin keeps anchor A's time coordinate and
 * moves vertically halfway between anchors A and B (TradingView Auto Pitchfork
 * definition).
 */
const schiffPitchfork = createPitchforkOverlay("schiffPitchfork", "schiff");

export default schiffPitchfork;
