import { Easing } from "react-native-reanimated";

/** One rhythm for every movement. Only move `transform` and `opacity`. */
const easing = Easing.bezier(0.2, 0.7, 0.2, 1);

/** The chosen item of a menu or of the bottom bar changes. */
export const SLIDE = { duration: 380, easing };
/** A button goes down or up under the finger. */
export const PRESS = { duration: 150, easing };
/** The day opens on the home screen, once per launch. */
export const OPENING = { duration: 1300, easing };
