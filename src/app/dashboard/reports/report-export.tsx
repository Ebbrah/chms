"use client";

import ExcelJS from "exceljs";
import { Document, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadExcelSheet(
  sheetName: string,
  filename: string,
  columns: { header: string; key: string; width?: number }[],
  rows: Record<string, string | number>[],
) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columns;
  for (const row of rows) sheet.addRow(row);
  const buffer = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    filename,
  );
}

const pdfStyles = StyleSheet.create({
  page: { padding: 18, fontSize: 7 },
  title: { fontSize: 12, marginBottom: 8 },
  header: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#000",
    paddingBottom: 3,
    marginBottom: 2,
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 0.4,
    borderBottomColor: "#999",
    paddingVertical: 2,
  },
  cell: { paddingRight: 3 },
});

export async function downloadPdfTable(
  title: string,
  filename: string,
  headers: string[],
  rows: string[][],
) {
  const colWidth = `${100 / Math.max(headers.length, 1)}%`;
  const doc = (
    <Document>
      <Page size="A4" orientation="landscape" style={pdfStyles.page}>
        <Text style={pdfStyles.title}>{title}</Text>
        <View style={pdfStyles.header}>
          {headers.map((header) => (
            <Text key={header} style={[pdfStyles.cell, { width: colWidth }]}>
              {header}
            </Text>
          ))}
        </View>
        {rows.map((row, index) => (
          <View key={index} style={pdfStyles.row} wrap={false}>
            {row.map((cell, cellIndex) => (
              <Text key={cellIndex} style={[pdfStyles.cell, { width: colWidth }]}>
                {cell}
              </Text>
            ))}
          </View>
        ))}
      </Page>
    </Document>
  );

  const blob = await pdf(doc).toBlob();
  downloadBlob(blob, filename);
}
