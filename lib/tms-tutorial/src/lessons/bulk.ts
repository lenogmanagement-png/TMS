import { departments } from "../fixtures/people";
import type { Lesson } from "../types";
import { dialogHas, dialogText, readStep, t } from "./helpers";

/** A date `n` days from today as the template's date column takes it. */
function dateIn(n: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
}

type Row = [string, string, string, string, string, string, Date | ""];

/**
 * Builds a practice workbook from the same template the Download Template
 * button gives, filled with DEMO rows, and hands it to the browser as a
 * download. Version 1 carries one mistake (a blank Department) for the
 * learner to find; version 2 is the corrected file. Nothing is uploaded
 * anywhere: the file is built in the browser.
 */
async function downloadPractice(version: 1 | 2): Promise<void> {
  const { createTaskTemplate } = await import("@workspace/task-bulk/workbook");
  const depts = departments().map((d) => ({ id: String(d.id), name: String(d.name), parentId: (d.parentId as string | null) ?? null }));
  const workbook = await createTaskTemplate(depts);
  const sheet = workbook.getWorksheet("Tasks");
  if (!sheet) throw new Error("Template has no Tasks sheet");
  const rows: Row[] = [
    ["DEMO Inspect scaffolding at Block C", "high", "DEMO Operations", "DEMO Field Services", "", "yet_to_start", dateIn(5)],
    ["DEMO Renew site first aid kits", "medium", version === 1 ? "" : "DEMO Operations", version === 1 ? "" : "DEMO Field Services", "", "yet_to_start", dateIn(10)],
    ["DEMO Plan December crew rotation", "low", "DEMO Operations", "DEMO Planning", "", "in_progress", dateIn(14)],
  ];
  rows.forEach((values, i) => {
    values.forEach((v, c) => {
      sheet.getCell(i + 2, c + 1).value = v === "" ? null : v;
    });
  });
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `TMS tutorial practice ${version === 1 ? "1" : "2 corrected"}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const failedRowShown = () => {
  // innerText follows CSS text-transform, so compare without case.
  const text = dialogText().toLowerCase();
  return text.includes("validation preview") && /\bfailed\b/.test(text);
};

/** Bulk upload: many tasks from one Excel file, and how to read its errors. */
export const bulkUploadLesson: Lesson = {
  id: "bulk-upload",
  module: "tasks",
  title: t("Bulk upload from Excel", "Muat naik pukal dari Excel"),
  summary: t(
    "Add many tasks at once from the Excel template, find a mistake and fix it.",
    "Tambah banyak tugasan sekaligus dari templat Excel, cari kesilapan dan betulkannya.",
  ),
  minutes: 6,
  startPath: "/tasks",
  steps: [
    readStep(
      "intro",
      t("Many tasks at once", "Banyak tugasan sekaligus"),
      t(
        "After a planning meeting you may have twenty new tasks. Instead of adding them one by one, fill the Excel template and upload it. TMS checks every row first and creates nothing until every row is right.",
        "Selepas mesyuarat perancangan anda mungkin ada dua puluh tugasan baharu. Daripada menambahnya satu demi satu, isi templat Excel dan muat naiknya. TMS menyemak setiap baris dahulu dan tidak mencipta apa-apa sehingga semua baris betul.",
      ),
    ),
    {
      id: "open-bulk",
      title: t("Open Bulk-Upload", "Buka Bulk-Upload"),
      body: t("On the Master List, press Bulk-Upload.", "Di Senarai Induk, tekan Bulk-Upload."),
      check: { kind: "dom", test: () => dialogHas("Bulk Upload Tasks") },
      target: { selector: "button", text: "Bulk-Upload" },
      page: "/tasks",
    },
    readStep(
      "template",
      t("The template", "Templat"),
      t(
        "Download Template gives an Excel file with dropdowns for Priority, Department, Sub-Department and the statuses, so you pick values instead of typing them. Reference lists what each column accepts. For this lesson we made a filled practice file for you.",
        "Download Template memberi fail Excel dengan senarai pilihan untuk Priority, Department, Sub-Department dan status, jadi anda memilih nilai dan bukan menaipnya. Reference menyenaraikan apa yang diterima setiap lajur. Untuk pelajaran ini kami telah menyediakan fail latihan yang sudah diisi.",
      ),
      { target: { selector: "button", text: "Download Template" } },
    ),
    {
      id: "validate-mistake",
      title: t("Upload the practice file", "Muat naik fail latihan"),
      body: t(
        "Press Download practice file below. Then click the upload area in the dialog, choose the file you downloaded (TMS tutorial practice 1) and press Validate.",
        "Tekan Muat turun fail latihan di bawah. Kemudian klik kawasan muat naik dalam dialog, pilih fail yang dimuat turun (TMS tutorial practice 1) dan tekan Validate.",
      ),
      action: { label: t("Download practice file", "Muat turun fail latihan"), run: () => downloadPractice(1) },
      check: { kind: "dom", test: failedRowShown },
      target: { selector: "button", text: "Validate" },
      page: "/tasks",
    },
    {
      id: "read-error",
      title: t("Read the error", "Baca ralat"),
      body: t(
        "One row failed, so the import is blocked. Which row is it, and what is wrong?",
        "Satu baris gagal, jadi import disekat. Baris yang mana, dan apa yang salah?",
      ),
      check: {
        kind: "choice",
        options: [
          t("Row 2: the priority is not allowed", "Baris 2: keutamaan tidak dibenarkan"),
          t("Row 3: the Department is blank", "Baris 3: Department kosong"),
          t("Row 4: the due date is in the past", "Baris 4: tarikh akhir sudah lepas"),
        ],
        correct: 1,
        why: t("Look for the red row marked Failed and read its message.", "Cari baris merah bertanda Failed dan baca mesejnya."),
      },
      answer: t("Row 3: it has no Department.", "Baris 3: ia tiada Department."),
    },
    {
      id: "import-fixed",
      title: t("Fix it and import", "Betulkan dan import"),
      body: t(
        "In real work you would fix row 3 in Excel. Here, download the corrected file below, press Re-upload, choose TMS tutorial practice 2, press Validate, and then Confirm Import.",
        "Dalam kerja sebenar anda akan membetulkan baris 3 dalam Excel. Di sini, muat turun fail yang telah dibetulkan di bawah, tekan Re-upload, pilih TMS tutorial practice 2, tekan Validate, dan kemudian Confirm Import.",
      ),
      action: { label: t("Download corrected file", "Muat turun fail yang dibetulkan"), run: () => downloadPractice(2) },
      check: {
        kind: "request",
        method: "POST",
        path: /^\/api\/tasks\/bulk$/,
        validate: (req) => {
          const rows = (req.body?.rows as unknown[] | undefined) ?? [];
          return rows.length === 3
            ? []
            : [t("Upload the corrected file with all 3 rows.", "Muat naik fail yang dibetulkan dengan kesemua 3 baris.")];
        },
      },
      target: [
        { selector: "button", text: "Confirm Import" },
        { selector: "button", text: "Re-upload" },
      ],
      page: "/tasks",
    },
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "Three tasks were added in one go. In real work always start from a fresh Download Template: it carries the current list of departments, and an old file may name one that no longer exists.",
        "Tiga tugasan ditambah sekaligus. Dalam kerja sebenar sentiasa mulakan dengan Download Template yang baharu: ia membawa senarai jabatan terkini, dan fail lama mungkin menamakan jabatan yang sudah tiada.",
      ),
    ),
  ],
};
