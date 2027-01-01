import { PeriodsAdmin } from "./PeriodsAdmin";
import { RateTeachers } from "./RateTeachers";
import { TeacherRatings } from "./TeacherRatings";

const VIEWS = { student: RateTeachers, teacher: TeacherRatings, admin: PeriodsAdmin };

/** Teacher ratings: the student gives them, the teacher reads them, the admin opens the periods. */
export function Evaluations({ view }: { view: keyof typeof VIEWS }) {
  const View = VIEWS[view];
  return <View />;
}
