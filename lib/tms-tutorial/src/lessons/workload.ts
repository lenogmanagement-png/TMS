import { PERSON } from "../fixtures/people";
import type { Lesson } from "../types";
import { dialogHas, goStep, norm, readStep, rules, t } from "./helpers";

/** Workload Tracker: read the load per person, add routine work, use the calendar. */
export const workloadLesson: Lesson = {
  id: "workload",
  module: "workload",
  title: t("Workload Tracker", "Penjejak Beban Kerja"),
  summary: t(
    "See how many hours each person carries, add routine work and read the activity calendar.",
    "Lihat berapa jam setiap orang pikul, tambah kerja rutin dan baca kalendar aktiviti.",
  ),
  minutes: 6,
  startPath: "/dashboard",
  presentAs: "admin",
  steps: [
    goStep(
      "open-workload",
      t("Open the Workload Tracker", "Buka Penjejak Beban Kerja"),
      t(
        "The Workload Tracker shows how many hours a day each person is committed to. In the menu, open Workload Tracker, then Workload Dashboard.",
        "Penjejak Beban Kerja menunjukkan berapa jam sehari setiap orang komited. Dalam menu, buka Workload Tracker, kemudian Workload Dashboard.",
      ),
      /^\/workload-tracker$/,
      { target: ['a[href="/workload-tracker"]', '[data-testid="nav-workload-tracker"]'], page: "/workload-tracker" },
    ),
    {
      id: "read-total",
      title: t("Read the hours", "Baca jam"),
      body: t(
        "Each bar is one person on the Workload day picked above it. What makes up Total hours / day?",
        "Setiap bar ialah seorang pada Workload day yang dipilih di atasnya. Apakah yang membentuk Total hours / day?",
      ),
      check: {
        kind: "choice",
        options: [
          t("Routine hours plus the task hours of open tasks", "Jam rutin ditambah jam tugasan yang masih terbuka"),
          t("Only hours of tasks due that day", "Hanya jam tugasan yang perlu disiapkan pada hari itu"),
          t("Hours recorded in the meeting attendance", "Jam yang direkodkan dalam kehadiran mesyuarat"),
        ],
        correct: 0,
        why: t("Read the three cards above the chart.", "Baca tiga kad di atas carta."),
      },
      page: "/workload-tracker",
      answer: t(
        "Routine hours plus task hours: a task's estimated hours are spread over the working days until it is due.",
        "Jam rutin ditambah jam tugasan: anggaran jam tugasan diagihkan pada hari bekerja sehingga tarikh akhirnya.",
      ),
    },
    goStep(
      "open-routine",
      t("Routine work", "Kerja rutin"),
      t(
        "Routine work is the job a person does every week that is not a task, such as a daily site walk. Open Routine work update.",
        "Kerja rutin ialah kerja yang dilakukan setiap minggu yang bukan tugasan, contohnya rondaan tapak harian. Buka Routine work update.",
      ),
      /^\/workload-tracker\/routine-work$/,
      { target: 'a[href="/workload-tracker/routine-work"]', page: "/workload-tracker/routine-work" },
    ),
    {
      id: "open-add-routine",
      title: t("Add routine work", "Tambah kerja rutin"),
      body: t(
        "Managers keep this list for their department. For this lesson you are shown as one. Press Add routine work.",
        "Pengurus menyimpan senarai ini untuk jabatan mereka. Dalam pelajaran ini anda dipaparkan sebagai pengurus. Tekan Add routine work.",
      ),
      check: { kind: "dom", test: () => dialogHas("routine work name") },
      target: { selector: "button", text: "Add routine work" },
      page: "/workload-tracker/routine-work",
    },
    {
      id: "save-routine",
      title: t("Fill it in", "Isikan"),
      body: t(
        "Staff full name: Aisyah Rahman. Routine work name: Weekly stock count. Hours per day: 2. Workdays: Friday only (untick the others). Press Save routine work.",
        "Staff full name: Aisyah Rahman. Routine work name: Weekly stock count. Hours per day: 2. Workdays: Jumaat sahaja (nyahtanda yang lain). Tekan Save routine work.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/workload-tracker\/routine-work$/,
        validate: (req) => {
          const b = req.body ?? {};
          const days = Array.isArray(b.weekdays) ? (b.weekdays as number[]) : [];
          return rules(
            [b.staffUserId === PERSON.aisyah, t("Choose Aisyah Rahman as the staff.", "Pilih Aisyah Rahman sebagai kakitangan.")],
            [norm(b.title).includes("STOCK COUNT"), t("Name it Weekly stock count.", "Namakan Weekly stock count.")],
            [Number(b.hoursPerDay) === 2, t("Hours per day should be 2.", "Hours per day sepatutnya 2.")],
            [days.length === 1 && days[0] === 5, t("Tick Friday only.", "Tanda Jumaat sahaja.")],
          );
        },
      },
      target: { selector: "button", text: "Save routine work" },
      hint: t(
        "Every weekday starts ticked. Untick Monday to Thursday so only Friday stays.",
        "Setiap hari bekerja ditanda pada mulanya. Nyahtanda Isnin hingga Khamis supaya hanya Jumaat kekal.",
      ),
      page: "/workload-tracker/routine-work",
    },
    goStep(
      "open-calendar",
      t("Activity Calendar", "Kalendar Aktiviti"),
      t(
        "The calendar shows every open task on its due date. Open Activity Calendar.",
        "Kalendar menunjukkan setiap tugasan terbuka pada tarikh akhirnya. Buka Activity Calendar.",
      ),
      /^\/workload-tracker\/activity-calendar$/,
      { target: 'a[href="/workload-tracker/activity-calendar"]', page: "/workload-tracker/activity-calendar" },
    ),
    readStep(
      "read-calendar",
      t("Pick a day", "Pilih satu hari"),
      t(
        "Press any day with a number on it to list the tasks due then, and press a task to open it. Press Next when you have tried it.",
        "Tekan mana-mana hari yang ada nombor untuk menyenaraikan tugasan yang perlu siap pada hari itu, dan tekan tugasan untuk membukanya. Tekan Seterusnya apabila sudah mencuba.",
      ),
      { page: "/workload-tracker/activity-calendar" },
    ),
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "Before giving someone a new task, check their bar on the Workload Dashboard. Put an estimate on your own tasks so the hours are counted.",
        "Sebelum memberi seseorang tugasan baharu, semak bar mereka di Workload Dashboard. Letakkan anggaran jam pada tugasan anda supaya jamnya dikira.",
      ),
    ),
  ],
};
