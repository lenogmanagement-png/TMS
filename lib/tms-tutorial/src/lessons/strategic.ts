import type { Lesson, SandboxRequest } from "../types";
import { dialogHas, goStep, norm, readStep, rules, t } from "./helpers";

type ApRow = { apId?: string; okrId?: string; description?: string; assignee?: string; weightage?: unknown; progress?: unknown };
const apRows = (req: SandboxRequest): ApRow[] => (Array.isArray(req.body?.value) ? (req.body?.value as ApRow[]) : []);
const ap = (req: SandboxRequest, id: string) => apRows(req).find((r) => r.apId === id);
const SEEDED_APS = new Set(["OPS-AP-001", "OPS-AP-002"]);

const expand = 'button[aria-label="Expand Strategic Goal Tracker"]';

/** Strategic Goal Tracker: how goals break down into department work, and keeping it up to date. */
export const strategicLesson: Lesson = {
  id: "strategic",
  module: "strategic",
  title: t("Strategic Goal Tracker", "Penjejak Matlamat Strategik"),
  summary: t(
    "Follow a company goal down to department objectives, key results and action plans, then update and add an action plan.",
    "Ikuti matlamat syarikat hingga ke objektif jabatan, hasil utama dan pelan tindakan, kemudian kemas kini dan tambah pelan tindakan.",
  ),
  minutes: 8,
  startPath: "/dashboard",
  steps: [
    readStep(
      "intro",
      t("Four levels", "Empat peringkat"),
      t(
        "Company goals (Strategic Goals, SG) are set by management. Each department turns them into its own objectives (DSO). Each DSO is measured by Objective Key Results (OKR), and each OKR is delivered through Action Plans (AP) owned by people. Progress flows upward.",
        "Matlamat syarikat (Strategic Goals, SG) ditetapkan oleh pengurusan. Setiap jabatan menukarnya kepada objektif sendiri (DSO). Setiap DSO diukur dengan Objective Key Results (OKR), dan setiap OKR dicapai melalui Action Plans (AP) yang dimiliki oleh individu. Kemajuan mengalir ke atas.",
      ),
    ),
    goStep(
      "open-sg",
      t("Company goals", "Matlamat syarikat"),
      t("In the menu, open Strategic Goal Tracker.", "Dalam menu, buka Strategic Goal Tracker."),
      /^\/strategic-goal-tracker$/,
      { target: '[data-testid="nav-strategic-goal-tracker"]', page: "/strategic-goal-tracker" },
    ),
    {
      id: "read-sg",
      title: t("Read the goals", "Baca matlamat"),
      body: t("Which company goal is At Risk?", "Matlamat syarikat yang manakah At Risk?"),
      check: {
        kind: "choice",
        options: [
          t("Zero lost time injuries across all sites", "Zero lost time injuries across all sites"),
          t("Collect every invoice within 60 days", "Collect every invoice within 60 days"),
        ],
        correct: 1,
        why: t("Look at the Status column: one is On Track, one is At Risk.", "Lihat lajur Status: satu On Track, satu At Risk."),
      },
      page: "/strategic-goal-tracker",
      answer: t("SG-DEMO-02, Collect every invoice within 60 days.", "SG-DEMO-02, Collect every invoice within 60 days."),
    },
    goStep(
      "open-dso",
      t("Department objectives", "Objektif jabatan"),
      t(
        "Open Department Strategic Objective under Strategic Goal Tracker in the menu (press the small arrow to show it).",
        "Buka Department Strategic Objective di bawah Strategic Goal Tracker dalam menu (tekan anak panah kecil untuk memaparkannya).",
      ),
      /^\/strategic-goal-tracker\/dso$/,
      { target: ['[data-testid="nav-dso"]', expand], page: "/strategic-goal-tracker/dso" },
    ),
    {
      id: "read-dso",
      title: t("Follow the link up", "Ikuti pautan ke atas"),
      body: t(
        "Which company goal does OPS-DSO-001 (DEMO Operations) support? Read its Primary SG.",
        "Matlamat syarikat manakah yang disokong oleh OPS-DSO-001 (DEMO Operations)? Baca Primary SG.",
      ),
      check: {
        kind: "choice",
        options: [t("SG-DEMO-01", "SG-DEMO-01"), t("SG-DEMO-02", "SG-DEMO-02"), t("None", "Tiada")],
        correct: 0,
      },
      page: "/strategic-goal-tracker/dso",
      answer: t("SG-DEMO-01, Zero lost time injuries.", "SG-DEMO-01, Zero lost time injuries."),
    },
    goStep(
      "open-ap",
      t("Action Plans", "Pelan Tindakan"),
      t(
        "OKRs sit between the two (Objective Key Result in the menu). Now open Action Plan, where the day to day work is.",
        "OKR berada di antara keduanya (Objective Key Result dalam menu). Sekarang buka Action Plan, tempat kerja harian.",
      ),
      /^\/strategic-goal-tracker\/action-plan$/,
      { target: ['[data-testid="nav-action-plan"]', expand], page: "/strategic-goal-tracker/action-plan" },
    ),
    {
      id: "update-progress",
      title: t("Update your progress", "Kemas kini kemajuan anda"),
      body: t(
        "The audit checklist (OPS-AP-001) is yours and is now 80% done. Type 80 in its Progress box, press Enter and confirm with Yes, update it.",
        "Senarai semak audit (OPS-AP-001) milik anda dan kini 80% siap. Taip 80 dalam kotak Progress, tekan Enter dan sahkan dengan Yes, update it.",
      ),
      check: {
        kind: "request",
        method: "PUT",
        path: /^\/api\/strategic-data\/ap_rows$/,
        when: (req) => Number(ap(req, "OPS-AP-001")?.progress) !== 60,
        validate: (req) =>
          rules([Number(ap(req, "OPS-AP-001")?.progress) === 80, t("Set the progress of OPS-AP-001 to 80.", "Tetapkan kemajuan OPS-AP-001 kepada 80.")]),
      },
      target: '[data-ap-row-id="tut-ap-1"] input[type="number"]',
      page: "/strategic-goal-tracker/action-plan",
    },
    {
      id: "open-add-ap",
      title: t("Add an action plan", "Tambah pelan tindakan"),
      body: t(
        "OPS-OKR-002 (train every crew on the new checklist) has no action plan yet. Press Add Action Plan.",
        "OPS-OKR-002 (latih setiap krew dengan senarai semak baharu) belum ada pelan tindakan. Tekan Add Action Plan.",
      ),
      check: { kind: "dom", test: () => dialogHas("Add Action Plan") },
      target: { selector: "button", text: "Add Action Plan" },
      page: "/strategic-goal-tracker/action-plan",
    },
    {
      id: "save-ap",
      title: t("Fill in the plan", "Isi pelan"),
      body: t(
        "OKR ID: OPS-OKR-002. Description: Run checklist training for the field crew. Assignee: yourself. Due Date: any day next month. Weightage: 100. Priority: High. Press Add Action Plan.",
        "OKR ID: OPS-OKR-002. Description: Run checklist training for the field crew. Assignee: diri anda. Due Date: mana-mana hari bulan depan. Weightage: 100. Priority: High. Tekan Add Action Plan.",
      ),
      check: {
        kind: "request",
        method: "PUT",
        path: /^\/api\/strategic-data\/ap_rows$/,
        when: (req) => apRows(req).some((r) => !SEEDED_APS.has(String(r.apId))),
        validate: (req, memory) => {
          const added = apRows(req).find((r) => !SEEDED_APS.has(String(r.apId)));
          return rules(
            [added?.okrId === "OPS-OKR-002", t("Pick OPS-OKR-002 as the OKR ID.", "Pilih OPS-OKR-002 sebagai OKR ID.")],
            [norm(added?.description).includes("TRAINING"), t("Describe it: Run checklist training for the field crew.", "Terangkan: Run checklist training for the field crew.")],
            [added?.assignee === memory.learnerId, t("Pick yourself as the Assignee.", "Pilih diri anda sebagai Assignee.")],
            [Number(added?.weightage) === 100, t("Weightage should be 100: it is the only plan under this OKR.", "Weightage sepatutnya 100: ia satu-satunya pelan di bawah OKR ini.")],
          );
        },
      },
      target: { selector: '[role="dialog"] button[type="submit"]', text: "Add Action Plan" },
      hint: t(
        "The weightages of the plans under one OKR add up to 100.",
        "Jumlah weightage pelan di bawah satu OKR ialah 100.",
      ),
    },
    readStep(
      "wrap-up",
      t("Done", "Selesai"),
      t(
        "Your 80% moved the OKR and the DSO above it. Update the progress of your own action plans every week; the managers read the goals from there.",
        "80% anda menggerakkan OKR dan DSO di atasnya. Kemas kini kemajuan pelan tindakan anda setiap minggu; pengurus membaca matlamat dari situ.",
      ),
    ),
  ],
};
