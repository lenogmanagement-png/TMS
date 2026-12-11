import ExcelJS from "exceljs";

type ExportRow = Record<string, string | number | boolean | null | undefined>;

/** Preserve JSON column order and store text as values, never spreadsheet formulas. */
export function createExportWorkbook(rows: ExportRow[], sheetName: string) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (headers.length) {
    sheet.addRow(headers);
    for (const row of rows) {
      sheet.addRow(headers.map((header) => row[header] ?? null));
    }
  }
  return workbook;
}

export async function downloadExcel(
  rows: ExportRow[],
  sheetName: string,
  filename: string,
) {
  const data = await createExportWorkbook(rows, sheetName).xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Let the browser consume the download before releasing its backing bytes.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
