#include <WiFi.h>
#include <esp_mac.h>

void setup() {
  Serial.begin(115200);
  delay(300);
  pinMode(2, OUTPUT);  // LED onboard di GPIO2 (umum di ESP32 DevKit V1)

  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);

  Serial.println();
  Serial.println("=== TES ESP32 ===");
  Serial.printf("Chip      : %s rev %d.%d\n", ESP.getChipModel(),
                ESP.getChipRevision() / 100, ESP.getChipRevision() % 100);
  Serial.printf("Core      : %d\n", ESP.getChipCores());
  Serial.printf("CPU clock : %lu MHz\n", (unsigned long)getCpuFrequencyMhz());
  Serial.printf("Flash     : %lu MB\n", (unsigned long)(ESP.getFlashChipSize() / (1024 * 1024)));
  Serial.printf("Free heap : %lu bytes\n", (unsigned long)ESP.getFreeHeap());
  Serial.printf("MAC       : %02X:%02X:%02X:%02X:%02X:%02X\n",
                mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  Serial.println("=================");
}

void loop() {
  static uint32_t n = 0;
  digitalWrite(2, HIGH);
  Serial.printf("[%lu] LED ON   (uptime %lu s)\n", ++n, millis() / 1000);
  delay(500);
  digitalWrite(2, LOW);
  Serial.printf("[%lu] LED OFF\n", n);
  delay(500);
}
