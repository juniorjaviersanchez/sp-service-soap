const axios = require("axios");
const { config } = require("./config");
const { obtenerToken, invalidarToken } = require("./auth");

/**
 * Envia el paquete de posiciones JSON a POST /inserta_posiciones/.
 * Si recibe 401 Unauthorized, renueva el JWT automaticamente y reintenta una vez.
 */
async function insertarPosiciones(posiciones) {
  if (!Array.isArray(posiciones) || posiciones.length === 0) {
    console.warn("⚠️ [API] No hay posiciones validas para enviar en este ciclo.");
    return { enviado: false, motivo: "sin_datos" };
  }

  const url = `${config.api.baseUrl}/inserta_posiciones/`;

  async function ejecutarPost(forzarToken = false) {
    const token = await obtenerToken(forzarToken);

    if (config.showApiLogs) {
      console.log(`📤 [API REQUEST] POST ${url}`);
      console.log(JSON.stringify(posiciones, null, 2));
    }

    const response = await axios.post(url, posiciones, {
      timeout: config.api.timeoutMs,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    if (config.showApiLogs) {
      console.log(`📥 [API RESPONSE] HTTP ${response.status}`);
      console.log(JSON.stringify(response.data, null, 2));
    }

    return response;
  }

  try {
    const { data, status } = await ejecutarPost(false);
    return { enviado: true, status, data };
  } catch (error) {
    // Si el token expiro o fue revocado (401), renovar y reintentar una sola vez
    if (error.response && error.response.status === 401) {
      console.warn("🔄 [API] Respuesta 401 Unauthorized. Renovando token JWT y reintentando...");
      invalidarToken();
      const { data, status } = await ejecutarPost(true);
      return { enviado: true, status, data };
    }

    throw error;
  }
}

module.exports = { insertarPosiciones };
