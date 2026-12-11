import { TASK } from "../fixtures/tasks";
import type { Lesson } from "../types";
import { dialogHas, goStep, norm, readStep, t } from "./helpers";

type DctRow = { dctCode?: string; description?: string; department?: string; subTasks?: { id?: string }[] };

/** DCT rows as the screen keeps them (in the lesson's own copy of browser storage). */
function dctRows(): DctRow[] {
  try {
    const rows = JSON.parse(localStorage.getItem("dct_rows") ?? "[]");
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
const newDct = () => dctRows().find((r) => r.dctCode !== "OPS-DCT-001");
const dctDone = () => {
  const row = newDct();
  if (!row) return false;
  const ids = new Set((row.subTasks ?? []).map((s) => s.id));
  return norm(row.description).includes("CLIENT VISIT") && ids.has(TASK.ppeStock) && ids.has(TASK.pumpSchedule);
};

/** DCT: one shared goal across departments, tracked through the tasks linked to it. */
export const dctLesson: Lesson = {
  id: "dct",
  module: "organisation",
  title: t("Department Collaborative Tasks (DCT)", "Tugasan Kolaboratif Jabatan (DCT)"),
  summary: t(
    "Group tasks from different teams under one shared goal and follow its progress.",
    "Kumpulkan tugasan dari pasukan berbeza di bawah satu matlamat bersama dan ikuti kemajuannya.",
  ),
  minutes: 5,
  startPath: "/dashboard",
  steps: [
    readStep(
      "intro",
      t("Work that crosses teams", "Kerja merentas pasukan"),
      t(
        "Some goals need several teams, such as getting a site ready for a client visit. A DCT gathers the tasks of every team involved under one code, and its progress is the share of those tasks completed.",
        "Sesetengah matlamat memerlukan beberapa pasukan, contohnya menyediakan tapak untuk lawatan pelanggan. DCT mengumpulkan tugasan setiap pasukan yang terlibat di bawah satu kod, dan kemajuannya ialah bahagian tugasan yang telah lengkap.",
      ),
    ),
    goStep(
      "open-dct",
      t("Open DCT", "Buka DCT"),
      t("In the menu, under Organisation, open Collaboration.", "Dalam menu, di bawah Organisation, buka Collaboration."),
      /^\/dct$/,
      { target: '[data-testid="nav-dct"]', page: "/dct" },
    ),
    {
      id: "open-add",
      title: t("Add a DCT", "Tambah DCT"),
      body: t("Press Add DCT.", "Tekan Add DCT."),
      check: { kind: "dom", test: () => dialogHas("Add DCT") },
      target: { selector: "button", text: "Add DCT" },
      page: "/dct",
    },
    {
      id: "save-dct",
      title: t("Link the tasks", "Pautkan tugasan"),
      body: t(
        "DCT Title: Client visit readiness, Block C. Department: DEMO Operations. Task Type: Current (tasks already in the Master List). Tick Check PPE stock levels and DEMO Pump maintenance schedule 2027, then save.",
        "DCT Title: Client visit readiness, Block C. Department: DEMO Operations. Task Type: Current (tugasan yang sudah ada dalam Senarai Induk). Tanda Check PPE stock levels dan DEMO Pump maintenance schedule 2027, kemudian simpan.",
      ),
      check: { kind: "dom", test: dctDone },
      target: '[role="dialog"] button[type="submit"]',
      hint: t(
        "The task list appears once Task Type is Current. Use its search box if you cannot see a task.",
        "Senarai tugasan muncul apabila Task Type ialah Current. Gunakan kotak carian jika anda tidak nampak tugasan itu.",
      ),
      answer: t(
        "Title as given, Department DEMO Operations, Task Type Current, tick the two tasks and press the save button at the bottom.",
        "Tajuk seperti diberi, Department DEMO Operations, Task Type Current, tanda dua tugasan itu dan tekan butang simpan di bawah.",
      ),
    },
    {
      id: "read-progress",
      title: t("Read the progress", "Baca kemajuan"),
      body: t(
        "Your new DCT got the next OPS code and starts at 0%. When will its progress go up?",
        "DCT baharu anda mendapat kod OPS seterusnya dan bermula pada 0%. Bilakah kemajuannya akan naik?",
      ),
      check: {
        kind: "choice",
        options: [
          t("When someone types a new percentage on the DCT", "Apabila seseorang menaip peratusan baharu pada DCT"),
          t("When its linked tasks are completed", "Apabila tugasan yang dipautkan lengkap"),
          t("Every Friday automatically", "Setiap Jumaat secara automatik"),
        ],
        correct: 1,
      },
      page: "/dct",
      answer: t(
        "When its linked tasks are completed: one of two done is 50%.",
        "Apabila tugasan yang dipautkan lengkap: satu daripada dua siap ialah 50%.",
      ),
    },
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "Each team keeps working on its own task in the Master List; the DCT shows everyone how the shared goal is going.",
        "Setiap pasukan terus mengerjakan tugasan sendiri dalam Senarai Induk; DCT menunjukkan kepada semua bagaimana matlamat bersama berjalan.",
      ),
    ),
  ],
};
