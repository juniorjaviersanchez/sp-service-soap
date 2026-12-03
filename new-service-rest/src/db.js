const mysql = require("mysql2/promise");
const { config } = require("./config");

// Pool persistente: reutiliza conexiones y evita abrir/cerrar TCP cada 30s.
// dateStrings: true devuelve DATETIME exacto como texto de MySQL sin conversiones
// inesperadas de la zona horaria local de Windows.
const pool = mysql.createPool({
  host: config.db.host,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: 5,
  queueLimit: 0,
  connectTimeout: 10000,
  dateStrings: true,
});

/**
 * Consulta el ultimo registro de un solo vehiculo de forma aislada.
 * Si la tabla no existe o falla la consulta, registra el error y devuelve null
 * sin afectar a los demas vehiculos.
 */
async function obtenerUltimoRegistroVehiculo(vehiculo) {
  const placa = String(vehiculo.placa).trim();
  const imei = String(vehiculo.imei).trim();

  if (!/^\d+$/.test(imei)) {
    console.error(
      `❌ [BD] IMEI invalido ("${imei}") para placa ${placa}. Se omite este vehiculo.`
    );
    return null;
  }

  const nombreTabla = `gs_object_data_${imei}`;

  try {
    const [rows] = await pool.query(
      `SELECT * FROM \`${nombreTabla}\` ORDER BY dt_tracker DESC LIMIT 1`
    );

    if (!rows || rows.length === 0) {
      console.warn(
        `⚠️ [BD] Sin registros en ${nombreTabla} (placa ${placa}). Se omite.`
      );
      return null;
    }

    return {
      ...rows[0],
      imei,
      placa,
    };
  } catch (error) {
    if (error.code === "ER_NO_SUCH_TABLE") {
      console.error(
        `❌ [BD] Tabla "${nombreTabla}" NO EXISTE para placa ${placa} (posible cambio de IMEI). ` +
          `Se omite este vehiculo y continua el resto.`
      );
    } else {
      console.error(
        `❌ [BD] Error consultando ${nombreTabla} (placa ${placa}): [${error.code || "ERR"}] ${error.message}. ` +
          `Se omite este vehiculo.`
      );
    }
    return null;
  }
}

/**
 * Obtiene los ultimos registros de todos los vehiculos configurados.
 * Cada consulta es independiente: un error en un vehiculo nunca detiene a los demas.
 */
async function obtenerUltimosRegistros(vehiculos) {
  const resultados = await Promise.all(
    vehiculos.map((v) => obtenerUltimoRegistroVehiculo(v))
  );

  return resultados.filter((r) => r !== null);
}

async function cerrarPool() {
  try {
    await pool.end();
  } catch (error) {
    console.error("⚠️ [BD] Error al cerrar el pool MySQL:", error.message);
  }
}

module.exports = {
  obtenerUltimosRegistros,
  cerrarPool,
};
