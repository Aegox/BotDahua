/**
 * Modulo Dahua: consulta de registros, interpretacion de argumentos y formateo.
 */
require("dotenv").config();
const DigestFetch = require("digest-fetch").default || require("digest-fetch");

const DEVICE_IP = process.env.DEVICE_IP || "192.168.0.150";
const USERNAME = process.env.DEV_USER || "admin";
const PASSWORD = process.env.DEV_PASS || "a12345678";
// El huellero guarda CreateTime en UTC. Bogota es UTC-5.
const DESFASE_HORAS = parseInt(process.env.DESFASE_HORAS || "-5", 10);

const METODOS = {
  0: "clave",
  1: "tarjeta",
  2: "tarjeta+clave",
  3: "clave+tarjeta",
  6: "huella",
  15: "rostro",
};

const client = new DigestFetch(USERNAME, PASSWORD);

function dos(n) {
  return String(n).padStart(2, "0");
}
function metodoNombre(m) {
  return METODOS[parseInt(m)] || m || "?";
}

// --- formateo de hora (aplica desfase y usa metodos UTC) ---
function _conDesfase(ct) {
  return new Date((parseInt(ct) + DESFASE_HORAS * 3600) * 1000);
}
function fmtHora(ct) {
  if (!ct) return "--:--";
  const t = _conDesfase(ct);
  return `${dos(t.getUTCHours())}:${dos(t.getUTCMinutes())}`;
}
function fmtFechaHora(ct) {
  if (!ct) return "--";
  const t = _conDesfase(ct);
  return `${dos(t.getUTCDate())}/${dos(t.getUTCMonth() + 1)} ${dos(t.getUTCHours())}:${dos(t.getUTCMinutes())}`;
}

// --- rangos en hora local -> epochs del dispositivo (UTC) ---
function localAEpoch(y, m, d, h, mi, s) {
  return Math.floor(Date.UTC(y, m - 1, d, h, mi, s) / 1000) - DESFASE_HORAS * 3600;
}
function ahoraLocal() {
  return new Date(Date.now() + DESFASE_HORAS * 3600 * 1000); // getUTC* = hora local
}
function ahoraEpoch() {
  return Math.floor(Date.now() / 1000);
}
function rangoHoy() {
  const a = ahoraLocal();
  return {
    inicio: localAEpoch(a.getUTCFullYear(), a.getUTCMonth() + 1, a.getUTCDate(), 0, 0, 0),
    fin: ahoraEpoch(),
  };
}
function rangoUltimosDias(n) {
  const a = new Date(ahoraLocal().getTime() - n * 86400000);
  return {
    inicio: localAEpoch(a.getUTCFullYear(), a.getUTCMonth() + 1, a.getUTCDate(), 0, 0, 0),
    fin: ahoraEpoch(),
  };
}
function diaAEpochs(fechaStr) {
  const m = String(fechaStr).match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  return { inicio: localAEpoch(y, mo, d, 0, 0, 0), fin: localAEpoch(y, mo, d, 23, 59, 59) };
}
function rangoFechas(iniStr, finStr) {
  const a = diaAEpochs(iniStr), b = diaAEpochs(finStr);
  if (!a || !b) return null;
  return { inicio: a.inicio, fin: b.fin };
}

/**
 * Interpreta el argumento de un comando y devuelve el rango a consultar y,
 * si aplica, un filtro por usuario o nombre.
 *   ""                       -> hoy
 *   "15 dias" / "hace 15 dias"-> ultimos 15 dias
 *   "2026-06-10"             -> ese dia
 *   "2026-06-01, 2026-06-10" -> rango
 *   "7"  (numero solo)       -> filtra por UserID 7 (todo el historico)
 *   "Sebastian" (texto)      -> filtra por nombre (todo el historico)
 */
function interpretarArg(arg) {
  arg = (arg || "").trim();
  const ahora = ahoraEpoch();

  if (!arg) {
    const h = rangoHoy();
    return { inicio: h.inicio, fin: h.fin, filtro: null, etiqueta: "hoy" };
  }
  // rango de fechas
  if (arg.includes(",")) {
    const [x, y] = arg.split(",").map((s) => s.trim());
    const r = rangoFechas(x, y);
    if (r) return { ...r, filtro: null, etiqueta: `${x} a ${y}` };
  }
  // fecha unica
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(arg)) {
    const r = diaAEpochs(arg);
    if (r) return { ...r, filtro: null, etiqueta: arg };
  }
  // ultimos N dias (requiere la palabra dia(s) o hace/ultimo)
  let mDias = arg.match(/(\d+)\s*d[ií]as?/i);
  if (!mDias && /(hace|[uú]ltim)/i.test(arg)) mDias = arg.match(/(\d+)/);
  if (mDias) {
    const n = parseInt(mDias[1]);
    const r = rangoUltimosDias(n);
    return { ...r, filtro: null, etiqueta: `ultimos ${n} dias` };
  }
  // numero solo -> buscar por UserID
  if (/^\d+$/.test(arg)) {
    return { inicio: 1, fin: ahora, filtro: { tipo: "usuario", valor: arg }, etiqueta: `usuario ${arg}` };
  }
  // texto -> buscar por nombre
  return { inicio: 1, fin: ahora, filtro: { tipo: "nombre", valor: arg }, etiqueta: `nombre "${arg}"` };
}

function filtrar(registros, filtro) {
  if (!filtro) return registros;
  if (filtro.tipo === "usuario") return registros.filter((r) => r.UserID === filtro.valor);
  if (filtro.tipo === "nombre") {
    const q = filtro.valor.toLowerCase();
    return registros.filter((r) => (r.CardName || "").toLowerCase().includes(q));
  }
  return registros;
}

function parse(texto) {
  const regs = {};
  let total = 0;
  for (const linea of texto.split(/\r?\n/)) {
    if (linea.startsWith("totalCount=")) {
      total = parseInt(linea.split("=")[1]) || 0;
      continue;
    }
    const m = linea.match(/records\[(\d+)\]\.([\w.]+)=(.*)/);
    if (m) {
      const idx = Number(m[1]);
      (regs[idx] = regs[idx] || {})[m[2]] = m[3];
    }
  }
  const lista = Object.keys(regs).map(Number).sort((a, b) => a - b).map((k) => regs[k]);
  return { total, lista };
}

async function consultarRegistros(startTs, endTs) {
  const url = `http://${DEVICE_IP}/cgi-bin/recordFinder.cgi`;
  const vistos = new Set();
  const resultado = [];
  let cursor = startTs;

  while (true) {
    const full = `${url}?action=find&name=AccessControlCardRec&StartTime=${cursor}&EndTime=${endTs}&count=100`;
    const res = await client.fetch(full);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { total, lista } = parse(await res.text());
    if (lista.length === 0) break;

    let nuevos = 0;
    for (const reg of lista) {
      if (vistos.has(reg.RecNo)) continue;
      vistos.add(reg.RecNo);
      resultado.push(reg);
      nuevos++;
    }
    const ultimo = lista[lista.length - 1].CreateTime;
    if (vistos.size >= total || !ultimo || nuevos === 0) break;
    cursor = parseInt(ultimo);
  }
  return resultado;
}

// Una linea para una marcacion (uso en tiempo real)
function lineaRegistro(r) {
  const ok = r.Status === "1";
  const nombre = r.CardName || (ok ? "?" : "(no reconocido)");
  return `${fmtFechaHora(r.CreateTime)}  ${nombre}  (${metodoNombre(r.Method)}, ${r.Type || ""}${ok ? "" : ", FALLO err " + (r.ErrorCode || "?")})`;
}

// Detalle completo: lista las validas Y cada intento fallido (sin resumir)
function detalleTexto(registros, titulo) {
  if (registros.length === 0) return `${titulo}\nSin registros.`;
  const validas = registros.filter((r) => r.Status === "1");
  const fallidas = registros.filter((r) => r.Status !== "1");

  const L = [titulo, `Validas: ${validas.length}  |  Fallidas: ${fallidas.length}`];

  if (validas.length) {
    L.push("", "VALIDAS:");
    for (const r of validas) {
      L.push(`- ${fmtFechaHora(r.CreateTime)}  ${r.CardName || r.UserID || "?"}  (${metodoNombre(r.Method)}, ${r.Type || ""})`);
    }
  }
  if (fallidas.length) {
    L.push("", "FALLIDAS (no reconocidas):");
    for (const r of fallidas) {
      L.push(`- ${fmtFechaHora(r.CreateTime)}  ${metodoNombre(r.Method)}  err ${r.ErrorCode || "?"}  lector ${r.ReaderID || "-"}  puerta ${r.Door || "-"}`);
    }
  }
  return L.join("\n");
}

// Resumen corto (para el reporte diario)
function resumenTexto(registros, titulo) {
  const validas = registros.filter((r) => r.Status === "1");
  const fallidas = registros.filter((r) => r.Status !== "1");
  if (registros.length === 0) return `${titulo}\nSin registros.`;
  const L = [titulo, `Marcaciones validas: ${validas.length}`, ""];
  for (const r of validas) {
    L.push(`- ${fmtHora(r.CreateTime)}  ${r.CardName || r.UserID || "?"}  (${metodoNombre(r.Method)}, ${r.Type || ""})`);
  }
  if (fallidas.length) L.push(`\nIntentos no reconocidos: ${fallidas.length}`);
  return L.join("\n");
}

module.exports = {
  consultarRegistros,
  interpretarArg,
  filtrar,
  rangoHoy,
  ahoraEpoch,
  lineaRegistro,
  detalleTexto,
  resumenTexto,
  fmtFechaHora,
  metodoNombre,
  DESFASE_HORAS,
};
