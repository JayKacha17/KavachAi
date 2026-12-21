/*
 * KavachMesh Anchor Node Firmware (ESP32)
 * ---------------------------------------
 * Zero-infrastructure emergency relay node supporting:
 *   1. Web Bluetooth (BLE GATT Server) for Android/Desktop Chrome PWAs
 *      - Service UUID: 4fafc201-1fb5-459e-8fcc-c5c9c331914b
 *      - TX Notify:    beb5483e-36e1-4688-b7f5-ea07361b26a8
 *      - RX Write:     cba1d466-344c-4be3-ab3f-189f80dd7518
 *      - Sensors:      6e400003-b5a3-f393-e0a9-e50e24dcca9e
 *   2. Zero-Internet Wi-Fi SoftAP + HTTP Sync API (works on iOS Safari too!)
 *      - SSID: KavachMesh-Node-01  (Open or change AP_PASS below)
 *      - GET  http://192.168.4.1/api/sync
 *      - POST http://192.168.4.1/api/packet
 *      - GET  http://192.168.4.1/   (Minimal offline HTML fallback)
 *   3. Node-to-Node Store-and-Forward Relay over ESP-NOW (no Wi-Fi router needed!)
 *      - Deduplicates packet IDs using a circular ring buffer
 *      - Decrements TTL on every hop to prevent broadcast storms
 *
 * Board: ESP32 Dev Module (Arduino ESP32 core 2.0.14+ / 3.x)
 * Optional sensors:
 *   - DHT22 temp/humidity on GPIO 4 (leave disconnected to use simulated demo values)
 *   - Ultrasonic HC-SR04 drain/tank depth on TRIG=12, ECHO=14
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <esp_now.h>

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

// -------- Configuration --------
#define NODE_ID             "ANCHOR-01"
#define AP_SSID             "KavachMesh-Node-01"
#define AP_PASSWORD         ""  // Empty = open emergency portal; set 8+ chars if restricted
#define ENABLE_SOFTAP       true
#define ENABLE_ESPNOW_RELAY true
#define LED_PIN             2

#define SERVICE_UUID        "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define TX_CHAR_UUID        "beb5483e-36e1-4688-b7f5-ea07361b26a8"
#define RX_CHAR_UUID        "cba1d466-344c-4be3-ab3f-189f80dd7518"
#define SENSOR_CHAR_UUID    "6e400003-b5a3-f393-e0a9-e50e24dcca9e"

// -------- Store-and-Forward Ring Buffer --------
static const int MAX_PACKETS = 20;
static const int MAX_SEEN_IDS = 64;
static const int MAX_PACKET_LEN = 240;

String packetRing[MAX_PACKETS];
int packetWriteIdx = 0;
int packetCount = 0;

String seenIds[MAX_SEEN_IDS];
int seenWriteIdx = 0;

// -------- Globals --------
BLECharacteristic *txCharacteristic = nullptr;
BLECharacteristic *sensorCharacteristic = nullptr;
bool bleClientConnected = false;
String bleRxAccumulator = "";

WebServer httpServer(80);
DNSServer dnsServer;

unsigned long lastTelemetryMs = 0;
uint8_t broadcastAddress[] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

// -------- Helpers --------
String extractJsonField(const String &json, const String &key) {
  String needle = "\"" + key + "\":\"";
  int start = json.indexOf(needle);
  if (start < 0) return "";
  start += needle.length();
  int end = json.indexOf("\"", start);
  if (end < 0) return "";
  return json.substring(start, end);
}

int extractJsonInt(const String &json, const String &key, int fallback) {
  String needle = "\"" + key + "\":";
  int start = json.indexOf(needle);
  if (start < 0) return fallback;
  start += needle.length();
  int end = start;
  while (end < json.length() && (isDigit(json[end]) || json[end] == '-')) end++;
  if (end == start) return fallback;
  return json.substring(start, end).toInt();
}

bool hasSeenId(const String &id) {
  if (id.length() == 0) return false;
  for (int i = 0; i < MAX_SEEN_IDS; i++) {
    if (seenIds[i] == id) return true;
  }
  return false;
}

void markSeenId(const String &id) {
  if (id.length() == 0) return;
  seenIds[seenWriteIdx] = id;
  seenWriteIdx = (seenWriteIdx + 1) % MAX_SEEN_IDS;
}

String decrementTtl(const String &json, int newTtl) {
  int pos = json.indexOf("\"l\":");
  if (pos < 0) return json;
  int valStart = pos + 4;
  int valEnd = valStart;
  while (valEnd < json.length() && isDigit(json[valEnd])) valEnd++;
  return json.substring(0, valStart) + String(newTtl) + json.substring(valEnd);
}

void storePacket(const String &rawJson) {
  packetRing[packetWriteIdx] = rawJson;
  packetWriteIdx = (packetWriteIdx + 1) % MAX_PACKETS;
  if (packetCount < MAX_PACKETS) packetCount++;
}

String buildTelemetryJson() {
  // Replace with DHT22 / HC-SR04 readings when hardware sensors are wired.
  float tempC = 38.4 + (sin(millis() / 30000.0) * 1.2);
  int humidity = 52;
  int drainPct = 48 + (millis() / 20000) % 25;
  int tankPct = 34;
  String json = "{";
  json += "\"node\":\"" NODE_ID "\",";
  json += "\"tempC\":" + String(tempC, 1) + ",";
  json += "\"hum\":" + String(humidity) + ",";
  json += "\"drainPct\":" + String(drainPct) + ",";
  json += "\"tankPct\":" + String(tankPct) + ",";
  json += "\"buffered\":" + String(packetCount);
  json += "}";
  return json;
}

void notifyBleClients(const String &rawJson) {
  if (!bleClientConnected || txCharacteristic == nullptr) return;
  txCharacteristic->setValue((uint8_t *)rawJson.c_str(), rawJson.length());
  txCharacteristic->notify();
}

void relayOverEspNow(const String &rawJson) {
#if ENABLE_ESPNOW_RELAY
  if (rawJson.length() > MAX_PACKET_LEN) return;
  esp_now_send(broadcastAddress, (const uint8_t *)rawJson.c_str(), rawJson.length());
#endif
}

// Unified ingest from BLE, HTTP SoftAP, or ESP-NOW
void handleIncomingPacket(const String &rawJson, const String &origin) {
  String trimmed = rawJson;
  trimmed.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return;

  String id = extractJsonField(trimmed, "i");
  if (id.length() > 0 && hasSeenId(id)) {
    Serial.printf("[DEDUP] Dropped seen packet %s from %s\n", id.c_str(), origin.c_str());
    return;
  }
  markSeenId(id);
  storePacket(trimmed);

  digitalWrite(LED_PIN, HIGH);
  Serial.printf("[RX %s] Stored %s (%d bytes)\n", origin.c_str(), id.c_str(), trimmed.length());

  // Push to connected BLE phone immediately
  if (origin != "BLE") {
    notifyBleClients(trimmed);
  }

  // Forward node-to-node if TTL remains
  int ttl = extractJsonInt(trimmed, "l", 0);
  if (ttl > 1) {
    String forwarded = decrementTtl(trimmed, ttl - 1);
    relayOverEspNow(forwarded);
  }
  delay(40);
  digitalWrite(LED_PIN, LOW);
}

// -------- BLE Callbacks --------
class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *pServer) override {
    bleClientConnected = true;
    Serial.println("[BLE] Browser/Phone connected.");
    // Store-and-forward: replay recent packets on connect
    for (int i = 0; i < packetCount; i++) {
      notifyBleClients(packetRing[i]);
      delay(25);
    }
  }
  void onDisconnect(BLEServer *pServer) override {
    bleClientConnected = false;
    Serial.println("[BLE] Disconnected. Restarting advertising...");
    BLEDevice::startAdvertising();
  }
};

class RxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *pCharacteristic) override {
    std::string chunk = pCharacteristic->getValue();
    if (chunk.empty()) return;
    bleRxAccumulator += String(chunk.c_str());
    int nlIdx = bleRxAccumulator.indexOf('\n');
    if (nlIdx >= 0) {
      String full = bleRxAccumulator.substring(0, nlIdx);
      bleRxAccumulator = bleRxAccumulator.substring(nlIdx + 1);
      handleIncomingPacket(full, "BLE");
    } else if (bleRxAccumulator.length() > 700) {
      // Safety cap to prevent unbounded RAM growth from malformed frames
      bleRxAccumulator = "";
    }
  }
};

// -------- ESP-NOW Receive Callback (ESP32 core 2.x compatible signature) --------
void onEspNowRecv(const uint8_t *mac, const uint8_t *incomingData, int len) {
  if (len <= 0 || len > MAX_PACKET_LEN) return;
  char buf[MAX_PACKET_LEN + 1];
  memcpy(buf, incomingData, len);
  buf[len] = '\0';
  handleIncomingPacket(String(buf), "ESP-NOW");
}

// -------- HTTP Local Captive Portal API (Zero-Internet Wi-Fi Hub) --------
void addCorsHeaders() {
  httpServer.sendHeader("Access-Control-Allow-Origin", "*");
  httpServer.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  httpServer.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void setupHttpRoutes() {
  httpServer.on("/", HTTP_GET, []() {
    addCorsHeaders();
    String html = F(
      "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
      "<title>KavachMesh Node</title><style>body{background:#0b1220;color:#e6edf7;font-family:system-ui;padding:20px;}"
      ".card{background:#111a2e;border:1px solid #263554;border-radius:12px;padding:16px;margin-top:12px;}"
      "code{color:#38bdf8;}</style></head><body>"
      "<h2>KavachMesh Offline Hub (" NODE_ID ")</h2>"
      "<p>Zero-internet local relay active. Open the cached KavachMesh PWA or inspect <code>/api/sync</code>.</p>"
      "<div class='card'><strong>Telemetry:</strong><pre>"
    );
    html += buildTelemetryJson();
    html += "</pre><p><strong>Stored Packets:</strong> " + String(packetCount) + "</p></div></body></html>";
    httpServer.send(200, "text/html", html);
  });

  httpServer.on("/api/sync", HTTP_GET, []() {
    addCorsHeaders();
    String out = "{\"node\":\"" NODE_ID "\",\"telemetry\":";
    out += "\"" + buildTelemetryJson() + "\",\"packets\":[";
    bool first = true;
    for (int i = 0; i < packetCount; i++) {
      if (packetRing[i].length() == 0) continue;
      if (!first) out += ",";
      String escaped = packetRing[i];
      escaped.replace("\\", "\\\\");
      escaped.replace("\"", "\\\"");
      out += "\"" + escaped + "\"";
      first = false;
    }
    out += "]}";
    httpServer.send(200, "application/json", out);
  });

  httpServer.on("/api/packet", HTTP_OPTIONS, []() {
    addCorsHeaders();
    httpServer.send(204);
  });

  httpServer.on("/api/packet", HTTP_POST, []() {
    addCorsHeaders();
    String body = httpServer.arg("plain");
    if (body.length() == 0) {
      httpServer.send(400, "application/json", "{\"ok\":false}");
      return;
    }
    handleIncomingPacket(body, "WIFI_HUB");
    httpServer.send(200, "application/json", "{\"ok\":true,\"stored\":" + String(packetCount) + "}");
  });

  httpServer.onNotFound([]() {
    addCorsHeaders();
    httpServer.sendHeader("Location", "http://192.168.4.1/", true);
    httpServer.send(302, "text/plain", "");
  });
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  Serial.println("\n=== KavachMesh Anchor Node Booting ===");

  // 1. Initialize Wi-Fi SoftAP + ESP-NOW (no router / no internet)
  WiFi.mode(WIFI_AP_STA);
#if ENABLE_SOFTAP
  if (strlen(AP_PASSWORD) >= 8) {
    WiFi.softAP(AP_SSID, AP_PASSWORD);
  } else {
    WiFi.softAP(AP_SSID);
  }
  dnsServer.start(53, "*", WiFi.softAPIP());
  setupHttpRoutes();
  httpServer.begin();
  Serial.print("[Wi-Fi Hub] AP SSID: ");
  Serial.print(AP_SSID);
  Serial.print(" | IP: ");
  Serial.println(WiFi.softAPIP());
#endif

#if ENABLE_ESPNOW_RELAY
  if (esp_now_init() == ESP_OK) {
    esp_now_register_recv_cb(onEspNowRecv);
    esp_now_peer_info_t peerInfo = {};
    memcpy(peerInfo.peer_addr, broadcastAddress, 6);
    peerInfo.channel = 0;
    peerInfo.encrypt = false;
    esp_now_add_peer(&peerInfo);
    Serial.println("[ESP-NOW] Broadcast peer relay ready.");
  } else {
    Serial.println("[ESP-NOW] Init failed.");
  }
#endif

  // 2. Initialize BLE GATT Server for Web Bluetooth browsers
  BLEDevice::init("KavachMesh-" NODE_ID);
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());

  BLEService *service = server->createService(SERVICE_UUID);

  txCharacteristic = service->createCharacteristic(
      TX_CHAR_UUID,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  txCharacteristic->addDescriptor(new BLE2902());

  BLECharacteristic *rxCharacteristic = service->createCharacteristic(
      RX_CHAR_UUID,
      BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rxCharacteristic->setCallbacks(new RxCallbacks());

  sensorCharacteristic = service->createCharacteristic(
      SENSOR_CHAR_UUID,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  sensorCharacteristic->addDescriptor(new BLE2902());
  String initTelemetry = buildTelemetryJson();
  sensorCharacteristic->setValue((uint8_t *)initTelemetry.c_str(), initTelemetry.length());

  service->start();
  BLEAdvertising *advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(SERVICE_UUID);
  advertising->setScanResponse(true);
  BLEDevice::startAdvertising();
  Serial.println("[BLE] GATT Server advertising KavachMesh UUID.");
}

void loop() {
#if ENABLE_SOFTAP
  dnsServer.processNextRequest();
  httpServer.handleClient();
#endif

  if (millis() - lastTelemetryMs > 5000) {
    lastTelemetryMs = millis();
    String tel = buildTelemetryJson();
    if (sensorCharacteristic != nullptr) {
      sensorCharacteristic->setValue((uint8_t *)tel.c_str(), tel.length());
      if (bleClientConnected) sensorCharacteristic->notify();
    }
  }
  delay(10);
}
