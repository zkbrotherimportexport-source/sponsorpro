"use client";

import ExcelJS from "exceljs";
import { ZK_BRAND } from "@/lib/constants";

export interface ExcelSheetInput {
  sheetName: string;
  columns: string[];
  rows: (string | number)[][];
}

export async function exportReportToExcel(params: {
  title: string;
  generatedBy: string;
  fileName: string;
  sheets: ExcelSheetInput[];
}): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = `${ZK_BRAND.companyName} SponsorPro`;
  workbook.created = new Date();

  for (const sheetInput of params.sheets) {
    const safeName = sheetInput.sheetName.slice(0, 31).replace(/[\\/?*[\]]/g, "-");
    const sheet = workbook.addWorksheet(safeName, {
      views: [{ state: "frozen", ySplit: 4 }],
    });

    // Title Banner
    const colCount = Math.max(sheetInput.columns.length, 1);
    sheet.mergeCells(1, 1, 1, colCount);
    const titleCell = sheet.getCell(1, 1);
    titleCell.value = `${ZK_BRAND.companyName} (${ZK_BRAND.legalEntity}) — ${params.title}`;
    titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
    titleCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1A365D" },
    };
    titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    sheet.getRow(1).height = 28;

    sheet.mergeCells(2, 1, 2, colCount);
    const metaCell = sheet.getCell(2, 1);
    metaCell.value = `Generated: ${new Date().toLocaleString("en-GB")}  |  Officer: ${params.generatedBy}  |  Website: ${ZK_BRAND.website}`;
    metaCell.font = { italic: true, size: 9, color: { argb: "FF475569" } };
    metaCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF8FAFC" },
    };
    sheet.getRow(2).height = 20;

    // Empty spacer row 3
    sheet.getRow(3).height = 8;

    // Header row 4
    const headerRow = sheet.getRow(4);
    sheetInput.columns.forEach((col, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = col;
      cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1E3A5F" },
      };
      cell.border = {
        bottom: { style: "medium", color: { argb: "FFD4AF37" } },
      };
      cell.alignment = { vertical: "middle", horizontal: "left" };
    });
    headerRow.height = 24;

    // Data rows
    sheetInput.rows.forEach((rowVals, rIdx) => {
      const row = sheet.getRow(5 + rIdx);
      rowVals.forEach((val, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        cell.value = val ?? "";
        cell.font = { size: 10, color: { argb: "FF0F172A" } };
        if (rIdx % 2 === 1) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
        cell.border = {
          bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        };
      });
      row.height = 20;
    });

    // Auto column widths
    sheetInput.columns.forEach((col, idx) => {
      const maxLen = Math.max(
        col.length,
        ...sheetInput.rows.map((r) => String(r[idx] ?? "").length)
      );
      sheet.getColumn(idx + 1).width = Math.min(Math.max(maxLen + 5, 14), 42);
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = params.fileName.endsWith(".xlsx") ? params.fileName : `${params.fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
