/**
 * Bot de asistencia Dahua por WhatsApp (con comandos)
 * ---------------------------------------------------
 * Escucha los comandos que TE ENVIAS A TI MISMO en WhatsApp y responde con
 * los datos del huellero. Envia /ayuda para ver la lista.
 *
 * Requiere Node 18+. Mantenlo corriendo (servicio o ventana abierta).
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const cron = require("node-cron");
const { MessageMedia } = require("whatsapp-web.js");

const wa = require("./whatsapp");
const dahua = require("./dahua");
const { generarExcel } = require("./excel");

const WA_PHONE = process.env.WA_PHONE || "57XXXXXXXXXX"; // tu numero, sin el +
const RUN_TIME = process.env.RUN_TIME || "30 7 * * *";   // reporte diario (cron)
const POLL_SEG = parseInt(process.env.POLL_SEG || "20", 10);

const LOG_FILE = path.join(__dirname, "bot.log");
function log(...a) {
  const l = `${new Date().toISOString()}  ${a.join(" ")}`;
  console.log(l);
  try {
    fs.appendFileSync(LOG_FILE, l + "\n");
  } catch (_) {}
}

// --- Estado (interruptores) ---
let autoEnvio = false;   // avisos en tiempo real de cada nueva marcacion
let enviarExcel = false; // si esta ON, /datos manda tambien el Excel
let ultimoRecNo = 0;

const AYUDA = [
  "Comandos disponibles:",
  "",
  "/hoy  -> marcaciones de hoy (con fallidas)",
  "/datos(15 dias)  -> ultimos 15 dias",
  "/datos(2026-06-10)  -> un dia",
  "/datos(2026-06-01, 2026-06-10)  -> rango",
  "/datos(7)  -> buscar por UserID 7",
  "/datos(Sebastian)  -> buscar por nombre",
  "",
  "/excel on  -> que /datos tambien envie el archivo Excel",
  "/excel off  -> solo texto",
  "/auto on  -> avisarme cada nueva marcacion en tiempo real",
  "/auto off  -> desactivar avisos",
  "/estado  -> ver estado del bot",
  "/ayuda  -> esta ayuda",
].join("\n");

// ----------------------------------------------------------------------
function parseComando(body) {
  const m = body.match(/^\/(\w+)\s*(?:\(([^)]*)\)|\s+(.*))?$/s);
  if (!m) return null;
  return { cmd: m[1].toLowerCase(), arg: (m[2] ?? m[3] ?? "").trim() };
}

// Envia texto largo partido en varios mensajes (WhatsApp corta los muy largos)
async function enviarTextoLargo(chat, texto) {
  const LIM = 3500;
  if (texto.length <= LIM) {
    await chat.sendMessage(texto);
    return;
  }
  const lineas = texto.split("\n");
  let buf = "";
  for (const ln of lineas) {
    if ((buf + ln + "\n").length > LIM && buf) {
      await chat.sendMessage(buf.trimEnd());
      buf = "";
    }
    buf += ln + "\n";
  }
  if (buf.trim()) await chat.sendMessage(buf.trimEnd());
}

async function maxRecNoReciente() {
  const fin = dahua.ahoraEpoch();
  const regs = await dahua.consultarRegistros(fin - 3600, fin);
  return regs.reduce((mx, r) => Math.max(mx, parseInt(r.RecNo) || 0), 0);
}

async function manejarComando(chat, cmd, arg) {
  switch (cmd) {
    case "ayuda":
    case "help":
    case "start":
      return chat.sendMessage(AYUDA);

    case "hoy":
    case "today": {
      const { inicio, fin } = dahua.rangoHoy();
      const regs = await dahua.consultarRegistros(inicio, fin);
      return enviarTextoLargo(chat, dahua.detalleTexto(regs, "Asistencia de hoy"));
    }

    case "datos":
    case "getalldata": {
      const q = dahua.interpretarArg(arg);
      let regs = await dahua.consultarRegistros(q.inicio, q.fin);
      regs = dahua.filtrar(regs, q.filtro);
      await enviarTextoLargo(chat, dahua.detalleTexto(regs, `Asistencia: ${q.etiqueta}`));
      if (enviarExcel) {
        const archivo = await generarExcel(regs, q.etiqueta);
        const media = MessageMedia.fromFilePath(archivo);
        await chat.sendMessage(media, { caption: `Excel: ${q.etiqueta} (${regs.length} registros)` });
        try {
          fs.unlinkSync(archivo);
        } catch (_) {}
      }
      return;
    }

    case "excel":
    case "downloaddata": {
      const a = (arg || "").toLowerCase();
      if (a.startsWith("on") || a.startsWith("activ")) {
        enviarExcel = true;
        return chat.sendMessage("Envio de Excel ACTIVADO. Ahora /datos tambien manda el archivo.");
      }
      if (a.startsWith("off") || a.startsWith("desactiv")) {
        enviarExcel = false;
        return chat.sendMessage("Envio de Excel DESACTIVADO. /datos solo enviara texto.");
      }
      return chat.sendMessage(`Envio de Excel: ${enviarExcel ? "ON" : "OFF"}\nUsa: /excel on  o  /excel off`);
    }

    case "auto": {
      const a = (arg || "").toLowerCase();
      if (a.startsWith("on") || a.startsWith("activ")) {
        ultimoRecNo = await maxRecNoReciente();
        autoEnvio = true;
        return chat.sendMessage("Envio automatico ACTIVADO. Te aviso cada nueva marcacion.");
      }
      if (a.startsWith("off") || a.startsWith("desactiv")) {
        autoEnvio = false;
        return chat.sendMessage("Envio automatico DESACTIVADO.");
      }
      return chat.sendMessage("Usa: /auto on  o  /auto off");
    }

    case "estado":
    case "status": {
      let n = "?";
      try {
        const { inicio, fin } = dahua.rangoHoy();
        const regs = await dahua.consultarRegistros(inicio, fin);
        n = regs.filter((r) => r.Status === "1").length;
      } catch (_) {}
      return chat.sendMessage(
        `Estado del bot:\n- Avisos en tiempo real: ${autoEnvio ? "ON" : "OFF"}\n- Envio de Excel: ${enviarExcel ? "ON" : "OFF"}\n- Marcaciones validas hoy: ${n}\n- Reporte diario: ${RUN_TIME}`
      );
    }

    default:
      return chat.sendMessage(`Comando no reconocido: /${cmd}\n\n${AYUDA}`);
  }
}

// Escucha mensajes (incluye los que te envias a ti mismo: fromMe=true)
wa.client.on("message_create", async (msg) => {
  try {
    const body = (msg.body || "").trim();
    if (!body.startsWith("/")) return;
    const parsed = parseComando(body);
    if (!parsed) return;
    log(`Comando recibido: ${body}`);
    const chat = await msg.getChat();
    await manejarComando(chat, parsed.cmd, parsed.arg);
  } catch (e) {
    log("Error procesando comando:", e.message);
    try {
      (await msg.getChat()).sendMessage("Error: " + e.message);
    } catch (_) {}
  }
});

// ----------------------------------------------------------------------
// Avisos en tiempo real (polling)
// ----------------------------------------------------------------------
async function pollNuevos() {
  if (!autoEnvio) return;
  try {
    const fin = dahua.ahoraEpoch();
    const regs = await dahua.consultarRegistros(fin - 3600, fin);
    const nuevos = regs.filter((r) => (parseInt(r.RecNo) || 0) > ultimoRecNo);
    if (nuevos.length) {
      ultimoRecNo = regs.reduce((mx, r) => Math.max(mx, parseInt(r.RecNo) || 0), ultimoRecNo);
      for (const r of nuevos) {
        await wa.enviar(WA_PHONE, "Nueva marcacion:\n" + dahua.lineaRegistro(r));
      }
    }
  } catch (e) {
    log("Error en poll:", e.message);
  }
}
setInterval(pollNuevos, POLL_SEG * 1000);

// ----------------------------------------------------------------------
// Reporte diario automatico (resumen corto)
// ----------------------------------------------------------------------
cron.schedule(RUN_TIME, async () => {
  try {
    const { inicio, fin } = dahua.rangoHoy();
    const regs = await dahua.consultarRegistros(inicio, fin);
    await wa.enviar(WA_PHONE, dahua.resumenTexto(regs, "Reporte diario"));
  } catch (e) {
    log("Error reporte diario:", e.message);
  }
});

// ----------------------------------------------------------------------
(async () => {
  log("=== Bot Dahua iniciado ===");
  await wa.listo;
  log("WhatsApp listo. Envia /ayuda desde tu propio chat para ver comandos.");
})();
