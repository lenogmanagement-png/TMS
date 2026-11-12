import ExcelJS from "exceljs";
import { HEADERS, MAX_ROWS, PRIORITIES, STATUSES, type Department, type RawTaskRow } from "./index";
const TEAL = "FF086B56";
const LAST_ROW = MAX_ROWS + 1;

export async function createTaskTemplate(departments: Department[]) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "LENOG Task Management System";
  const sheet = workbook.addWorksheet("Tasks", { views: [{ state: "frozen", ySplit: 1 }], properties: { defaultRowHeight: 30 } });
  sheet.columns = HEADERS.map((header, i) => ({ header, width: [60, 16, 32, 34, 23, 23, 29][i] }));
  sheet.getRow(1).height = 36;
  sheet.addTable({ name: "TaskImport", ref: "A1", headerRow: true, style: { theme: "TableStyleMedium2", showRowStripes: true },
    columns: HEADERS.map((name) => ({ name, filterButton: true })), rows: Array.from({ length: MAX_ROWS }, () => Array(7).fill(null)) });
  const lists = workbook.addWorksheet("Lists", { state: "veryHidden" });
  const parents = departments.filter((d) => !d.parentId);
  // Indexed names avoid invalid Excel names and collisions in department names.
  const addList = (col: number, name: string, values: readonly string[]) => {
    values.forEach((v, i) => { lists.getCell(i + 1, col).value = v; });
    workbook.definedNames.add(`Lists!$${lists.getColumn(col).letter}$1:$${lists.getColumn(col).letter}$${Math.max(1, values.length)}`, name);
  };
  addList(1, "Priorities", PRIORITIES);
  addList(2, "Statuses", STATUSES);
  addList(3, "Departments", parents.map((d) => d.name));
  parents.forEach((d, i) => {
    const rangeName = `Dept_${i + 1}`;
    lists.getCell(i + 1, 4).value = rangeName;
    addList(i + 5, rangeName, departments.filter((s) => s.parentId === d.id).map((s) => s.name));
  });
  addList(4, "DepartmentKeys", parents.map((_, i) => `Dept_${i + 1}`));
  addList(parents.length + 5, "NoSubDepartments", []);
  const dropdown = (formula: string, allowBlank: boolean, prompt: string): ExcelJS.DataValidation => ({ type: "list", allowBlank, formulae: [formula], showErrorMessage: true, errorStyle: "stop", errorTitle: "Invalid selection", error: prompt, showInputMessage: true, promptTitle: "LENOG task input", prompt });
  for (let r = 1; r <= LAST_ROW; r++) {
    for (let c = 1; c <= 7; c++) {
      const cell = sheet.getCell(r, c);
      cell.font = { name: "Calibri", size: 11, color: { argb: r === 1 ? "FFFFFFFF" : "FF183B35" }, bold: r === 1 };
      cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
      cell.border = { bottom: { style: "thin", color: { argb: "FFD9E8E3" } } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: r === 1 ? TEAL : r % 2 === 0 ? "FFF0F8F5" : "FFFFFFFF" } };
    }
    if (r === 1) continue;
    sheet.getCell(r, 2).dataValidation = dropdown("Priorities", true, "Choose low, medium or high. Blank defaults to medium.");
    sheet.getCell(r, 3).dataValidation = dropdown("Departments", false, "Choose an existing Department.");
    sheet.getCell(r, 4).dataValidation = dropdown(`INDIRECT(IFERROR(INDEX(DepartmentKeys,MATCH($C${r},Departments,0)),"NoSubDepartments"))`, true, "Choose a Sub-Department for the Department in column C. Re-select after changing Department.");
    for (const c of [5, 6]) sheet.getCell(r, c).dataValidation = dropdown("Statuses", true, "Choose a listed status, or leave blank for none.");
    const date = sheet.getCell(r, 7);
    date.numFmt = "dd/mm/yyyy";
    date.dataValidation = { type: "date", operator: "between", allowBlank: true, formulae: [new Date(Date.UTC(1900, 0, 1)), new Date(Date.UTC(9999, 11, 31))], showErrorMessage: true, errorStyle: "stop", errorTitle: "Invalid date", error: "Enter a valid calendar date as DD/MM/YYYY.", showInputMessage: true, promptTitle: "Due Date (optional)", prompt: "Enter DD/MM/YYYY, for example 30/04/2026." };
  }
  const instructions = workbook.addWorksheet("Instructions");
  instructions.columns = [{ width: 29 }, { width: 105 }];
  const lines = [
    ["LENOG • Task bulk upload", "Enter tasks on the Tasks sheet. Row 1 is the header; data starts in row 2. No sample task is pre-filled."],
    ["Workflow", "Save as .xlsx, upload, review validation and every mapped field, then Confirm Import. Nothing is created during preview. Any invalid row blocks the whole import."],
    ["Capacity", `Up to ${MAX_ROWS} tasks per file. Blank rows are ignored. Download a fresh template for current department options.`],
    ["Description (required)", "Enter the complete task description. Line breaks and commas are supported."],
    ["Priority", "Choose low, medium or high. Blank defaults to medium."],
    ["Department (required)", "Choose an existing top-level department from the dropdown."],
    ["Sub-Department", "Optional. Options depend on Department. If Department changes, clear or re-select Sub-Department. The importer verifies the relationship again."],
    ["Previous / Current Status", `Optional, independently: ${STATUSES.join(", ")}. Blank stores no status.`],
    ["Due Date", "Optional. Enter a real date as DD/MM/YYYY (for example 30/04/2026). Excel date cells are supported, including the 1904 date system. Text dates must use DD/MM/YYYY."],
    ["Compatibility", "Keep the seven headers in row 1. Columns may be reordered; mapping uses header names. Do not add merged cells, formulas, or extra columns. Legacy CSV files remain supported."],
    ["Department storage", "TMS stores a single departmentId: Sub-Department when selected, otherwise Department. The parent Department is derived from the existing hierarchy."],
  ];
  lines.forEach((line, i) => {
    const row = instructions.addRow(line); row.height = i === 0 ? 42 : 48;
    row.eachCell((cell) => { cell.font = { name: "Calibri", size: 11, bold: i === 0, color: { argb: i === 0 ? "FFFFFFFF" : "FF183B35" } }; cell.alignment = { wrapText: true, vertical: "middle" }; if (i === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL } }; });
  });
  return workbook;
}

// Read complete CSV records so quoted line breaks, escaped quotes, and physical row numbers survive.
function readCSV(text: string): { rowNum: number; cells: unknown[] }[] {
  const rows: { rowNum: number; cells: unknown[] }[] = [];
  let cells: string[] = [], value = "", quoted = false, line = 1, start = 1;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (c === "," && !quoted) { cells.push(value); value = ""; }
    else if ((c === "\r" || c === "\n") && !quoted) {
      cells.push(value); rows.push({ rowNum: start, cells }); cells = []; value = "";
      if (c === "\r" && text[i + 1] === "\n") i++;
      start = ++line;
    } else { value += c; if (c === "\n") line++; }
  }
  if (quoted) throw new Error(`Row ${start}: Unclosed CSV quote. Close the quoted value or use the Excel template.`);
  if (value || cells.length) { cells.push(value); rows.push({ rowNum: start, cells }); }
  return rows;
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return "(invalid Excel date)";
    return `${String(value.getUTCDate()).padStart(2, "0")}/${String(value.getUTCMonth() + 1).padStart(2, "0")}/${value.getUTCFullYear()}`;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value).trim();
  // Deliberately reject formulas (including cached results), hyperlinks and error cells.
  return "(unsupported cell value: use plain text or a date, not a formula)";
}

export async function readTaskFile(data: ArrayBuffer, filename: string): Promise<RawTaskRow[]> {
  if (data.byteLength > 10 * 1024 * 1024) throw new Error("File exceeds 10 MB. Split it into smaller files.");
  let date1904 = false;
  let records: { rowNum: number; cells: unknown[] }[];
  if (/\.csv$/i.test(filename)) records = readCSV(new TextDecoder("utf-8", { fatal: true }).decode(data));
  else if (/\.xlsx$/i.test(filename)) {
    const workbook = new ExcelJS.Workbook();
    try { await workbook.xlsx.load(data); }
    catch { throw new Error("Could not read the Excel workbook. Save a valid .xlsx file using a fresh template and upload again."); }
    date1904 = !!workbook.properties.date1904;
    const sheet = workbook.getWorksheet("Tasks") ?? workbook.worksheets.find((s) => !["Instructions", "Lists"].includes(s.name));
    if (!sheet) throw new Error("Tasks sheet is missing. Use a fresh template.");
    if (sheet.rowCount > 10000 || sheet.columnCount > 100) throw new Error("Worksheet is too large. Use a fresh template with at most 1,000 tasks.");
    records = [];
    sheet.eachRow({ includeEmpty: true }, (row, rowNum) => {
      const cells = Array.from({ length: sheet.columnCount }, (_, i) => {
        const cell = row.getCell(i + 1);
        if (cell.isMerged) throw new Error(`Row ${rowNum}, column ${i + 1}: Unmerge cells before uploading.`);
        if (cell.type === ExcelJS.ValueType.Formula || cell.type === ExcelJS.ValueType.Error || cell.type === ExcelJS.ValueType.Hyperlink)
          throw new Error(`Row ${rowNum}, column ${i + 1}: ${JSON.stringify(cell.formula || cell.text)} — replace formulas, errors, and hyperlinks with plain values.`);
        // ExcelJS cannot represent Excel's fictitious 29/02/1900 as a real JS date.
        if (cell.value instanceof Date && cell.value.getUTCFullYear() === 1900 && cell.value.getUTCMonth() === 1 && cell.value.getUTCDate() === 28)
          throw new Error(`Row ${rowNum}, column ${i + 1}: Dates near Excel's 1900 leap-day anomaly are unsupported. Enter the date as DD/MM/YYYY text.`);
        if (cell.value && typeof cell.value === "object" && !(cell.value instanceof Date))
          throw new Error(`Row ${rowNum}, column ${i + 1}: Unsupported cell value — enter plain text or a date.`);
        return cell.value;
      });
      records.push({ rowNum, cells });
    });
  } else throw new Error("Unsupported file type. Upload .xlsx or .csv.");
  const header = records.shift();
  if (!header || header.rowNum !== 1) throw new Error("Put the seven column headers in row 1.");
  const names = header.cells.map((v) => cellText(v).toLowerCase().trim());
  const expected = HEADERS.map((v) => v.toLowerCase());
  // Accept the unambiguous short date header used by some older exports.
  const dateIndex = names.indexOf("due date");
  if (dateIndex >= 0) names[dateIndex] = expected[6];
  const missing = expected.filter((v) => !names.includes(v));
  const duplicates = names.filter((v, i) => v && names.indexOf(v) !== i);
  const unknown = names.filter((v) => v && !expected.includes(v));
  if (missing.length || duplicates.length || unknown.length)
    throw new Error(`Header row 1: ${[missing.length && `Missing columns: ${missing.join(", ")}`, duplicates.length && `Duplicate columns: ${duplicates.join(", ")}`, unknown.length && `Unknown columns: ${unknown.join(", ")}`].filter(Boolean).join(". ")}. Use a fresh template.`);
  const indices = expected.map((v) => names.indexOf(v));
  const rows: RawTaskRow[] = [];
  for (const record of records) {
    const cells = record.cells.map(cellText);
    if (cells.every((v) => !v)) continue;
    // Only the exact legacy instruction marker is ignored; descriptions beginning # are tasks.
    if (cells[0]?.startsWith("# Previous Status & Current Status valid values:") && cells.slice(1).every((v) => !v)) continue;
    if (cells.some((v, i) => v && !indices.includes(i))) throw new Error(`Row ${record.rowNum}: Data outside the seven named columns. Move it under the correct header.`);
    const dateValue = record.cells[indices[6]];
    if (typeof dateValue === "number" && Number.isFinite(dateValue)) {
      const serial = Math.floor(dateValue);
      if (!date1904 && serial === 60) cells[indices[6]] = "29/02/1900"; // deliberately rejected as an impossible calendar date
      else {
        const days = date1904 ? serial : serial - (serial > 60 ? 1 : 0);
        cells[indices[6]] = cellText(new Date(Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 31) + days * 86400000));
      }
    }
    rows.push({ rowNum: record.rowNum, values: indices.map((i) => cells[i] || "") });
  }
  if (rows.length > MAX_ROWS) throw new Error(`Import at most ${MAX_ROWS} tasks per file.`);
  return rows;
}
