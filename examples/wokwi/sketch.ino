#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <esp_system.h>
#include <mbedtls/md.h>
#include <time.h>
#include <string.h>
#include <stdio.h>

const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";
const char* API_URL = "https://smart-road-accident-backend.vercel.app/api/accidents";
const char* DEVICE_ID = "ROAD_DEVICE_001";
const char* DEVICE_SECRET = "75e750f95edee584d52a1caedc4561e41dd7f2bc6dd93d1a99a1a6b1003a3c06";

constexpr int BUTTON_PIN = 25;
constexpr int FAILED_LED_PIN = 18;
constexpr int ACCEPTED_LED_PIN = 19;

String makeNonce() {
  char nonce[17];
  snprintf(
      nonce,
      sizeof(nonce),
      "%08lx%08lx",
      static_cast<unsigned long>(esp_random()),
      static_cast<unsigned long>(esp_random()));
  return String(nonce);
}

String signRequest(const String& message) {
  const mbedtls_md_info_t* digestInfo =
      mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  if (digestInfo == nullptr) {
    Serial.println("Unable to initialize SHA-256.");
    return "";
  }

  unsigned char digest[32];
  const int result = mbedtls_md_hmac(
      digestInfo,
      reinterpret_cast<const unsigned char*>(DEVICE_SECRET),
      strlen(DEVICE_SECRET),
      reinterpret_cast<const unsigned char*>(message.c_str()),
      message.length(),
      digest);
  if (result != 0) {
    Serial.printf("Unable to create request signature: %d\n", result);
    return "";
  }

  char hex[65];
  for (int i = 0; i < 32; i++) {
    snprintf(hex + i * 2, 3, "%02x", digest[i]);
  }
  hex[64] = '\0';
  return String(hex);
}

bool sendAccident() {
  if (strlen(DEVICE_SECRET) < 32 ||
      String(DEVICE_SECRET).startsWith("REPLACE_WITH_")) {
    Serial.println("Set DEVICE_SECRET to the matching Vercel device secret.");
    return false;
  }
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Cannot send report: Wi-Fi is not connected.");
    return false;
  }

  const time_t now = time(nullptr);
  if (now < 1700000000) {
    Serial.println("Cannot send report: waiting for network time synchronization.");
    return false;
  }

  const String timestamp = String(static_cast<unsigned long>(now));
  const String nonce = makeNonce();
  const String body =
      "{\"deviceId\":\"" + String(DEVICE_ID) +
      "\",\"eventType\":\"SUSPECTED_ACCIDENT\"" +
      ",\"latitude\":11.5942"
      ",\"longitude\":37.3908"
      ",\"source\":\"WOKWI_SIMULATION\"}";
  const String signature = signRequest(timestamp + "." + nonce + "." + body);
  if (signature.length() != 64) {
    return false;
  }

  WiFiClientSecure client;
  // Wokwi demo only. Use CA certificate validation on real hardware.
  client.setInsecure();

  HTTPClient http;
  if (!http.begin(client, API_URL)) {
    Serial.println("Unable to initialize HTTPS request.");
    return false;
  }

  http.setTimeout(15000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Id", DEVICE_ID);
  http.addHeader("X-Device-Timestamp", timestamp);
  http.addHeader("X-Device-Nonce", nonce);
  http.addHeader("X-Device-Signature", signature);

  const int status = http.POST(body);
  const String response = http.getString();
  http.end();

  Serial.printf("Accident API response (%d): %s\n", status, response.c_str());
  return status == HTTP_CODE_CREATED;
}

void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(FAILED_LED_PIN, OUTPUT);
  pinMode(ACCEPTED_LED_PIN, OUTPUT);
  digitalWrite(FAILED_LED_PIN, LOW);
  digitalWrite(ACCEPTED_LED_PIN, LOW);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, 6);
  Serial.print("Connecting to Wokwi Wi-Fi");
  const unsigned long wifiStartedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - wifiStartedAt < 20000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Wi-Fi connection failed; restart the simulation to retry.");
    return;
  }
  Serial.println("Wi-Fi connected.");

  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  Serial.print("Synchronizing clock");
  const unsigned long clockStartedAt = millis();
  while (time(nullptr) < 1700000000 &&
         millis() - clockStartedAt < 20000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();
  Serial.println("Press the green Simulate Accident button to submit a report.");
}

void loop() {
  static bool buttonWasPressed = false;
  const bool buttonIsPressed = digitalRead(BUTTON_PIN) == LOW;

  if (buttonIsPressed && !buttonWasPressed) {
    delay(30);
    if (digitalRead(BUTTON_PIN) == LOW) {
      digitalWrite(FAILED_LED_PIN, LOW);
      digitalWrite(ACCEPTED_LED_PIN, LOW);

      Serial.println("Button press detected; submitting accident report.");
      const bool accepted = sendAccident();
      digitalWrite(ACCEPTED_LED_PIN, accepted ? HIGH : LOW);
      digitalWrite(FAILED_LED_PIN, accepted ? LOW : HIGH);
    }
  }
  buttonWasPressed = buttonIsPressed;
  delay(10);
}
