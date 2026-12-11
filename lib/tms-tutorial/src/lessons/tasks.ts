import { DEPT } from "../fixtures/people";
import { TASK } from "../fixtures/tasks";
import type { Lesson, SandboxRequest } from "../types";
import { dialogHas, goStep, norm, readStep, rules, t, tabSelected } from "./helpers";

const row = (id: string) => `[data-testid="task-card-${id}"]`;
const isTask = (id: string) => (req: SandboxRequest) => req.path === `/api/tasks/${id}`;
const searchValue = () =>
  (document.querySelector<HTMLInputElement>('[data-testid="input-search-tasks"]')?.value ?? "").trim();

/** The Master List: add a task, keep its status and remarks up to date, edit it, find it. */
export const masterListLesson: Lesson = {
  id: "master-list",
  module: "tasks",
  title: t("Master List: add and update tasks", "Senarai Induk: tambah dan kemas kini tugasan"),
  summary: t(
    "Add a task, set its status, write a remark, edit it and search the list.",
    "Tambah tugasan, tetapkan status, tulis catatan, sunting dan cari dalam senarai.",
  ),
  minutes: 8,
  startPath: "/dashboard",
  steps: [
    readStep(
      "intro",
      t("One list for every task", "Satu senarai untuk semua tugasan"),
      t(
        "The Master List holds every live task of your department. Each row has a Previous Status (last week) and a Current Status (this week), so a manager can see what moved. You will add a task and keep one up to date.",
        "Senarai Induk menyimpan setiap tugasan aktif jabatan anda. Setiap baris ada Previous Status (minggu lepas) dan Current Status (minggu ini), supaya pengurus nampak apa yang bergerak. Anda akan menambah satu tugasan dan mengemas kini satu lagi.",
      ),
    ),
    goStep(
      "open-master-list",
      t("Open the Master List", "Buka Senarai Induk"),
      t("In the menu, under Task Management, open All Tasks / Master List.", "Dalam menu, di bawah Task Management, buka All Tasks / Master List."),
      /^\/tasks$/,
      { target: '[data-testid="nav-tasks"]', page: "/tasks" },
    ),
    {
      id: "open-add",
      title: t("Start a new task", "Mulakan tugasan baharu"),
      body: t("Press Add New Task.", "Tekan Add New Task."),
      check: { kind: "dom", test: () => dialogHas("Add New Task") },
      target: { selector: "button", text: "Add New Task" },
      page: "/tasks",
    },
    {
      id: "save-task",
      title: t("Fill in the task", "Isi tugasan"),
      body: t(
        "Description: Check fire extinguishers at Block B. Sub-Department: DEMO Field Services. Assignee: yourself. Priority: High. Due Date: any day next week. Then press Save Task.",
        "Description: Check fire extinguishers at Block B. Sub-Department: DEMO Field Services. Assignee: diri anda. Priority: High. Due Date: mana-mana hari minggu depan. Kemudian tekan Save Task.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/tasks$/,
        when: (req) => !req.body?.parentTaskId,
        validate: (req, memory) => {
          const b = req.body ?? {};
          return rules(
            [norm(b.description).includes("FIRE EXTINGUISHER"), t("Description should be: Check fire extinguishers at Block B.", "Description sepatutnya: Check fire extinguishers at Block B.")],
            [b.departmentId === DEPT.field, t("Choose DEMO Field Services as the Sub-Department.", "Pilih DEMO Field Services sebagai Sub-Department.")],
            [b.picUserId === memory.learnerId, t("Pick yourself as the Assignee.", "Pilih diri anda sebagai Assignee.")],
            [b.priority === "high", t("Set Priority to High.", "Tetapkan Priority kepada High.")],
            [!!b.dueDate, t("Pick a Due Date.", "Pilih Due Date.")],
          );
        },
        onPass: (_req, res, memory) => {
          memory.newTaskId = (res as { id?: string } | null)?.id;
        },
      },
      target: '[data-testid="button-submit-task"]',
      hint: t(
        "Pick the Sub-Department first: the Assignee list only shows people in the department you chose.",
        "Pilih Sub-Department dahulu: senarai Assignee hanya menunjukkan orang dalam jabatan yang dipilih.",
      ),
      answer: t(
        "Type the description, choose DEMO Field Services, then your own name, High, and a date. Save Task.",
        "Taip penerangan, pilih DEMO Field Services, kemudian nama anda sendiri, High, dan satu tarikh. Save Task.",
      ),
    },
    {
      id: "set-status",
      title: t("Update a status", "Kemas kini status"),
      body: t(
        "The vendor performance report is overdue, so its due date shows in red. It will not make its due date: set its Current Status to Delayed.",
        "Laporan prestasi vendor sudah lewat, jadi tarikh akhirnya berwarna merah. Ia tidak akan siap pada tarikhnya: tetapkan Current Status kepada Delayed.",
      ),
      check: {
        kind: "request",
        method: "PATCH",
        path: /^\/api\/tasks\/[^/]+$/,
        when: (req) => isTask(TASK.vendorReport)(req) && "currentStatus" in (req.body ?? {}),
        validate: (req) =>
          rules([req.body?.currentStatus === "delayed", t("Choose Delayed in the Current Status column.", "Pilih Delayed dalam lajur Current Status.")]),
      },
      target: row(TASK.vendorReport),
      page: "/tasks",
      hint: t(
        "Current Status is the second status column. Its value today is In Progress.",
        "Current Status ialah lajur status kedua. Nilainya sekarang ialah In Progress.",
      ),
    },
    {
      id: "add-remark",
      title: t("Write a remark", "Tulis catatan"),
      body: t(
        "Remarks tell everyone why a task is where it is. On the same row, press the speech bubble and add: Vendor C sent the missing score today.",
        "Catatan memberitahu semua orang mengapa tugasan berada di tahap itu. Pada baris yang sama, tekan ikon belon cakap dan tambah: Vendor C sent the missing score today.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/tasks\/[^/]+\/remarks$/,
        validate: (req) =>
          rules(
            [req.path === `/api/tasks/${TASK.vendorReport}/remarks`, t("Add the remark on the vendor performance report row.", "Tambah catatan pada baris laporan prestasi vendor.")],
            [norm(req.body?.text).length >= 10, t("Write a full sentence, e.g. Vendor C sent the missing score today.", "Tulis ayat penuh, contohnya Vendor C sent the missing score today.")],
          ),
      },
      target: `${row(TASK.vendorReport)} button:has(.lucide-message-square)`,
      page: "/tasks",
    },
    {
      id: "open-detail",
      title: t("Open a task to edit it", "Buka tugasan untuk menyuntingnya"),
      body: t(
        "Close the remarks. To change every field of a task at once, open it: hover over the Site safety audit row and press the pencil at its end.",
        "Tutup catatan. Untuk menukar semua medan tugasan sekaligus, bukanya: halakan tetikus pada baris Site safety audit dan tekan pensel di hujungnya.",
      ),
      check: { kind: "route", path: new RegExp(`^/tasks/${TASK.siteAudit}$`) },
      target: `${row(TASK.siteAudit)} a[href="/tasks/${TASK.siteAudit}"]`,
      page: `/tasks/${TASK.siteAudit}`,
    },
    {
      id: "save-detail",
      title: t("Change the estimate", "Tukar anggaran"),
      body: t(
        "The audit will take longer than planned. Set Total estimated hours to 8 and press Save Task.",
        "Audit akan mengambil masa lebih lama. Tetapkan Total estimated hours kepada 8 dan tekan Save Task.",
      ),
      check: {
        kind: "request",
        method: "PATCH",
        path: /^\/api\/tasks\/[^/]+$/,
        when: isTask(TASK.siteAudit),
        validate: (req) =>
          rules([Number(req.body?.estimatedHours) === 8, t("Total estimated hours should be 8.", "Total estimated hours sepatutnya 8.")]),
      },
      target: '[data-testid="input-estimated-hours"]',
      page: `/tasks/${TASK.siteAudit}`,
    },
    {
      id: "search",
      title: t("Find a task", "Cari tugasan"),
      body: t(
        "Back on the Master List, type pump in the search box.",
        "Kembali ke Senarai Induk, taip pump dalam kotak carian.",
      ),
      check: { kind: "dom", test: () => searchValue().toLowerCase().includes("pump") },
      target: '[data-testid="input-search-tasks"]',
      page: "/tasks",
    },
    {
      id: "who-owns",
      title: t("Read the row", "Baca baris itu"),
      body: t("Who is the Assignee of the pump maintenance schedule?", "Siapakah Assignee bagi jadual penyelenggaraan pam?"),
      check: {
        kind: "choice",
        options: [t("Aisyah Rahman", "Aisyah Rahman"), t("Daniel Lim", "Daniel Lim"), t("Mei Ling Tan", "Mei Ling Tan")],
        correct: 1,
        why: t("Look at the Assignee column of the row you found.", "Lihat lajur Assignee pada baris yang anda temui."),
      },
      page: "/tasks",
      answer: t("Daniel Lim.", "Daniel Lim."),
    },
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "You added a task, moved a status, wrote a remark and edited a task. In real work, update Current Status every week before the department meeting.",
        "Anda telah menambah tugasan, menukar status, menulis catatan dan menyunting tugasan. Dalam kerja sebenar, kemas kini Current Status setiap minggu sebelum mesyuarat jabatan.",
      ),
    ),
  ],
};

/** My Tasks and the dashboard tabs. */
export const myTasksLesson: Lesson = {
  id: "my-tasks",
  module: "tasks",
  title: t("My Tasks and the dashboard", "My Tasks dan papan pemuka"),
  summary: t(
    "Complete your own tasks, split one into sub-tasks, and read Open Actions and Performance.",
    "Lengkapkan tugasan sendiri, pecahkan kepada sub-tugasan, dan baca Open Actions serta Performance.",
  ),
  minutes: 5,
  startPath: "/dashboard",
  steps: [
    goStep(
      "open-my-tasks",
      t("Your own tasks", "Tugasan anda sendiri"),
      t(
        "My Tasks shows only the tasks where you are the Assignee. Open it from the menu.",
        "My Tasks hanya menunjukkan tugasan di mana anda ialah Assignee. Bukanya dari menu.",
      ),
      /^\/dashboard\?(.*&)?tab=my-tasks/,
      { target: 'a[href="/dashboard?tab=my-tasks"]', page: "/dashboard?tab=my-tasks" },
    ),
    {
      id: "complete",
      title: t("Complete a task", "Lengkapkan tugasan"),
      body: t(
        "You finished the safety audit at Block B. Press Complete on its row.",
        "Anda telah menyiapkan audit keselamatan di Block B. Tekan Complete pada barisnya.",
      ),
      check: {
        kind: "request",
        method: "PATCH",
        path: /^\/api\/tasks\/[^/]+$/,
        validate: (req) =>
          rules(
            [req.path === `/api/tasks/${TASK.siteAudit}`, t("That is another task. Complete the Site safety audit, Block B.", "Itu tugasan lain. Lengkapkan Site safety audit, Block B.")],
            [req.body?.currentStatus === "completed", t("Press Complete, not Revert.", "Tekan Complete, bukan Revert.")],
          ),
      },
      target: { selector: "tr", text: "Site safety audit", then: "td:last-child button" },
      page: "/dashboard?tab=my-tasks",
    },
    {
      id: "sub-task",
      title: t("Split a task", "Pecahkan tugasan"),
      body: t(
        "Big tasks are easier to follow in steps. On the Monthly vendor performance report, press Create Sub-Task, write: Collect scores from Vendor A, and press Create Sub-Task.",
        "Tugasan besar lebih mudah diikuti mengikut langkah. Pada Monthly vendor performance report, tekan Create Sub-Task, tulis: Collect scores from Vendor A, dan tekan Create Sub-Task.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/tasks$/,
        validate: (req) =>
          rules(
            [req.body?.parentTaskId === TASK.vendorReport, t("Create the sub-task under the Monthly vendor performance report.", "Cipta sub-tugasan di bawah Monthly vendor performance report.")],
            [norm(req.body?.description).includes("VENDOR A"), t("Describe it: Collect scores from Vendor A.", "Terangkan: Collect scores from Vendor A.")],
          ),
      },
      target: { selector: "tr", text: "Monthly vendor performance report", then: "td:last-child button:last-child" },
      page: "/dashboard?tab=my-tasks",
    },
    {
      id: "open-actions-tab",
      title: t("Actions from meetings", "Tindakan daripada mesyuarat"),
      body: t(
        "Close the dialog. Open the Open Actions tab at the top of the dashboard: it lists actions decided in meetings that are still open.",
        "Tutup dialog. Buka tab Open Actions di bahagian atas papan pemuka: ia menyenaraikan tindakan yang diputuskan dalam mesyuarat yang masih terbuka.",
      ),
      check: { kind: "dom", test: () => tabSelected("Open Actions") },
      target: { selector: '[role="tab"]', text: "Open Actions" },
      page: "/dashboard?tab=my-tasks",
    },
    {
      id: "read-actions",
      title: t("Read the action", "Baca tindakan itu"),
      body: t("Who owns the action to confirm crane hire dates?", "Siapakah pemilik tindakan untuk mengesahkan tarikh sewaan kren?"),
      check: {
        kind: "choice",
        options: [t("You", "Anda"), t("Daniel Lim", "Daniel Lim"), t("Farid Hassan", "Farid Hassan")],
        correct: 1,
        why: t("Read the owner on the crane hire row.", "Baca pemilik pada baris sewaan kren."),
      },
      answer: t("Daniel Lim.", "Daniel Lim."),
    },
    {
      id: "performance-tab",
      title: t("Performance", "Prestasi"),
      body: t(
        "Open the Performance tab. It compares how many tasks each person closed on time.",
        "Buka tab Performance. Ia membandingkan berapa banyak tugasan yang setiap orang selesaikan tepat pada masanya.",
      ),
      check: { kind: "dom", test: () => tabSelected("Performance") },
      target: { selector: '[role="tab"]', text: "Performance" },
    },
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "Start each day on My Tasks: complete what is done and split what is big. Completed tasks move to the archive at the weekly Master Closure.",
        "Mulakan setiap hari di My Tasks: lengkapkan yang sudah siap dan pecahkan yang besar. Tugasan yang lengkap berpindah ke arkib semasa Master Closure mingguan.",
      ),
    ),
  ],
};
