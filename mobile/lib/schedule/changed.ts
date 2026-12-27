/**
 * A lesson was created, moved or withdrawn on another screen: the timetable
 * stays mounted under it, so it loads again the next time it is shown.
 */
let changed = false;

export const markScheduleChanged = () => {
  changed = true;
};

/** True once after a change. */
export const takeScheduleChanged = () => {
  const was = changed;
  changed = false;
  return was;
};
