const elements = {
  connectionDot: document.querySelector("#connectionDot"),
  connectionText: document.querySelector("#connectionText"),
  statusLabel: document.querySelector("#statusLabel"),
  lastUpdate: document.querySelector("#lastUpdate"),
  deviceValue: document.querySelector("#deviceValue"),
  uptimeValue: document.querySelector("#uptimeValue"),
  soilRaw: document.querySelector("#soilRaw"),
  soilPercent: document.querySelector("#soilPercent"),
  soilMeter: document.querySelector("#soilMeter"),
  rainRaw: document.querySelector("#rainRaw"),
  rainPercent: document.querySelector("#rainPercent"),
  rainState: document.querySelector("#rainState"),
  distanceValue: document.querySelector("#distanceValue"),
  objectState: document.querySelector("#objectState"),
  motionValue: document.querySelector("#motionValue"),
  pirState: document.querySelector("#pirState"),
  alarmValue: document.querySelector("#alarmValue"),
  rssiValue: document.querySelector("#rssiValue"),
  historyCount: document.querySelector("#historyCount"),
  historyChart: document.querySelector("#historyChart"),
  reportFilters: document.querySelector("#reportFilters"),
  fromInput: document.querySelector("#fromInput"),
  toInput: document.querySelector("#toInput"),
  statusFilter: document.querySelector("#statusFilter"),
  csvLink: document.querySelector("#csvLink"),
  pdfLink: document.querySelector("#pdfLink"),
  summaryPeriod: document.querySelector("#summaryPeriod"),
  reportTotal: document.querySelector("#reportTotal"),
  avgSoil: document.querySelector("#avgSoil"),
  avgRain: document.querySelector("#avgRain"),
  alarmCount: document.querySelector("#alarmCount"),
  rainEvents: document.querySelector("#rainEvents"),
  motionEvents: document.querySelector("#motionEvents"),
  objectEvents: document.querySelector("#objectEvents"),
  avgRssi: document.querySelector("#avgRssi"),
  reportTable: document.querySelector("#reportTable"),
  alertList: document.querySelector("#alertList")
};

const tiles = {
  rain: document.querySelector(".rain-marker"),
  distance: document.querySelector(".distance-marker"),
  motion: document.querySelector(".motion-marker"),
  alarm: document.querySelector(".status-card")
};

let history = [];
let reportRecords = [];
let lastTelemetryAt = 0;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function setConnection(state, label) {
  elements.connectionDot.className = `connection-dot ${state}`;
  elements.connectionText.textContent = label;
}

function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "--";
  return Number(value).toFixed(digits);
}

function formatPercent(value) {
  return `${formatNumber(value)}%`;
}

function formatUptime(ms) {
  if (!ms && ms !== 0) return "Ligado ha --";
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return `Ligado ha ${hours}h ${minutes}min`;
  return `Ligado ha ${minutes}min`;
}

function formatLocalDateTime(isoDate) {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "--";
  return date.toLocaleString("pt-BR", {
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function statusText(status) {
  const labels = {
    NORMAL: "Normal",
    CHUVA: "Chuva",
    MOVIMENTO: "Movimento",
    OBJETO: "Objeto"
  };
  return labels[status] || status || "Aguardando dados";
}

function setAlert(element, isAlert) {
  if (!element) return;
  element.classList.toggle("alert", Boolean(isAlert));
}

function renderHistoryChart() {
  const visible = history.slice(-24);
  elements.historyCount.textContent = `${history.length} ${history.length === 1 ? "leitura" : "leituras"}`;

  if (visible.length === 0) {
    elements.historyChart.innerHTML = '<p class="empty-chart">Aguardando primeiras leituras da ESP32</p>';
    return;
  }

  elements.historyChart.innerHTML = visible.map((packet) => {
    const soil = clamp(packet.soil?.percent ?? 0, 0, 100);
    const rain = clamp(packet.rain?.percent ?? 0, 0, 100);
    const motion = packet.pir?.motionDetected || packet.distance?.objectNear ? 100 : 0;
    const title = `${formatLocalDateTime(packet.receivedAt)} | Solo ${soil}% | Chuva ${rain}%`;
    return `
      <div class="history-bar" title="${title}">
        <span class="history-rain" style="height:${Math.max(4, rain)}%"></span>
        <span class="history-motion" style="height:${motion ? 45 : 4}%"></span>
        <span class="history-soil" style="height:${Math.max(4, soil)}%"></span>
      </div>
    `;
  }).join("");
}

function renderAlerts(packet) {
  if (!elements.alertList || !packet) return;

  const alerts = [];
  if (packet.pir?.motionDetected) {
    alerts.push({ type: "warning", title: "Movimento detectado", detail: "Area da plantacao em alerta." });
  }
  if (packet.rain?.isRaining) {
    alerts.push({ type: "info", title: "Chuva iniciada", detail: `Intensidade registrada: ${packet.rain.percent}%` });
  }
  if (packet.distance?.objectNear) {
    alerts.push({ type: "danger", title: "Objeto proximo", detail: `${formatNumber(packet.distance.cm, 1)} cm do sensor ultrassonico.` });
  }
  if ((packet.soil?.percent ?? 0) < 35) {
    alerts.push({ type: "warning", title: "Solo seco", detail: `Umidade atual: ${packet.soil.percent}%` });
  }
  if (alerts.length === 0) {
    alerts.push({ type: "info", title: "Sistema estavel", detail: "Nenhum alerta critico no momento." });
  }

  elements.alertList.innerHTML = alerts.slice(0, 3).map((alert) => `
    <article class="${alert.type}">
      <span class="alert-dot"></span>
      <div>
        <strong>${alert.title}</strong>
        <small>${alert.detail}</small>
      </div>
    </article>
  `).join("");
}

function updateDashboard(packet) {
  if (!packet) return;
  lastTelemetryAt = Date.now();

  const soilPercent = clamp(packet.soil?.percent ?? 0, 0, 100);
  const rainPercent = clamp(packet.rain?.percent ?? 0, 0, 100);
  const status = packet.alarm?.status || "NORMAL";
  const isAlarm = Boolean(packet.alarm?.active);

  elements.statusLabel.textContent = statusText(status);
  elements.lastUpdate.textContent = `Atualizado em ${formatLocalDateTime(packet.receivedAt)}`;
  elements.deviceValue.textContent = `Dispositivo ${packet.deviceId || "--"}`;
  elements.uptimeValue.textContent = formatUptime(packet.system?.uptimeMs);

  elements.soilRaw.textContent = `ADC ${formatNumber(packet.soil?.raw)}`;
  elements.soilPercent.textContent = formatPercent(soilPercent);
  elements.soilMeter.style.width = `${soilPercent}%`;

  elements.rainRaw.textContent = `ADC ${formatNumber(packet.rain?.raw)}`;
  elements.rainPercent.textContent = formatPercent(rainPercent);
  elements.rainState.textContent = packet.rain?.isRaining ? "Chuva detectada" : "Sem chuva";

  elements.distanceValue.textContent = packet.distance?.cm ? `${formatNumber(packet.distance.cm, 1)} cm` : "Fora";
  elements.objectState.textContent = packet.distance?.objectNear ? "Objeto dentro do limite" : "Area livre";

  elements.motionValue.textContent = packet.pir?.motionDetected ? "Sim" : "Nao";
  elements.pirState.textContent = packet.pir?.ready ? "Sensor pronto" : "Sensor aquecendo";

  elements.alarmValue.textContent = isAlarm ? "Ativo" : "Desligado";
  elements.rssiValue.textContent = packet.network?.rssi ? `${formatNumber(packet.network.rssi)} dBm` : "-- dBm";

  setAlert(tiles.rain, packet.rain?.isRaining);
  setAlert(tiles.distance, packet.distance?.objectNear);
  setAlert(tiles.motion, packet.pir?.motionDetected);
  setAlert(tiles.alarm, isAlarm);

  renderHistoryChart();
  renderAlerts(packet);
}

function buildReportParams(includeLimit = false) {
  const params = new URLSearchParams();
  if (elements.fromInput.value) params.set("from", elements.fromInput.value);
  if (elements.toInput.value) params.set("to", elements.toInput.value);
  if (elements.statusFilter.value && elements.statusFilter.value !== "TODOS") {
    params.set("status", elements.statusFilter.value);
  }
  if (includeLimit) params.set("limit", "120");
  return params;
}

function updateDownloadLinks() {
  const params = buildReportParams(false).toString();
  elements.csvLink.href = `/api/reports.csv${params ? `?${params}` : ""}`;
  elements.pdfLink.href = `/api/reports.pdf${params ? `?${params}` : ""}`;
}

function renderSummary(summary) {
  const first = summary.period?.first ? formatLocalDateTime(summary.period.first) : "--";
  const last = summary.period?.last ? formatLocalDateTime(summary.period.last) : "--";
  elements.summaryPeriod.textContent = summary.totalRecords ? `${first} ate ${last}` : "Sem periodo";
  elements.reportTotal.textContent = summary.totalRecords ?? 0;
  elements.avgSoil.textContent = summary.averages?.soilPercent === null ? "--%" : `${formatNumber(summary.averages?.soilPercent, 1)}%`;
  elements.avgRain.textContent = summary.averages?.rainPercent === null ? "--%" : `${formatNumber(summary.averages?.rainPercent, 1)}%`;
  elements.alarmCount.textContent = summary.events?.alarms ?? 0;
  elements.rainEvents.textContent = summary.events?.rain ?? 0;
  elements.motionEvents.textContent = summary.events?.motion ?? 0;
  elements.objectEvents.textContent = summary.events?.objectNear ?? 0;
  elements.avgRssi.textContent = summary.averages?.rssi === null ? "-- dBm" : `${formatNumber(summary.averages?.rssi, 1)} dBm`;
}

function renderReportTable(records) {
  const visible = records.slice(-120).reverse();

  if (visible.length === 0) {
    elements.reportTable.innerHTML = '<tr><td colspan="7">Nenhuma leitura encontrada</td></tr>';
    return;
  }

  elements.reportTable.innerHTML = visible.map((packet) => `
    <tr class="${packet.alarm?.active ? "alert-row" : ""}">
      <td>${formatLocalDateTime(packet.receivedAt)}</td>
      <td>${formatPercent(packet.soil?.percent)} <small>ADC ${formatNumber(packet.soil?.raw)}</small></td>
      <td>${formatPercent(packet.rain?.percent)} <small>${packet.rain?.isRaining ? "chuva" : "seco"}</small></td>
      <td>${packet.distance?.cm ? `${formatNumber(packet.distance.cm, 1)} cm` : "Fora"}</td>
      <td>${packet.pir?.motionDetected ? "Movimento" : packet.pir?.ready ? "Sem mov." : "Aquecendo"}</td>
      <td>${statusText(packet.alarm?.status)}</td>
      <td>${packet.network?.rssi ? `${formatNumber(packet.network.rssi)} dBm` : "--"}</td>
    </tr>
  `).join("");
}

async function loadReports() {
  updateDownloadLinks();
  const params = buildReportParams(false).toString();
  const response = await fetch(`/api/reports${params ? `?${params}` : ""}`, { cache: "no-store" });
  const data = await response.json();
  reportRecords = Array.isArray(data.records) ? data.records : [];
  renderSummary(data.summary);
  renderReportTable(reportRecords);
}

async function loadSnapshot() {
  try {
    const response = await fetch("/api/latest", { cache: "no-store" });
    const data = await response.json();
    history = Array.isArray(data.history) ? data.history : [];
    renderHistoryChart();
    updateDashboard(data.latest);
  } catch {
    setConnection("offline", "Servidor sem resposta");
  }
}

function connectEvents() {
  if (!window.EventSource) {
    setConnection("offline", "Navegador sem eventos");
    return;
  }

  const events = new EventSource("/api/events");

  events.addEventListener("open", () => {
    setConnection("online", "Online");
  });

  events.addEventListener("snapshot", (event) => {
    const data = JSON.parse(event.data);
    history = Array.isArray(data.history) ? data.history : [];
    renderHistoryChart();
    updateDashboard(data.latest);
  });

  events.addEventListener("telemetry", (event) => {
    const packet = JSON.parse(event.data);
    history = [...history.slice(-119), packet];
    reportRecords = [...reportRecords.slice(-119), packet];
    setConnection("online", "Recebendo telemetria");
    updateDashboard(packet);
    loadReports().catch(() => {});
  });

  events.addEventListener("error", () => {
    setConnection("offline", "Reconectando telemetria");
  });
}

elements.reportFilters.addEventListener("submit", (event) => {
  event.preventDefault();
  loadReports().catch(() => setConnection("offline", "Falha ao carregar relatorio"));
});

setInterval(() => {
  if (lastTelemetryAt && Date.now() - lastTelemetryAt > 12000) {
    setConnection("offline", "ESP32 sem sinal recente");
  }
}, 3000);

loadSnapshot();
loadReports().catch(() => setConnection("offline", "Falha nos relatorios"));
connectEvents();
