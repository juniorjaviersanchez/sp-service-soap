const axios = require("axios");
const { config } = require("./config");

const DEFAULT_TTL_MS = 3 * 60 * 60 * 1000; // 3 horas segun documentacion QAnalytics
const REFRESH_MARGIN_MS = 10 * 60 * 1000; // Renovar 10 min antes de expirar

let cachedToken = null;
let tokenExpiresAt = 0;
let pendingTokenPromise = null;

/**
 * Extrae el timestamp de expiracion (exp) del JWT si esta disponible.
 */
function obtenerExpiracionJWT(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
    const payload = JSON.parse(payloadJson);
    if (typeof payload.exp === "number") {
      return payload.exp * 1000;
    }
  } catch {
    // Fallback al TTL documentado de 3 horas
  }
  return null;
}

/**
 * Solicita un nuevo Bearer JWT al endpoint POST /Genera_Token/ usando Basic Auth.
 */
async function solicitarNuevoToken() {
  const url = `${config.api.baseUrl}/Genera_Token/`;
  const basicAuth = Buffer.from(
    `${config.api.user}:${config.api.password}`,
    "utf8"
  ).toString("base64");

  const { data } = await axios.post(url, null, {
    timeout: config.api.timeoutMs,
    headers: {
      Authorization: `Basic ${basicAuth}`,
    },
  });

  if (!data || !data.accessToken) {
    throw new Error("La respuesta de /Genera_Token/ no incluyo accessToken.");
  }

  cachedToken = data.accessToken;
  const jwtExp = obtenerExpiracionJWT(cachedToken);
  tokenExpiresAt = jwtExp || Date.now() + DEFAULT_TTL_MS;

  const expStr = new Date(tokenExpiresAt).toISOString();
  console.log(
    `🔑 [AUTH] Token JWT obtenido para "${data.username || config.api.user}" (expira: ${expStr})`
  );
  if (config.showToken) {
    console.log(`🔑 [AUTH] AccessToken: ${cachedToken}`);
  }

  return cachedToken;
}

/**
 * Devuelve un token valido desde cache o solicita uno nuevo si esta vencido/proximo a vencer.
 */
async function obtenerToken(forzarRenovacion = false) {
  const ahora = Date.now();
  if (!forzarRenovacion && cachedToken && ahora < tokenExpiresAt - REFRESH_MARGIN_MS) {
    return cachedToken;
  }

  if (!pendingTokenPromise) {
    pendingTokenPromise = solicitarNuevoToken().finally(() => {
      pendingTokenPromise = null;
    });
  }

  return pendingTokenPromise;
}

function invalidarToken() {
  cachedToken = null;
  tokenExpiresAt = 0;
}

module.exports = {
  obtenerToken,
  invalidarToken,
};
