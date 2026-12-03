const { config, cargarVehiculos } = require("./src/config");
const { obtenerUltimosRegistros, cerrarPool } = require("./src/db");
const { mapearRegistros } = require("./src/mapper");
const { insertarPosiciones } = require("./src/qanalyticsClient");

const MODO_UNA_VEZ = process.argv.includes("--once");
let timerId = null;
let deteniendo = false;

function horaLog() {
  return new Date().toLocaleTimeString("es-PE", { hour12: false });
}

async function ejecutarCiclo() {
  const inicio = Date.now();
  const vehiculos = cargarVehiculos();

  if (vehiculos.length === 0) {
    console.warn(`[${horaLog()}] ⚠️ No hay vehiculos configurados en vehiculos.json.`);
    return;
  }

  try {
    const registros = await obtenerUltimosRegistros(vehiculos);
    const posiciones = mapearRegistros(registros);

    if (posiciones.length === 0) {
      console.warn(
        `[${horaLog()}] ⚠️ Ciclo sin posiciones validas (0/${vehiculos.length} vehiculos).`
      );
      return;
    }

    const resultado = await insertarPosiciones(posiciones);
    const duracionMs = Date.now() - inicio;

    if (resultado.enviado) {
      const placas = posiciones.map((p) => p.PLACA).join(", ");
      const nextInfo = MODO_UNA_VEZ ? "" : ` | Proximo envio en ${config.sendIntervalSeconds}s`;
      console.log(
        `[${horaLog()}] 🟢 Enviado con exito (${posiciones.length}/${vehiculos.length} vehiculos: ${placas}) ` +
          `en ${duracionMs}ms${nextInfo} ->`,
        resultado.data
      );
    }
  } catch (error) {
    const status = error.response?.status;
    const detalle = error.response?.data || error.message;
    console.error(
      `[${horaLog()}] 🔴 Error al enviar a QAnalytics${status ? ` (HTTP ${status})` : ""}:`,
      typeof detalle === "object" ? JSON.stringify(detalle, null, 2) : detalle
    );
  }
}

async function programarSiguienteCiclo() {
  if (deteniendo) return;
  await ejecutarCiclo();
  if (deteniendo || MODO_UNA_VEZ) return;

  timerId = setTimeout(programarSiguienteCiclo, config.sendIntervalMs);
}

async function apagar(senal) {
  if (deteniendo) return;
  deteniendo = true;
  console.log(`\n[${horaLog()}] 🛑 Senal ${senal} recibida. Cerrando servicio...`);
  if (timerId) clearTimeout(timerId);
  await cerrarPool();
  process.exit(0);
}

process.on("SIGINT", () => apagar("SIGINT"));
process.on("SIGTERM", () => apagar("SIGTERM"));

(async () => {
  console.log("====================================================");
  console.log("  QAnalytics Service REST v2 (new-service-rest)");
  console.log(`  Endpoint : ${config.api.baseUrl}`);
  console.log(`  Usuario  : ${config.api.user}`);
  console.log(
    `  Intervalo: ${config.sendIntervalMs / 1000}s | Offsets BD: server=${config.db.serverTimezoneOffsetHours}h, tracker=${config.db.trackerTimezoneOffsetHours}h`
  );
  console.log(`  Modo     : ${MODO_UNA_VEZ ? "Una sola ejecucion (--once)" : "Continuo"}`);
  console.log("====================================================");

  if (MODO_UNA_VEZ) {
    await ejecutarCiclo();
    await cerrarPool();
  } else {
    await programarSiguienteCiclo();
  }
})();
