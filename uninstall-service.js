/**
 * Quita el servicio de Windows.  node uninstall-service.js  (como admin)
 */
const path = require("path");
const { Service } = require("node-windows");

const svc = new Service({
  name: "AttendanceBot",
  script: path.join(__dirname, "index.js"),
});

svc.on("uninstall", () => console.log("Servicio desinstalado."));
svc.uninstall();
