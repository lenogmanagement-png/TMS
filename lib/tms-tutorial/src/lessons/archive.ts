import type { Lesson } from "../types";
import { goStep, readStep, t } from "./helpers";

const archive = '[data-testid="nav-archive"]';

/** Archive: finished tasks, past meetings, and bringing back a deleted task. */
export const archiveLesson: Lesson = {
  id: "archive",
  module: "archive",
  title: t("Archive and Recently Deleted", "Arkib dan Baru Dipadam"),
  summary: t(
    "Look up finished tasks and past meetings, and restore a task deleted by mistake.",
    "Cari tugasan yang selesai dan mesyuarat lepas, dan pulihkan tugasan yang terpadam.",
  ),
  minutes: 5,
  startPath: "/dashboard",
  presentAs: "admin",
  steps: [
    goStep(
      "open-complete",
      t("Finished tasks", "Tugasan selesai"),
      t(
        "Completed tasks leave the Master List at the weekly Master Closure and are kept here. In the menu, open Archive, then Master List (Complete).",
        "Tugasan lengkap meninggalkan Senarai Induk semasa Master Closure mingguan dan disimpan di sini. Dalam menu, buka Archive, kemudian Master List (Complete).",
      ),
      /^\/archive\/master-list$/,
      { target: ['[data-testid="nav-archive-master-list"]', archive], page: "/archive/master-list" },
    ),
    {
      id: "read-complete",
      title: t("Find a finished task", "Cari tugasan yang selesai"),
      body: t("Who was the Assignee of the Crew roster for Q4?", "Siapakah Assignee bagi Crew roster for Q4?"),
      check: {
        kind: "choice",
        options: [t("You", "Anda"), t("Aisyah Rahman", "Aisyah Rahman"), t("Daniel Lim", "Daniel Lim")],
        correct: 1,
      },
      page: "/archive/master-list",
      answer: t("Aisyah Rahman.", "Aisyah Rahman."),
    },
    goStep(
      "open-meeting-archive",
      t("Past meetings", "Mesyuarat lepas"),
      t(
        "Every Meeting Closure files the attendance and parking lot. Under Archive, open Management, then Attendance & PL.",
        "Setiap Meeting Closure memfailkan kehadiran dan Parking Lot. Di bawah Archive, buka Management, kemudian Attendance & PL.",
      ),
      /^\/archive\/management\/attendance-pl/,
      { target: ['a[href="/archive/management/attendance-pl"]', { selector: "button", text: "Management" }, archive], page: "/archive/management/attendance-pl" },
    ),
    {
      id: "read-meeting-archive",
      title: t("Read the attendance", "Baca kehadiran"),
      body: t("Who was late at last week's meeting?", "Siapakah yang lewat pada mesyuarat minggu lepas?"),
      check: {
        kind: "choice",
        options: [t("Aisyah Rahman", "Aisyah Rahman"), t("Daniel Lim", "Daniel Lim"), t("Nobody", "Tiada sesiapa")],
        correct: 1,
      },
      answer: t("Daniel Lim.", "Daniel Lim."),
    },
    goStep(
      "open-deleted",
      t("Recently Deleted", "Baru Dipadam"),
      t(
        "A deleted task is kept for a while so an administrator can bring it back. Under Archive, open Recently Deleted.",
        "Tugasan yang dipadam disimpan untuk seketika supaya pentadbir boleh memulihkannya. Di bawah Archive, buka Recently Deleted.",
      ),
      /^\/archive\/recently-deleted$/,
      { target: ['[data-testid="nav-archive-recently-deleted"]', archive], page: "/archive/recently-deleted" },
    ),
    {
      id: "restore",
      title: t("Restore a task", "Pulihkan tugasan"),
      body: t(
        "The forklift licence renewal was deleted by mistake. Restore it.",
        "Pembaharuan lesen forklift telah dipadam secara tidak sengaja. Pulihkannya.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/deleted-tasks\/[^/]+\/restore$/,
        validate: (req) =>
          req.path === "/api/deleted-tasks/tut-deleted-1/restore"
            ? []
            : [t("That is another task. Restore the forklift licence renewal.", "Itu tugasan lain. Pulihkan pembaharuan lesen forklift.")],
      },
      target: { selector: "tr", text: "Forklift", then: "button" },
      page: "/archive/recently-deleted",
    },
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "The task is back in the Master List with its sub-tasks. Staff do not see Recently Deleted: if you delete a task by mistake, ask an administrator soon.",
        "Tugasan itu kembali ke Senarai Induk bersama sub-tugasannya. Kakitangan tidak nampak Recently Deleted: jika anda terpadam tugasan, segera minta bantuan pentadbir.",
      ),
    ),
  ],
};
