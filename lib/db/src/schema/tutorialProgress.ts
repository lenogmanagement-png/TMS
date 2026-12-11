import { pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { usersTable } from "./auth";

/**
 * Which TMS tutorial lessons each person has finished.
 *
 * The tutorial itself never saves a record: lessons run on dummy data held in
 * the browser. This table is the one thing it writes, so onboarding can be
 * followed up later. It holds no business data, only "this person finished
 * this lesson, at this time". Taking a lesson again moves `completedAt`
 * forward rather than adding a row.
 *
 * `lessonId` is free text matching the ids in `lib/tms-tutorial/src/lessons`,
 * not an enum: adding a lesson is a front-end change and must not need a
 * schema change.
 */
export const tutorialProgressTable = pgTable(
  "tutorial_progress",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    lessonId: text("lesson_id").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("tutorial_progress_user_lesson_idx").on(table.userId, table.lessonId)],
);

export type TutorialProgress = typeof tutorialProgressTable.$inferSelect;
