import type { Lesson } from "../types";
import { goStep, readStep, t } from "./helpers";

const params = '[data-testid="nav-parameters-group"]';

/** Organisation screens, read only: who heads what, the departments, and job roles. */
export const organisationLesson: Lesson = {
  id: "organisation",
  module: "organisation",
  title: t("Org Chart, Departments and Job Roles", "Carta Organisasi, Jabatan dan Peranan Kerja"),
  summary: t(
    "Find who heads a department, a department's short code, and the grade of a job role.",
    "Cari ketua jabatan, kod ringkas jabatan, dan gred sesuatu peranan kerja.",
  ),
  minutes: 4,
  startPath: "/dashboard",
  steps: [
    goStep(
      "open-org-chart",
      t("Org Chart", "Carta Organisasi"),
      t("In the menu, under Organisation, open Org Chart.", "Dalam menu, di bawah Organisation, buka Org Chart."),
      /^\/parameters\/org-chart$/,
      { target: '[data-testid="nav-org-chart"]', page: "/parameters/org-chart" },
    ),
    {
      id: "read-org-chart",
      title: t("Who heads Finance?", "Siapa ketua Kewangan?"),
      body: t("Find the DEMO Finance box. Who heads it?", "Cari kotak DEMO Finance. Siapakah ketuanya?"),
      check: {
        kind: "choice",
        options: [t("Farid Hassan", "Farid Hassan"), t("Mei Ling Tan", "Mei Ling Tan"), t("Ravi Kumar", "Ravi Kumar")],
        correct: 1,
      },
      page: "/parameters/org-chart",
      answer: t("Mei Ling Tan.", "Mei Ling Tan."),
    },
    goStep(
      "open-departments",
      t("Departments", "Jabatan"),
      t(
        "Open Parameters in the menu, then Departments.",
        "Buka Parameters dalam menu, kemudian Departments.",
      ),
      /^\/parameters\/departments$/,
      { target: ['[data-testid="nav-departments"]', params], page: "/parameters/departments" },
    ),
    {
      id: "read-departments",
      title: t("Short codes", "Kod ringkas"),
      body: t(
        "Every department has a short code used in DCT and Strategic Goal numbers. What is the code of DEMO Finance?",
        "Setiap jabatan ada kod ringkas yang digunakan dalam nombor DCT dan Matlamat Strategik. Apakah kod DEMO Finance?",
      ),
      check: { kind: "choice", options: [t("FIN", "FIN"), t("FNC", "FNC"), t("OPS", "OPS")], correct: 0 },
      page: "/parameters/departments",
      answer: t("FIN, as in FIN-DSO-001.", "FIN, seperti dalam FIN-DSO-001."),
    },
    goStep(
      "open-job-role",
      t("Job roles", "Peranan kerja"),
      t("Under Parameters, open Job Role.", "Di bawah Parameters, buka Job Role."),
      /^\/parameters\/job-role$/,
      { target: ['a[href="/parameters/job-role"]', params], page: "/parameters/job-role" },
    ),
    {
      id: "read-job-role",
      title: t("Read a grade", "Baca gred"),
      body: t("What grade is the DEMO Operations Manager?", "Apakah gred DEMO Operations Manager?"),
      check: { kind: "choice", options: [t("E1", "E1"), t("E2", "E2"), t("N1", "N1")], correct: 1 },
      page: "/parameters/job-role",
      answer: t("E2.", "E2."),
    },
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "These lists are kept by the administrators. If your department, position or grade is wrong, ask your administrator to correct it.",
        "Senarai ini diselenggara oleh pentadbir. Jika jabatan, jawatan atau gred anda salah, minta pentadbir membetulkannya.",
      ),
    ),
  ],
};
