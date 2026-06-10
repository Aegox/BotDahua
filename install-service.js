/**
 * Instala el bot como servicio de Windows (arranca solo con el equipo).
 * Ejecutar UNA vez como administrador:  node install-service.js
 *
 * Las credenciales se definen aqui en "env" para que el servicio las tenga
 * sin depender del archivo .env.
 */
const path = require("path");
const { Service } = require("node-windows");

const svc = new Service({
  name: "AttendanceBot",
  description: "Bot de asistencia Dahua - reporte por WhatsApp",
  script: path.join(__dirname, "index.js"),
  env: [
    { name: "DEVICE_IP", value: "192.168.0.150" },
    { name: "DEV_USER", value: "admin" },
    { name: "DEV_PASS", value: "a12345678" },
    { name: "WA_PHONE", value: "57XXXXXXXXXX" },
    { name: "WA_APIKEY", value: "TU_APIKEY" },
    { name: "RUN_TIME", value: "30 7 * * *" },
  ],
});

svc.on("install", () => {
  console.log("Servicio instalado. Iniciando...");
  svc.start();
});
svc.on("alreadyinstalled", () => console.log("El servicio ya estaba instalado."));
svc.on("start", () => console.log("Servicio en ejecucion."));

svc.install();
