const { config } = require("./config");

function clamp(valor, min, max) {
  return Math.min(Math.max(valor, min), max);
}

/**
 * Normaliza la patente segun especificacion QAnalytics: sin guion (ej. "CJI734").
 */
function normalizarPlaca(placa) {
  return String(placa || "")
    .replace(/[-\s]/g, "")
    .toUpperCase()
    .slice(0, 100);
}

/**
 * Convierte una fecha de MySQL (string "YYYY-MM-DD HH:mm:ss" o Date) a formato
 * ISO sin sufijo en UTC (GMT 0): "YYYY-MM-DDTHH:mm:ss".
 */
function formatearFechaUTC(fechaRaw, dbOffsetHoras = 0) {
  if (!fechaRaw) return null;

  let msUtc;

  if (typeof fechaRaw === "string") {
    // Formato tipico de MySQL con dateStrings: true -> "2026-12-03 16:20:05"
    const match = fechaRaw
      .trim()
      .match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);

    if (match) {
      const [, y, m, d, hh, mm, ss] = match;
      msUtc = Date.UTC(
        Number(y),
        Number(m) - 1,
        Number(d),
        Number(hh),
        Number(mm),
        Number(ss)
      );
      // Si MySQL guarda en hora local (ej. -5), restar (-5h) = sumar 5h para obtener UTC
      msUtc -= dbOffsetHoras * 60 * 60 * 1000;
    } else {
      const parsed = Date.parse(fechaRaw);
      if (Number.isNaN(parsed)) return null;
      msUtc = parsed;
    }
  } else if (fechaRaw instanceof Date) {
    msUtc = fechaRaw.getTime();
    if (Number.isNaN(msUtc)) return null;
  } else {
    return null;
  }

  const f = new Date(msUtc);
  const yyyy = f.getUTCFullYear();
  const mm = String(f.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(f.getUTCDate()).padStart(2, "0");
  const hh = String(f.getUTCHours()).padStart(2, "0");
  const min = String(f.getUTCMinutes()).padStart(2, "0");
  const ss = String(f.getUTCSeconds()).padStart(2, "0");

  return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}`;
}

/**
 * Parsea la columna JSON `params` (comun en GPS-Server) si existe.
 */
function parsearParams(paramsRaw) {
  if (!paramsRaw) return {};
  if (typeof paramsRaw === "object") return paramsRaw;
  if (typeof paramsRaw === "string") {
    try {
      const parsed = JSON.parse(paramsRaw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function extraerIgnicion(registro, params) {
  const candidato =
    registro.ignition ??
    params.acc ??
    params.ignition ??
    params.io239 ??
    0;

  const num = Number(candidato);
  if (Number.isFinite(num)) {
    return num > 0 ? 1 : 0;
  }
  return candidato === true || candidato === "true" ? 1 : 0;
}

/**
 * Mapea un registro de MySQL al objeto JSON requerido por POST /inserta_posiciones/.
 * Valida localmente campos obligatorios para que un registro corrupto no provoque
 * un 400 Bad Request que rechace el lote de los demas vehiculos.
 */
function mapearRegistro(registro) {
  const placa = normalizarPlaca(registro.placa);
  const codVeh = String(registro.imei || "").trim().slice(0, 50);

  if (!placa || !codVeh) {
    console.warn("⚠️ [MAPPER] Registro sin PLACA o COD_VEH validos. Se omite.");
    return null;
  }

  const lat = Number(registro.lat);
  const lon = Number(registro.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    console.warn(
      `⚠️ [MAPPER] Coordenadas invalidas (lat=${registro.lat}, lng=${registro.lng}) para ${placa}. Se omite.`
    );
    return null;
  }

  const fhRptGps = formatearFechaUTC(
    registro.dt_tracker,
    config.db.trackerTimezoneOffsetHours
  );
  const fhSvrGps =
    formatearFechaUTC(registro.dt_server, config.db.serverTimezoneOffsetHours) ||
    fhRptGps;

  if (!fhRptGps || !fhSvrGps) {
    console.warn(
      `⚠️ [MAPPER] Fecha invalida (dt_tracker=${registro.dt_tracker}) para ${placa}. Se omite.`
    );
    return null;
  }

  const params = parsearParams(registro.params);

  const vel = clamp(Math.round(Number(registro.speed) || 0), 0, 1000);
  const sent = clamp(Math.round(Number(registro.course ?? registro.angle) || 0), 0, 360);
  const cantSat = clamp(
    Math.round(Number(registro.sat ?? params.gpslev ?? 0) || 0),
    0,
    100
  );
  const hdop = clamp(
    Number((Number(registro.hdop ?? params.hdop ?? 0) || 0).toFixed(1)),
    0,
    100
  );
  const ign = extraerIgnicion(registro, params);

  // 11 campos obligatorios de QAnalytics
  const posicion = {
    COD_VEH: codVeh,
    PLACA: placa,
    LAT: Number(lat.toFixed(6)),
    LON: Number(lon.toFixed(6)),
    FH_SVR_GPS: fhSvrGps,
    FH_RPT_GPS: fhRptGps,
    VEL: vel,
    SENT: sent,
    CANT_SAT: cantSat,
    HDOP: hdop,
    IGN: ign,
  };

  // Campos opcionales: solo incluir si existen y estan dentro del rango permitido
  if (registro.altitude !== undefined && registro.altitude !== null && registro.altitude !== "") {
    const alt = Number(registro.altitude);
    if (Number.isFinite(alt) && alt >= -2000 && alt <= 9999) {
      posicion.ALT = Number(alt.toFixed(2));
    }
  }

  if (params.accv !== undefined && params.accv !== null && params.accv !== "") {
    const voltVeh = Number(params.accv);
    if (Number.isFinite(voltVeh) && voltVeh >= 0 && voltVeh <= 100) {
      posicion.VOLT_VEH = Number(voltVeh.toFixed(2));
    }
  }

  for (const [col, key] of [
    ["temp1", "TEMP1"],
    ["temp2", "TEMP2"],
    ["temp3", "TEMP3"],
  ]) {
    if (registro[col] !== undefined && registro[col] !== null && registro[col] !== "") {
      const t = Number(registro[col]);
      if (Number.isFinite(t) && t >= -100 && t <= 100) {
        posicion[key] = Number(t.toFixed(2));
      }
    }
  }

  if (registro.ap !== undefined && registro.ap !== null && registro.ap !== "") {
    const ap = Number(registro.ap);
    if (ap === 0 || ap === 1) posicion.AP = ap;
  }

  if (registro.panico !== undefined && registro.panico !== null && registro.panico !== "") {
    const panico = Number(registro.panico);
    if (panico === 0 || panico === 1) posicion.PANICO = panico;
  }

  return posicion;
}

function mapearRegistros(registros) {
  return registros.map(mapearRegistro).filter((item) => item !== null);
}

module.exports = {
  normalizarPlaca,
  formatearFechaUTC,
  mapearRegistro,
  mapearRegistros,
};
