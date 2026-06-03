#include <Wire.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#if __has_include("secrets.h")
#include "secrets.h"
#else
#define WIFI_SSID "CONFIGURE_WIFI_SSID"
#define WIFI_PASSWORD "CONFIGURE_WIFI_PASSWORD"
#define API_URL "https://espantalho-iot.discloud.app/api/telemetry"
#define API_KEY "CONFIGURE_API_KEY"
#define DEVICE_ID "espantalho-01"
#endif

#define SPEAKER_PIN 23
#define HL69_PIN 34
#define RAIN_PIN 35
#define HW740_PIN 27

#define TRIG_PIN 5
#define ECHO_PIN 18

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);

#define SPEAKER_FREQ 1000
#define SPEAKER_RES 8
#define SPEAKER_VOLUME_MAX 128

#define HW740_ACTIVE_STATE HIGH
#define HW740_RANGE_CM 500
#define HW740_HORIZONTAL_ANGLE 120
#define HW740_VERTICAL_ANGLE 90
#define HW740_WARMUP_MS 30000

#define TELEMETRY_INTERVAL_MS 1000
#define WIFI_RETRY_INTERVAL_MS 5000

int soilMoistureRaw;
int soilMoisturePercent;

int rainRaw;
int rainPercent;

long duration;
float distance;

bool isRaining;
bool objetoPerto;
bool hw740Ready;
bool movimentoHW740;
bool alarmeAtivo;

unsigned long hw740StartTime;
unsigned long lastTelemetrySent = 0;
unsigned long lastWifiRetry = 0;
int lastHttpCode = 0;

void showStartupMessage(const char* line1, const char* line2) {
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 16);
  display.print(line1);
  display.setCursor(0, 30);
  display.print(line2);
  display.display();
}

void connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  showStartupMessage("Espantalho IoT", "Conectando WiFi");
  Serial.print("Conectando ao WiFi");

  unsigned long startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < 20000) {
    delay(500);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\nWiFi conectado. IP: ");
    Serial.println(WiFi.localIP());
    showStartupMessage("WiFi conectado", WiFi.localIP().toString().c_str());
  } else {
    Serial.println("\nWiFi nao conectado. Tentando novamente durante o loop.");
    showStartupMessage("WiFi sem conexao", "Tentando no loop");
  }

  delay(900);
}

void maintainWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  if (millis() - lastWifiRetry >= WIFI_RETRY_INTERVAL_MS) {
    lastWifiRetry = millis();
    Serial.println("Tentando reconectar WiFi...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  }
}

String getStatusText() {
  if (isRaining) {
    return "CHUVA";
  }
  if (movimentoHW740) {
    return "MOVIMENTO";
  }
  if (objetoPerto) {
    return "OBJETO";
  }
  return "NORMAL";
}

String boolToJson(bool value) {
  return value ? "true" : "false";
}

String buildTelemetryPayload() {
  String payload = "{";
  payload += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  payload += "\"soilMoistureRaw\":" + String(soilMoistureRaw) + ",";
  payload += "\"soilMoisturePercent\":" + String(soilMoisturePercent) + ",";
  payload += "\"rainRaw\":" + String(rainRaw) + ",";
  payload += "\"rainPercent\":" + String(rainPercent) + ",";
  payload += "\"isRaining\":" + boolToJson(isRaining) + ",";
  payload += "\"distanceCm\":" + String(distance, 1) + ",";
  payload += "\"objectNear\":" + boolToJson(objetoPerto) + ",";
  payload += "\"pirReady\":" + boolToJson(hw740Ready) + ",";
  payload += "\"motionDetected\":" + boolToJson(movimentoHW740) + ",";
  payload += "\"alarmActive\":" + boolToJson(alarmeAtivo) + ",";
  payload += "\"status\":\"" + getStatusText() + "\",";
  payload += "\"rssi\":" + String(WiFi.RSSI()) + ",";
  payload += "\"uptimeMs\":" + String(millis());
  payload += "}";
  return payload;
}

int executePost(HTTPClient &http, const String &payload) {
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", API_KEY);
  int httpCode = http.POST(payload);
  http.end();
  return httpCode;
}

void sendTelemetry() {
  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  if (millis() - lastTelemetrySent < TELEMETRY_INTERVAL_MS) {
    return;
  }

  lastTelemetrySent = millis();
  String payload = buildTelemetryPayload();
  String url = String(API_URL);
  int httpCode = -1;

  if (url.startsWith("https://")) {
    WiFiClientSecure client;
    client.setInsecure();
    HTTPClient http;

    if (http.begin(client, url)) {
      httpCode = executePost(http, payload);
    }
  } else {
    WiFiClient client;
    HTTPClient http;

    if (http.begin(client, url)) {
      httpCode = executePost(http, payload);
    }
  }

  lastHttpCode = httpCode;

  Serial.print("Envio web HTTP: ");
  Serial.println(httpCode);
}

void setup() {
  pinMode(HL69_PIN, INPUT);
  pinMode(RAIN_PIN, INPUT);
  pinMode(HW740_PIN, INPUT);

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  ledcAttach(SPEAKER_PIN, SPEAKER_FREQ, SPEAKER_RES);

  Serial.begin(115200);
  hw740StartTime = millis();

  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println(F("Falha ao inicializar OLED"));
    for (;;);
  }

  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);

  connectWiFi();
}

void loop() {
  maintainWiFi();

  soilMoistureRaw = analogRead(HL69_PIN);
  soilMoisturePercent = map(soilMoistureRaw, 4095, 1500, 0, 100);
  soilMoisturePercent = constrain(soilMoisturePercent, 0, 100);

  rainRaw = analogRead(RAIN_PIN);
  rainPercent = map(rainRaw, 4095, 1500, 0, 100);
  rainPercent = constrain(rainPercent, 0, 100);

  isRaining = rainPercent >= 25;

  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);

  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  duration = pulseIn(ECHO_PIN, HIGH, 30000);
  distance = duration * 0.034 / 2;

  objetoPerto = distance > 0 && distance <= 200;

  hw740Ready = millis() - hw740StartTime >= HW740_WARMUP_MS;
  movimentoHW740 = hw740Ready && digitalRead(HW740_PIN) == HW740_ACTIVE_STATE;
  alarmeAtivo = isRaining || objetoPerto || movimentoHW740;

  if (alarmeAtivo) {
    ledcWrite(SPEAKER_PIN, SPEAKER_VOLUME_MAX);
  } else {
    ledcWrite(SPEAKER_PIN, 0);
  }

  sendTelemetry();

  display.clearDisplay();
  display.setTextSize(1);

  display.setCursor(0, 0);
  display.print("--- MONITORAMENTO ---");

  display.setCursor(0, 10);
  display.print("Solo:");
  display.print(soilMoisturePercent);
  display.print("% Chuva:");
  display.print(rainPercent);
  display.print("%");

  display.setCursor(0, 22);
  display.print("Dist: ");
  if (distance <= 0 || distance > 400) {
    display.print("Fora");
  } else {
    display.print(distance, 1);
    display.print(" cm");
  }

  display.setCursor(0, 34);
  display.print("HW740: ");
  if (!hw740Ready) {
    display.print("AQUECENDO");
  } else if (movimentoHW740) {
    display.print("MOVIMENTO");
  } else {
    display.print("SEM MOV.");
  }

  display.setCursor(0, 46);
  display.print("Status: ");
  display.print(getStatusText());

  display.setCursor(0, 56);
  display.print("Buz:");
  display.print(alarmeAtivo ? "ON" : "OFF");
  display.print(" Web:");
  if (WiFi.status() != WL_CONNECTED) {
    display.print("OFF");
  } else if (lastHttpCode == 0) {
    display.print("...");
  } else {
    display.print(lastHttpCode);
  }

  display.display();

  Serial.print("Solo: ");
  Serial.print(soilMoisturePercent);
  Serial.print("% | Chuva: ");
  Serial.print(rainPercent);
  Serial.print("% | Distancia: ");
  Serial.print(distance);
  Serial.print(" cm | HW740: ");
  if (!hw740Ready) {
    Serial.print("AQUECENDO");
  } else {
    Serial.print(movimentoHW740 ? "MOVIMENTO" : "SEM MOVIMENTO");
  }
  Serial.print(" | Alcance: ");
  Serial.print(HW740_RANGE_CM);
  Serial.print(" cm | Angulos H/V: ");
  Serial.print(HW740_HORIZONTAL_ANGLE);
  Serial.print("/");
  Serial.print(HW740_VERTICAL_ANGLE);
  Serial.print(" graus | WiFi: ");
  Serial.print(WiFi.status() == WL_CONNECTED ? "OK" : "OFF");
  Serial.print(" | HTTP: ");
  Serial.print(lastHttpCode);
  Serial.print(" | Buzzer: ");
  Serial.println(alarmeAtivo ? "APITANDO" : "DESLIGADO");

  delay(200);
}
