/**
 * The TMS interactive tutorial: lessons that run the real screens on dummy
 * data, check each step, and save nothing but the learner's own progress.
 * Shared by both frontends (task-manager and lenog-task-manager).
 */
export { TutorialProvider, useTutorial, useOptionalTutorial } from "./tutorial-provider";
export { TutorialButton } from "./tutorial-launcher";
export { isTutorialActive } from "./mode";
export { LESSONS } from "./lessons";
export type { Lesson, LessonStep, Text } from "./types";
