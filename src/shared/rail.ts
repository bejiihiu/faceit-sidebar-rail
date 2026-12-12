/**
 * The contract between the content script and the rail stylesheet.
 *
 * Everything the rail does is gated on one attribute on <html>, so switching the rail off is a
 * single attribute write and the page goes back to whatever FACEIT shipped. The width travels as a
 * custom property because the stylesheet needs a number, not a class per size. The hint is a second
 * attribute so hiding it never has to touch rail visibility.
 */
export const RAIL_ROOT_ATTR = "data-faceit-rail";
export const RAIL_WIDTH_VAR = "--faceit-rail-width";
export const RAIL_HINT_ATTR = "data-faceit-rail-hint";
export const RAIL_SIDE_ATTR = "data-faceit-rail-side";

export const RAIL_SIDE_LEFT = "left";
export const RAIL_SIDE_RIGHT = "right";

/** Revealed rail width in CSS pixels, matching FACEIT's current sidebar width. */
export const RAIL_WIDTH_PX = 224;

export const RAIL_ON = "on";
export const RAIL_OFF = "off";
