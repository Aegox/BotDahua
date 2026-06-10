/**
 * Genera un archivo .xlsx con los registros de asistencia.
 */
const ExcelJS = require("exceljs");
const path = require("path");
const os = require("os");
const dahua = require("./dahua");

async function generarExcel(registros, etiqueta) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Asistencia");

  ws.columns = [
    { header: "Fecha/Hora", key: "hora", width: 16 },
    { header: "Nombre", key: "nombre", width: 24 },
    { header: "UserID", key: "userid", width: 10 },
    { header: "Metodo", key: "metodo", width: 14 },
    { header: "Tipo", key: "tipo", width: 10 },
    { header: "Estado", key: "estado", width: 14 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1F3A5F" },
  };
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };

  for (const r of registros) {
    const ok = r.Status === "1";
    ws.addRow({
      hora: dahua.fmtFechaHora(r.CreateTime),
      nombre: r.CardName || (ok ? "?" : "(no reconocido)"),
      userid: r.UserID || "-",
      metodo: dahua.metodoNombre(r.Method),
      tipo: r.Type || "",
      estado: ok ? "OK" : `FALLO (${r.ErrorCode || ""})`,
    });
  }

  const safe = String(etiqueta).replace(/[^\w-]/g, "_");
  const archivo = path.join(os.tmpdir(), `asistencia_${safe}_${Date.now()}.xlsx`);
  await wb.xlsx.writeFile(archivo);
  return archivo;
}

module.exports = { generarExcel };
