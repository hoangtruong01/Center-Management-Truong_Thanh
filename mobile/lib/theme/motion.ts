import { Easing } from "react-native-reanimated";

/** One rhythm for every movement. Only move `transform` and `opacity`. */
const easing = Easing.bezier(0.2, 0.7, 0.2, 1);

/** The chosen item of a menu or of the bottom bar changes. */
export const SLIDE = { duration: 380, easing };
/** A button goes down or up under the finger. */
export const PRESS = { duration: 150, easing };
/** The day opens on the home screen, once per launch. */
export const OPENING = { duration: 1300, easing };
/** Something is finished: drawn once, never in the way of a touch. */
export const FINISH = { duration: 900, easing };
/** A row that has been dealt with leaves its list. */
export const LEAVE = { duration: 280, easing };
