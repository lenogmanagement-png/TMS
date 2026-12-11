import type { Lesson } from "../types";
import { archiveLesson } from "./archive";
import { basicsLesson } from "./basics";
import { bulkUploadLesson } from "./bulk";
import { dctLesson } from "./dct";
import { meetingLesson } from "./meeting";
import { organisationLesson } from "./organisation";
import { strategicLesson } from "./strategic";
import { masterListLesson, myTasksLesson } from "./tasks";
import { workloadLesson } from "./workload";

/** Every lesson, in the order the picker lists them within a module. */
export const LESSONS: Lesson[] = [
  basicsLesson,
  masterListLesson,
  myTasksLesson,
  bulkUploadLesson,
  workloadLesson,
  meetingLesson,
  strategicLesson,
  dctLesson,
  organisationLesson,
  archiveLesson,
];

export function findLesson(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}
