const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

// Cargar .env exclusivamente desde la carpeta new-service-rest
const envPath = path.join(__dirname, "..", ".env");
dotenv.config({ path: envPath });

const REQUIRED_VARS = [
  "QANALYTICS_API_URL",
  "QANALYTICS_API_USER",
  "QANALYTICS_API_PASSWORD",
  "BD_HOST",
  "BD_USER",
  "BD_DATABASE",
];

const missing = REQUIRED_VARS.filter((v) => !process.env[v] || !String(process.env[v]).trim());
if (missing.length > 0) {
  throw new Error(
    `Faltan variables obligatorias en ${envPath}: ${missing.join(", ")}`
  );
}

let rawIntervalMs;
if (process.env.SEND_INTERVAL_SECONDS !== undefined && String(process.env.SEND_INTERVAL_SECONDS).trim() !== "") {
  rawIntervalMs = Number(process.env.SEND_INTERVAL_SECONDS) * 1000;
} else {
  rawIntervalMs = Number(process.env.SEND_INTERVAL_MS || 30000);
}
// QAnalytics exige un intervalo minimo de 20 segundos entre llamadas
const sendIntervalMs = Number.isFinite(rawIntervalMs) && rawIntervalMs >= 20000 ? rawIntervalMs : 20000;

const showToken = String(process.env.SHOW_TOKEN ?? "true").trim().toLowerCase() !== "false";
const showApiLogs = String(process.env.SHOW_API_LOGS ?? "true").trim().toLowerCase() !== "false";

const rawTimeout = Number(process.env.HTTP_TIMEOUT_MS || 15000);
const httpTimeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 3000 ? rawTimeout : 15000;

const rawServerOffset = Number(process.env.DB_SERVER_TIMEZONE_OFFSET ?? 0);
const dbServerTimezoneOffset = Number.isFinite(rawServerOffset) ? rawServerOffset : 0;

const rawTrackerOffset = Number(process.env.DB_TRACKER_TIMEZONE_OFFSET ?? -5);
const dbTrackerTimezoneOffset = Number.isFinite(rawTrackerOffset) ? rawTrackerOffset : -5;

const config = {
  api: {
    baseUrl: process.env.QANALYTICS_API_URL.trim().replace(/\/+$/, ""),
    user: process.env.QANALYTICS_API_USER.trim(),
    password: process.env.QANALYTICS_API_PASSWORD,
    timeoutMs: httpTimeoutMs,
  },
  db: {
    host: process.env.BD_HOST.trim(),
    user: process.env.BD_USER.trim(),
    password: process.env.BD_PASSWORD || "",
    database: process.env.BD_DATABASE.trim(),
    serverTimezoneOffsetHours: dbServerTimezoneOffset,
    trackerTimezoneOffsetHours: dbTrackerTimezoneOffset,
  },
  sendIntervalMs,
  sendIntervalSeconds: sendIntervalMs / 1000,
  showToken,
  showApiLogs,
  vehiculosPath: path.join(__dirname, "..", "vehiculos.json"),
};

let ultimaListaValida = [];

/**
 * Carga la lista de vehiculos desde vehiculos.json en cada ciclo.
 * Permite actualizar IMEIs o placas sin necesidad de reiniciar el servicio.
 */
function cargarVehiculos() {
  try {
    const raw = fs.readFileSync(config.vehiculosPath, "utf8");
    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      throw new Error("vehiculos.json debe contener un arreglo JSON.");
    }

    const validos = parsed.filter((v) => {
      if (!v || !v.placa || !v.imei) {
        console.warn("⚠️ [CONFIG] Entrada invalida en vehiculos.json omitida:", v);
        return false;
      }
      return true;
    });

    ultimaListaValida = validos;
    return validos;
  } catch (error) {
    console.error(
      `⚠️ [CONFIG] Error leyendo ${config.vehiculosPath}: ${error.message}. ` +
        `Usando ultima lista valida (${ultimaListaValida.length} vehiculos).`
    );
    return ultimaListaValida;
  }
}

module.exports = { config, cargarVehiculos };
