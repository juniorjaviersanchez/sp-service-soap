# QAnalytics Service REST v2 (`new-service-rest`)

Servicio independiente en Node.js para retransmitir posiciones GPS desde MySQL (`gs_object_data_<imei>`) hacia la nueva **API REST de QAnalytics** con autenticación JWT (`Genera_Token` + `inserta_posiciones`).

Esta carpeta está completamente aislada del servicio SOAP anterior ubicado en la raíz del proyecto, el cual se mantiene intacto como Plan B.

---

## Requisitos Previos

- **Node.js** v18 o superior (probado en Node v22).
- Acceso de red a la base de datos MySQL y a los endpoints de QAnalytics.

---

## Instalación

Abre una terminal dentro de esta carpeta e instala las dependencias:

```bash
cd C:\laragon\www\projectNode\new-service-rest
npm install
```

> **Nota en Windows PowerShell:** Si PowerShell bloquea `npm` por política de ejecución de scripts, usa `npm.cmd install`.

---

## Configuración

### 1. Variables de entorno (`.env`)

Copia `example.env` a `.env` y completa las credenciales:

```env
# --- API QAnalytics (TEST o PRODUCCION) ---
QANALYTICS_API_URL=https://ww3.qanalytics.cl/Api_InsertaPosicion_General_test
QANALYTICS_API_USER=tu_usuario
QANALYTICS_API_PASSWORD=tu_password

# --- Base de Datos MySQL ---
BD_HOST=
BD_USER=
BD_PASSWORD=
BD_DATABASE=

# Offsets en horas de como guarda MySQL las fechas:
# 0  = ya esta en UTC (GMT 0)
# -5 = hora local Peru (UTC-5), el servicio la convierte a UTC
DB_SERVER_TIMEZONE_OFFSET=0
DB_TRACKER_TIMEZONE_OFFSET=-5

# --- Operacion ---
# Cada cuantos segundos se envian los datos (minimo QAnalytics: 20s, recomendado: 30s)
SEND_INTERVAL_SECONDS=30
HTTP_TIMEOUT_MS=15000
# Imprimir el token JWT generado en consola (true / false)
SHOW_TOKEN=true
# Imprimir en consola el JSON enviado y la respuesta de la API (true / false)
SHOW_API_LOGS=true
```

### 2. Lista de vehículos (`vehiculos.json`)

Edita `vehiculos.json` con las placas e IMEIs a reportar:

```json
[
  { "placa": "CAR-921", "imei": "867144061015242" },
  { "placa": "CJI-734", "imei": "867144061051270" }
]
```

- Las placas pueden llevar guión en `vehiculos.json`; el servicio lo elimina automáticamente antes de enviar a QAnalytics (ej. `CJI-734` → `CJI734`).
- `vehiculos.json` se recarga en cada ciclo: **puedes agregar, quitar o actualizar un IMEI sin reiniciar el servicio**.

---

## Cómo Levantar el Servicio

### Opción 1: Ejecución continua (terminal)

```bash
cd C:\laragon\www\projectNode\new-service-rest
node index.js
```

O usando el script de npm:

```bash
npm start
# (o npm.cmd start en PowerShell)
```

### Opción 2: Doble clic en Windows (`.bat`)

Ejecuta directamente `iniciar-service-rest.bat`.

### Opción 3: Prueba de un solo envío (`--once`)

Ideal para validar conectividad, credenciales y respuesta de QAnalytics sin dejar el proceso corriendo:

```bash
node index.js --once
# o: npm run once
```

### Opción 4: Generar ejecutable `.exe` (opcional, con `pkg`)

```bash
pkg index.js --targets node18-win-x64
```

*(Asegúrate de mantener `.env` y `vehiculos.json` junto al `.exe` generado.)*

---

## Paso de Ambiente TEST a PRODUCCIÓN

Cuando QAnalytics confirme la homologación en TEST y entregue los accesos de producción:

1. Detén el servicio actual.
2. Abre `new-service-rest/.env` y reemplaza únicamente:
   - `QANALYTICS_API_URL`
   - `QANALYTICS_API_USER`
   - `QANALYTICS_API_PASSWORD`
3. Prueba primero un envío único con `node index.js --once`.
4. Si responde `200 OK` (`Posiciones insertadas correctamente`), inicia el servicio en modo continuo (`node index.js` o `iniciar-service-rest.bat`) y apaga el servicio SOAP anterior.

---

## Comportamiento ante Errores y Resiliencia

- **Tabla inexistente / cambio de IMEI (`ER_NO_SUCH_TABLE`):** Si falta la tabla `gs_object_data_<imei>` de un vehículo, el error se muestra en consola con placa e IMEI, se omite únicamente ese vehículo y **el resto de la flota continúa enviándose con normalidad**.
- **Renovación automática de JWT:** El token de `/Genera_Token/` dura 3 horas. El servicio lo cachea, lo renueva automáticamente 10 minutos antes de vencer y, si recibe un `401 Unauthorized`, genera un nuevo token y reintenta el envío automáticamente.
- **Validación anti-`400 Bad Request`:** Si un vehículo tiene coordenadas o fechas inválidas, se omite localmente para evitar que QAnalytics rechace el paquete completo de los demás vehículos.
