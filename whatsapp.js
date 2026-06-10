/**
 * Modulo de WhatsApp (whatsapp-web.js)
 * ------------------------------------
 * Usa tu WhatsApp NORMAL (no Business). La primera vez muestra un QR en la
 * terminal: lo escaneas desde el celular (WhatsApp > Dispositivos vinculados
 * > Vincular un dispositivo) y la sesion queda guardada en la carpeta
 * ".wwebjs_auth". No tendras que volver a escanear, salvo que cierres ese
 * dispositivo vinculado.
 *
 * Nota: es un metodo no oficial (automatiza WhatsApp Web). Para un reporte
 * personal de bajo volumen el riesgo es bajo, pero no envies spam.
 */
const path = require("path");
const fs = require("fs");
const { Client, LocalAuth } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");

// Busca un navegador Chromium ya instalado en Windows, asi no hay que
// descargar nada. Edge viene de fabrica en Windows 10/11.
function buscarNavegador() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const local = process.env.LOCALAPPDATA;
  const candidatos = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    local ? path.join(local, "Google\\Chrome\\Application\\chrome.exe") : null,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  for (const c of candidatos) {
    try {
      if (fs.existsSync(c)) return c;
    } catch (_) {}
  }
  return undefined; // si no encuentra, puppeteer intentara su propio Chromium
}

const navegador = buscarNavegador();
console.log("Navegador para WhatsApp:", navegador || "(Chromium de puppeteer)");

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: path.join(__dirname, ".wwebjs_auth") }),
  puppeteer: {
    headless: true,
    executablePath: navegador, // si es undefined, usa el de puppeteer
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  },
});

// Promesa que se resuelve cuando WhatsApp queda conectado y listo para enviar.
const listo = new Promise((resolve) => {
  client.on("qr", (qr) => {
    console.log("\nEscanea este QR desde tu celular:");
    console.log("WhatsApp > Dispositivos vinculados > Vincular un dispositivo\n");
    qrcode.generate(qr, { small: true });
  });

  client.on("ready", () => {
    console.log("WhatsApp conectado. Sesion guardada.");
    resolve();
  });
});

client.on("authenticated", () => console.log("WhatsApp autenticado."));
client.on("auth_failure", (m) => console.error("Fallo de autenticacion WhatsApp:", m));
client.on("disconnected", (r) => console.error("WhatsApp desconectado:", r));

client.initialize();

/**
 * Envia un mensaje de texto.
 * @param {string} numero  Numero destino con codigo de pais, SIN el + (ej: 573001234567)
 * @param {string} texto   Contenido del mensaje
 */
async function enviar(numero, texto) {
  await listo; // espera a que la sesion este lista (la 1a vez, tras escanear el QR)
  const chatId = `${numero}@c.us`;
  await client.sendMessage(chatId, texto);
}

module.exports = { enviar, listo, client };
