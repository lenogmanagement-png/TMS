import type { Lesson, SandboxRequest } from "../types";
import { dialogHas, goStep, norm, readStep, rules, t, tabSelected, visible } from "./helpers";

type MatEntry = { taskId?: string; description?: string; agendaRef?: string; status?: string };
const matEntries = (req: SandboxRequest): MatEntry[] =>
  Array.isArray(req.body?.value) ? (req.body?.value as MatEntry[]) : [];
const act001 = (req: SandboxRequest) => matEntries(req).find((e) => e.taskId === "ACT-001");

/** Attendance rows on the Meeting Tracker: each list row that holds a status select. */
function attendanceRows(): { name: string; value: string }[] {
  return Array.from(document.querySelectorAll<HTMLLIElement>("li"))
    .map((li) => ({ li, select: li.querySelector<HTMLSelectElement>(":scope > select") }))
    .filter((r): r is { li: HTMLLIElement; select: HTMLSelectElement } => !!r.select)
    .map(({ li, select }) => ({ name: li.innerText ?? "", value: select.value }));
}
const attendanceDone = () => {
  const rows = attendanceRows();
  return (
    rows.length > 0 &&
    rows.every((r) => r.value !== "") &&
    rows.some((r) => r.name.includes("Aisyah Rahman") && r.value === "late") &&
    rows.filter((r) => !r.name.includes("Aisyah Rahman")).every((r) => r.value === "present")
  );
};

/** Running a department meeting: attendance, parking lot, minutes, actions and closure. */
export const meetingLesson: Lesson = {
  id: "meeting",
  module: "meeting",
  title: t("Run a meeting", "Kendalikan mesyuarat"),
  summary: t(
    "Take attendance, park an idea, record a decision as an action, update the action tracker and close the meeting.",
    "Ambil kehadiran, simpan idea di Parking Lot, rekod keputusan sebagai tindakan, kemas kini penjejak tindakan dan tutup mesyuarat.",
  ),
  minutes: 10,
  startPath: "/dashboard",
  presentAs: "admin",
  steps: [
    goStep(
      "open-meeting-tracker",
      t("Open the Meeting Tracker", "Buka Penjejak Mesyuarat"),
      t(
        "The Meeting Tracker is the screen on the wall during the weekly department meeting. In the menu, open Management, then Meeting Tracker.",
        "Penjejak Mesyuarat ialah skrin yang dipaparkan semasa mesyuarat jabatan mingguan. Dalam menu, buka Management, kemudian Meeting Tracker.",
      ),
      /^\/meeting-tracker$/,
      { target: ['[data-testid="nav-meeting-tracker"]', '[data-testid="nav-management-group"]'], page: "/meeting-tracker" },
    ),
    {
      id: "attendance",
      title: t("Take attendance", "Ambil kehadiran"),
      body: t(
        "The list shows your team (DEMO Field Services, picked at the top). Aisyah Rahman came in late; everyone else is here. Set Aisyah Rahman to Late and every other person to Present.",
        "Senarai menunjukkan pasukan anda (DEMO Field Services, dipilih di atas). Aisyah Rahman datang lewat; orang lain semua hadir. Tetapkan Aisyah Rahman kepada Late dan semua orang lain kepada Present.",
      ),
      check: { kind: "dom", test: attendanceDone },
      target: { selector: "li", text: "Aisyah Rahman", then: "select" },
      page: "/meeting-tracker",
      hint: t(
        "Anyone left on Select counts as Absent when the meeting is closed.",
        "Sesiapa yang dibiarkan pada Select dikira Absent apabila mesyuarat ditutup.",
      ),
    },
    {
      id: "open-parking",
      title: t("Park an idea", "Simpan idea di Parking Lot"),
      body: t(
        "Someone suggests bigger safety signs at the main gate. It is a good idea but not for this week. Scroll down to the Parking Lot and press Add to Parking Lot.",
        "Seseorang mencadangkan papan tanda keselamatan yang lebih besar di pintu utama. Idea yang baik tetapi bukan untuk minggu ini. Tatal ke bawah ke Parking Lot dan tekan Add to Parking Lot.",
      ),
      check: { kind: "dom", test: () => dialogHas("Add to Parking Lot") },
      target: '[data-testid="button-create-parked-task-mt"]',
      page: "/meeting-tracker",
    },
    {
      id: "save-parking",
      title: t("Describe the idea", "Terangkan idea itu"),
      body: t(
        "Write: Bigger safety signs at the main gate. Press Save Task.",
        "Tulis: Bigger safety signs at the main gate. Tekan Save Task.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/tasks$/,
        validate: (req) =>
          rules(
            [req.body?.status === "parking_lot", t("Add it from the Parking Lot, not as a task.", "Tambahkannya dari Parking Lot, bukan sebagai tugasan.")],
            [norm(req.body?.description).includes("SIGN"), t("Describe it: Bigger safety signs at the main gate.", "Terangkan: Bigger safety signs at the main gate.")],
          ),
      },
      target: '[data-testid="button-submit-task"]',
    },
    {
      id: "open-minutes",
      title: t("Meeting Minutes", "Minit Mesyuarat"),
      body: t("Open the Meeting Minutes tab at the top.", "Buka tab Meeting Minutes di bahagian atas."),
      check: { kind: "dom", test: () => tabSelected("Meeting Minutes") },
      target: { selector: '[role="tab"]', text: "Meeting Minutes" },
      page: "/meeting-tracker",
    },
    {
      id: "add-minute",
      title: t("Add a row", "Tambah baris"),
      body: t("Each row is one item discussed. Press Add.", "Setiap baris ialah satu perkara yang dibincangkan. Tekan Add."),
      check: { kind: "dom", test: () => visible('textarea[placeholder^="Decision"]') },
      target: { selector: "button", text: "Add" },
    },
    {
      id: "minute-to-action",
      title: t("Turn the decision into an action", "Jadikan keputusan sebagai tindakan"),
      body: t(
        "Agenda Ref: Safety. Discussion: Forklift near miss at the loading bay. Decision: Install a barrier at the loading bay. Owner: Farid Hassan. Tick Create Task, press the Create Task button at the top, then Confirm.",
        "Agenda Ref: Safety. Discussion: Forklift near miss at the loading bay. Decision: Install a barrier at the loading bay. Owner: Farid Hassan. Tanda Create Task, tekan butang Create Task di atas, kemudian Confirm.",
      ),
      check: {
        kind: "request",
        method: "PUT",
        path: /^\/api\/strategic-data\/meeting_tracker_mat_entries$/,
        validate: (req) => {
          const added = matEntries(req).filter((e) => e.taskId !== "ACT-001");
          const entry = added.find((e) => norm(e.description).includes("BARRIER")) ?? added[0];
          return rules(
            [!!entry && norm(entry.description).includes("BARRIER"), t("The Decision should be: Install a barrier at the loading bay.", "Decision sepatutnya: Install a barrier at the loading bay.")],
            [!!entry && norm(entry.agendaRef) === "SAFETY", t("Pick Safety as the Agenda Ref.", "Pilih Safety sebagai Agenda Ref.")],
          );
        },
      },
      target: [
        { selector: "button", text: "Confirm" },
        { selector: "button", text: "Create Task" },
        'textarea[placeholder^="Decision"]',
      ],
      hint: t(
        "Create Task needs an Agenda Ref, a Decision and at least one Owner; it tells you which is missing.",
        "Create Task memerlukan Agenda Ref, Decision dan sekurang-kurangnya seorang Owner; ia memberitahu apa yang tertinggal.",
      ),
    },
    {
      id: "open-mat",
      title: t("Master Action Tracker", "Penjejak Tindakan Induk"),
      body: t(
        "Your decision is now action ACT-002. Open the Master Action Tracker tab.",
        "Keputusan anda kini tindakan ACT-002. Buka tab Master Action Tracker.",
      ),
      check: { kind: "dom", test: () => tabSelected("Master Action Tracker") },
      target: { selector: '[role="tab"]', text: "Master Action Tracker" },
    },
    {
      id: "close-action",
      title: t("Close a finished action", "Tutup tindakan yang selesai"),
      body: t(
        "Daniel reports that ACT-001 is done. Press Edit, set the Status of ACT-001 to Closed, then press Done.",
        "Daniel melaporkan ACT-001 sudah selesai. Tekan Edit, tetapkan Status ACT-001 kepada Closed, kemudian tekan Done.",
      ),
      check: {
        kind: "request",
        method: "PUT",
        path: /^\/api\/strategic-data\/meeting_tracker_mat_entries$/,
        when: (req) => norm(act001(req)?.status) !== "OPEN",
        validate: (req) =>
          rules([norm(act001(req)?.status) === "CLOSED", t("Set the Status of ACT-001 to Closed.", "Tetapkan Status ACT-001 kepada Closed.")]),
      },
      target: [
        { selector: "button", text: "Done" },
        { selector: "button", text: "Edit" },
      ],
    },
    {
      id: "closure",
      title: t("Close the meeting", "Tutup mesyuarat"),
      body: t(
        "At the end, the chair presses Meeting Closure (on the Attendance & PL tab). It files the attendance and the parking lot in the Archive and clears the screen for next week.",
        "Pada akhirnya, pengerusi menekan Meeting Closure (di tab Attendance & PL). Ia memfailkan kehadiran dan Parking Lot dalam Arkib dan mengosongkan skrin untuk minggu depan.",
      ),
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/attendance$/,
        validate: (req) => {
          const entries = (req.body?.entries as { name?: string; status?: string }[] | undefined) ?? [];
          const aisyah = entries.find((e) => String(e.name ?? "").includes("Aisyah Rahman"));
          return rules([aisyah?.status === "late", t("Aisyah Rahman should be marked Late before closing.", "Aisyah Rahman perlu ditanda Late sebelum ditutup.")]);
        },
      },
      target: [
        { selector: "button", text: "Meeting Closure" },
        { selector: '[role="tab"]', text: "Attendance" },
      ],
      answer: t(
        "Open the Attendance & PL tab, check Aisyah Rahman is Late, and press Meeting Closure at the top right.",
        "Buka tab Attendance & PL, pastikan Aisyah Rahman ditanda Late, dan tekan Meeting Closure di atas kanan.",
      ),
    },
    goStep(
      "open-actions-page",
      t("Open Action Items", "Item Tindakan Terbuka"),
      t(
        "Between meetings, everyone follows up from Open Action Items. Open it from the menu, under Task Management.",
        "Antara mesyuarat, semua orang membuat susulan dari Open Action Items. Bukanya dari menu, di bawah Task Management.",
      ),
      /^\/open-actions$/,
      { target: 'a[href="/open-actions"]', page: "/open-actions" },
    ),
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "That is a full meeting: attendance, ideas parked, decisions turned into numbered actions, finished actions closed and the meeting filed. The Parking Lot page in the menu shows the same parking lot outside the meeting.",
        "Itulah mesyuarat lengkap: kehadiran, idea disimpan, keputusan dijadikan tindakan bernombor, tindakan selesai ditutup dan mesyuarat difailkan. Halaman Parking Lot dalam menu menunjukkan Parking Lot yang sama di luar mesyuarat.",
      ),
    ),
  ],
};
