"use client";

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { ZK_BRAND } from "@/lib/constants";

export interface PdfReportParams {
  title: string;
  subtitle: string;
  generatedBy: string;
  summaryCards: { label: string; value: string }[];
  columns: string[];
  rows: (string | number)[][];
  fileName: string;
}

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const res = await fetch(ZK_BRAND.logoPath);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportReportToPdf(params: PdfReportParams): Promise<void> {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Branded Navy Header Band
  doc.setFillColor(26, 54, 93); // #1a365d
  doc.rect(0, 0, pageWidth, 74, "F");

  // Gold accent strip
  doc.setFillColor(212, 175, 55); // #d4af37
  doc.rect(0, 74, pageWidth, 4, "F");

  const logoDataUrl = await loadLogoDataUrl();
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, "PNG", 28, 12, 50, 50);
  }

  const textStartX = logoDataUrl ? 92 : 28;
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text(`${ZK_BRAND.companyName} · ${ZK_BRAND.appName}`, textStartX, 34);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(226, 232, 240);
  doc.text(params.title, textStartX, 52);

  // Right-aligned metadata
  doc.setFontSize(8.5);
  doc.text(
    `Generated: ${new Date().toLocaleString("en-GB")}  |  By: ${params.generatedBy}`,
    pageWidth - 28,
    34,
    { align: "right" }
  );
  doc.text(`${ZK_BRAND.legalEntity}  ·  ${ZK_BRAND.website}`, pageWidth - 28, 52, {
    align: "right",
  });

  // Subtitle
  doc.setTextColor(51, 65, 85);
  doc.setFontSize(10);
  doc.text(params.subtitle, 28, 100);

  // Summary metric boxes
  let tableStartY = 116;
  if (params.summaryCards.length > 0) {
    const gap = 12;
    const count = Math.min(params.summaryCards.length, 5);
    const boxWidth = (pageWidth - 56 - gap * (count - 1)) / count;
    params.summaryCards.slice(0, 5).forEach((card, idx) => {
      const x = 28 + idx * (boxWidth + gap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, 114, boxWidth, 46, 5, 5, "FD");
      doc.setFontSize(8);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(100, 116, 139);
      doc.text(card.label.toUpperCase(), x + 10, 130);
      doc.setFontSize(13);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(26, 54, 93);
      doc.text(String(card.value), x + 10, 149);
    });
    tableStartY = 176;
  }

  autoTable(doc, {
    startY: tableStartY,
    head: [params.columns],
    body: params.rows.map((r) => r.map((c) => String(c ?? ""))),
    theme: "grid",
    margin: { left: 28, right: 28, bottom: 42 },
    styles: {
      fontSize: 8.5,
      cellPadding: 6,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [26, 54, 93],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didDrawPage: (data) => {
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${ZK_BRAND.legalEntity} · Confidential UKVI Sponsor Compliance Report`,
        28,
        pageHeight - 18
      );
      doc.text(
        `Page ${data.pageNumber}`,
        pageWidth - 28,
        pageHeight - 18,
        { align: "right" }
      );
    },
  });

  doc.save(params.fileName.endsWith(".pdf") ? params.fileName : `${params.fileName}.pdf`);
}
