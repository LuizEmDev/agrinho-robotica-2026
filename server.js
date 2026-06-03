const fs = require("fs");
const http = require("http");
const path = require("path");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) continue;

    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.resolve(__dirname, ".env"));

const HOST = "0.0.0.0";
const PORT = Number(process.env.PORT || 8080);
const API_KEY = process.env.API_KEY || "";
const PROJECT_NAME = process.env.PROJECT_NAME || "Espantalho IoT";
const REPORT_TIMEZONE = process.env.REPORT_TIMEZONE || "America/Sao_Paulo";
const PUBLIC_DIR = path.resolve(__dirname, "public");
const DATA_FILE = path.resolve(__dirname, process.env.DATA_FILE || "data/telemetry.jsonl");
const MAX_BODY_BYTES = 64 * 1024;
const HISTORY_LIMIT = Number(process.env.HISTORY_LIMIT || 120);

const clients = new Set();
let latestTelemetry = null;
let history = [];

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function ensureDataFile() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, "", "utf8");
  }
}

function readStoredTelemetry() {
  ensureDataFile();
  const content = fs.readFileSync(DATA_FILE, "utf8").trim();
  if (!content) return [];

  return content
    .split(/\r?\n/)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
}

function loadInitialTelemetry() {
  const stored = readStoredTelemetry();
  history = stored.slice(-HISTORY_LIMIT);
  latestTelemetry = history.at(-1) || null;
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*"
  });
  res.end(body);
}

function sendDownload(res, contentType, fileName, body) {
  res.writeHead(200, {
    "content-type": contentType,
    "content-disposition": `attachment; filename="${fileName}"`,
    "cache-control": "no-store",
    "access-control-allow-origin": "*"
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let rawBody = "";

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Payload muito grande."));
        req.destroy();
        return;
      }
      rawBody += chunk;
    });

    req.on("end", () => {
      try {
        resolve(rawBody ? JSON.parse(rawBody) : {});
      } catch {
        reject(new Error("JSON invalido."));
      }
    });

    req.on("error", reject);
  });
}

function asNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function asPercent(value) {
  const number = asNumber(value, 0);
  return Math.max(0, Math.min(100, Math.round(number)));
}

function asBoolean(value) {
  return value === true || value === "true" || value === 1 || value === "1";
}

function deriveStatus(data) {
  if (asBoolean(data.isRaining)) return "CHUVA";
  if (asBoolean(data.motionDetected) || asBoolean(data.movimentoHW740)) return "MOVIMENTO";
  if (asBoolean(data.objectNear) || asBoolean(data.objetoPerto)) return "OBJETO";
  return "NORMAL";
}

function normalizeTelemetry(input, req) {
  const distanceCm = asNumber(input.distanceCm ?? input.distance, null);
  const status = String(input.status || deriveStatus(input)).toUpperCase();

  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    receivedAt: new Date().toISOString(),
    deviceId: String(input.deviceId || "espantalho-01"),
    soil: {
      raw: asNumber(input.soilMoistureRaw, null),
      percent: asPercent(input.soilMoisturePercent)
    },
    rain: {
      raw: asNumber(input.rainRaw, null),
      percent: asPercent(input.rainPercent),
      isRaining: asBoolean(input.isRaining)
    },
    distance: {
      cm: distanceCm,
      objectNear: asBoolean(input.objectNear ?? input.objetoPerto)
    },
    pir: {
      ready: asBoolean(input.pirReady ?? input.hw740Ready),
      motionDetected: asBoolean(input.motionDetected ?? input.movimentoHW740)
    },
    alarm: {
      active: asBoolean(input.alarmActive ?? input.alarmeAtivo),
      status
    },
    network: {
      rssi: asNumber(input.rssi, null)
    },
    system: {
      uptimeMs: asNumber(input.uptimeMs, null),
      sourceIp: req.socket.remoteAddress || null
    }
  };
}

function addTelemetry(packet) {
  latestTelemetry = packet;
  history = [...history.slice(-(HISTORY_LIMIT - 1)), packet];
  ensureDataFile();
  fs.appendFileSync(DATA_FILE, `${JSON.stringify(packet)}\n`, "utf8");

  const event = `event: telemetry\ndata: ${JSON.stringify(packet)}\n\n`;
  for (const client of clients) {
    client.write(event);
  }
}

function hasValidApiKey(req, url) {
  if (!API_KEY) return false;

  const headerKey = req.headers["x-api-key"];
  const queryKey = url.searchParams.get("key");
  return headerKey === API_KEY || queryKey === API_KEY;
}

function localDateTime(isoDate) {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: REPORT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(date);
}

function parseDateQuery(value, endOfDay = false) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setHours(23, 59, 59, 999);
  }
  return date;
}

function filterRecords(url) {
  const from = parseDateQuery(url.searchParams.get("from"));
  const to = parseDateQuery(url.searchParams.get("to"), true);
  const status = String(url.searchParams.get("status") || "TODOS").toUpperCase();
  const deviceId = String(url.searchParams.get("deviceId") || "").trim();
  const limit = asNumber(url.searchParams.get("limit"), null);

  let records = readStoredTelemetry();

  if (from) {
    records = records.filter((record) => new Date(record.receivedAt) >= from);
  }
  if (to) {
    records = records.filter((record) => new Date(record.receivedAt) <= to);
  }
  if (status !== "TODOS") {
    records = records.filter((record) => record.alarm?.status === status);
  }
  if (deviceId) {
    records = records.filter((record) => record.deviceId === deviceId);
  }

  if (limit && limit > 0) {
    records = records.slice(-limit);
  }

  return records;
}

function average(values) {
  const valid = values.filter((value) => Number.isFinite(value));
  if (valid.length === 0) return null;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

function minMax(values) {
  const valid = values.filter((value) => Number.isFinite(value));
  if (valid.length === 0) return { min: null, max: null };
  return { min: Math.min(...valid), max: Math.max(...valid) };
}

function countWhere(records, predicate) {
  return records.reduce((count, record) => count + (predicate(record) ? 1 : 0), 0);
}

function buildSummary(records) {
  const soilValues = records.map((record) => asNumber(record.soil?.percent)).filter(Number.isFinite);
  const rainValues = records.map((record) => asNumber(record.rain?.percent)).filter(Number.isFinite);
  const distanceValues = records.map((record) => asNumber(record.distance?.cm)).filter(Number.isFinite);
  const rssiValues = records.map((record) => asNumber(record.network?.rssi)).filter(Number.isFinite);
  const statuses = records.reduce((acc, record) => {
    const status = record.alarm?.status || "INDEFINIDO";
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});

  return {
    generatedAt: new Date().toISOString(),
    timezone: REPORT_TIMEZONE,
    projectName: PROJECT_NAME,
    totalRecords: records.length,
    period: {
      first: records[0]?.receivedAt || null,
      last: records.at(-1)?.receivedAt || null
    },
    averages: {
      soilPercent: average(soilValues),
      rainPercent: average(rainValues),
      distanceCm: average(distanceValues),
      rssi: average(rssiValues)
    },
    ranges: {
      soilPercent: minMax(soilValues),
      rainPercent: minMax(rainValues),
      distanceCm: minMax(distanceValues),
      rssi: minMax(rssiValues)
    },
    events: {
      alarms: countWhere(records, (record) => record.alarm?.active),
      rain: countWhere(records, (record) => record.rain?.isRaining),
      motion: countWhere(records, (record) => record.pir?.motionDetected),
      objectNear: countWhere(records, (record) => record.distance?.objectNear)
    },
    statuses,
    devices: [...new Set(records.map((record) => record.deviceId).filter(Boolean))]
  };
}

function flattenRecord(record) {
  return {
    id: record.id,
    received_at_utc: record.receivedAt,
    received_at_local: localDateTime(record.receivedAt),
    device_id: record.deviceId,
    soil_raw: record.soil?.raw,
    soil_percent: record.soil?.percent,
    rain_raw: record.rain?.raw,
    rain_percent: record.rain?.percent,
    is_raining: record.rain?.isRaining,
    distance_cm: record.distance?.cm,
    object_near: record.distance?.objectNear,
    pir_ready: record.pir?.ready,
    motion_detected: record.pir?.motionDetected,
    alarm_active: record.alarm?.active,
    status: record.alarm?.status,
    wifi_rssi: record.network?.rssi,
    uptime_ms: record.system?.uptimeMs,
    source_ip: record.system?.sourceIp
  };
}

function escapeCsv(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[;"\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function buildCsv(records) {
  const columns = [
    "id",
    "received_at_utc",
    "received_at_local",
    "device_id",
    "soil_raw",
    "soil_percent",
    "rain_raw",
    "rain_percent",
    "is_raining",
    "distance_cm",
    "object_near",
    "pir_ready",
    "motion_detected",
    "alarm_active",
    "status",
    "wifi_rssi",
    "uptime_ms",
    "source_ip"
  ];

  const rows = records.map((record) => {
    const flat = flattenRecord(record);
    return columns.map((column) => escapeCsv(flat[column])).join(";");
  });

  return `\uFEFF${columns.join(";")}\n${rows.join("\n")}\n`;
}

function asciiPdfText(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "");
}

function escapePdf(value) {
  return asciiPdfText(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function reportLine(record, index) {
  const flat = flattenRecord(record);
  return [
    String(index + 1).padStart(4, "0"),
    String(flat.received_at_local).padEnd(19, " "),
    String(flat.device_id || "").slice(0, 14).padEnd(14, " "),
    `Solo ${String(flat.soil_percent ?? "--").padStart(3, " ")}%`,
    `Chuva ${String(flat.rain_percent ?? "--").padStart(3, " ")}%`,
    `Dist ${String(flat.distance_cm ?? "--").padStart(6, " ")}cm`,
    `RSSI ${String(flat.wifi_rssi ?? "--").padStart(4, " ")}`,
    `Status ${flat.status || "--"}`
  ].join(" | ");
}

function paginate(lines, firstPageLimit = 40, pageLimit = 48) {
  const pages = [];
  let current = lines.splice(0, firstPageLimit);
  pages.push(current);

  while (lines.length > 0) {
    current = lines.splice(0, pageLimit);
    pages.push(current);
  }

  return pages;
}

function createPdfBuffer(records, summary) {
  const generated = localDateTime(summary.generatedAt);
  const first = summary.period.first ? localDateTime(summary.period.first) : "--";
  const last = summary.period.last ? localDateTime(summary.period.last) : "--";
  const averageSoil = summary.averages.soilPercent === null ? "--" : summary.averages.soilPercent.toFixed(1);
  const averageRain = summary.averages.rainPercent === null ? "--" : summary.averages.rainPercent.toFixed(1);
  const averageDistance = summary.averages.distanceCm === null ? "--" : summary.averages.distanceCm.toFixed(1);

  const headerLines = [
    `${PROJECT_NAME} - Relatorio completo de telemetria`,
    `Gerado em ${generated} (${REPORT_TIMEZONE})`,
    `Periodo: ${first} ate ${last}`,
    `Total de leituras: ${summary.totalRecords}`,
    `Medias: solo ${averageSoil}% | chuva ${averageRain}% | distancia ${averageDistance}cm`,
    `Eventos: alarmes ${summary.events.alarms} | chuva ${summary.events.rain} | movimento ${summary.events.motion} | objeto ${summary.events.objectNear}`,
    `Status: ${Object.entries(summary.statuses).map(([key, value]) => `${key}=${value}`).join(" | ") || "--"}`,
    "",
    "N    | Hora local          | Dispositivo    | Solo    | Chuva   | Distancia     | RSSI      | Status"
  ];
  const dataLines = records.map(reportLine);
  const pages = paginate([...headerLines, ...dataLines]);

  const objects = [];
  const pageObjectNumbers = [];
  const fontObjectNumber = 3 + pages.length * 2;

  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";

  pages.forEach((pageLines, pageIndex) => {
    const pageObjectNumber = 3 + pageIndex * 2;
    const contentObjectNumber = pageObjectNumber + 1;
    pageObjectNumbers.push(pageObjectNumber);

    const contentLines = [
      `BT /F1 8 Tf 36 768 Td (${escapePdf(`${PROJECT_NAME} - pagina ${pageIndex + 1}/${pages.length}`)}) Tj ET`,
      ...pageLines.map((line, lineIndex) => {
        const y = 744 - lineIndex * 14;
        return `BT /F1 7.5 Tf 36 ${y} Td (${escapePdf(line).slice(0, 150)}) Tj ET`;
      })
    ];
    const stream = contentLines.join("\n");

    objects[pageObjectNumber] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 ${fontObjectNumber} 0 R >> >> /Contents ${contentObjectNumber} 0 R >>`;
    objects[contentObjectNumber] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  });

  objects[2] = `<< /Type /Pages /Kids [${pageObjectNumbers.map((number) => `${number} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[fontObjectNumber] = "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>";

  let pdf = "%PDF-1.4\n";
  const offsets = [0];

  for (let index = 1; index < objects.length; index += 1) {
    if (!objects[index]) continue;
    offsets[index] = Buffer.byteLength(pdf, "latin1");
    pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;

  for (let index = 1; index < objects.length; index += 1) {
    const offset = offsets[index] || 0;
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

function reportFileName(extension) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `espantalho-iot-relatorio-${stamp}.${extension}`;
}

function handleSse(req, res) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    "connection": "keep-alive",
    "access-control-allow-origin": "*"
  });

  res.write("retry: 3000\n\n");
  res.write(`event: snapshot\ndata: ${JSON.stringify({ latest: latestTelemetry, history })}\n\n`);
  clients.add(res);

  const heartbeat = setInterval(() => {
    res.write(`event: heartbeat\ndata: ${JSON.stringify({ now: new Date().toISOString() })}\n\n`);
  }, 25000);

  req.on("close", () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
}

function serveStatic(res, requestPath) {
  let decodedPath = "/";

  try {
    decodedPath = decodeURIComponent(requestPath);
  } catch {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("Caminho invalido.");
    return;
  }

  const safePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^[/\\]+/, "");
  const filePath = path.resolve(PUBLIC_DIR, safePath);

  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    res.end("Acesso negado.");
    return;
  }

  fs.stat(filePath, (statError, stat) => {
    if (statError || !stat.isFile()) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Arquivo nao encontrado.");
      return;
    }

    const contentType = mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, {
      "content-type": contentType,
      "cache-control": contentType.startsWith("text/html") ? "no-store" : "public, max-age=86400"
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "content-type,x-api-key"
    });
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/health") {
    const storedCount = readStoredTelemetry().length;
    sendJson(res, 200, { ok: true, latestTelemetryAt: latestTelemetry?.receivedAt || null, storedCount });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/latest") {
    sendJson(res, 200, { latest: latestTelemetry, history });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/reports") {
    const records = filterRecords(url);
    sendJson(res, 200, { summary: buildSummary(records), records });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/reports.csv") {
    const records = filterRecords(url);
    sendDownload(res, "text/csv; charset=utf-8", reportFileName("csv"), buildCsv(records));
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/reports.pdf") {
    const records = filterRecords(url);
    const summary = buildSummary(records);
    sendDownload(res, "application/pdf", reportFileName("pdf"), createPdfBuffer(records, summary));
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/events") {
    handleSse(req, res);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/telemetry") {
    if (!hasValidApiKey(req, url)) {
      sendJson(res, 401, { ok: false, error: "Chave da API invalida." });
      return;
    }

    try {
      const body = await readJsonBody(req);
      const packet = normalizeTelemetry(body, req);
      addTelemetry(packet);
      sendJson(res, 201, { ok: true, receivedAt: packet.receivedAt });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message });
    }
    return;
  }

  if (req.method === "GET" || req.method === "HEAD") {
    serveStatic(res, url.pathname);
    return;
  }

  sendJson(res, 405, { ok: false, error: "Metodo nao permitido." });
});

loadInitialTelemetry();

server.listen(PORT, HOST, () => {
  console.log(`${PROJECT_NAME} rodando em http://${HOST}:${PORT}`);
});
