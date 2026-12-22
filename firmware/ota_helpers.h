#pragma once

#include <algorithm>
#include <string>

#include "esp_ota_ops.h"
#include "esp_partition.h"
#include "esphome/components/sha256/sha256.h"
#include "esphome/core/application.h"

inline int running_firmware_matches(size_t size, const std::string &version) {
  const esp_partition_t *partition = esp_ota_get_running_partition();
  if (partition == nullptr || size > partition->size) return -1;

  esphome::sha256::SHA256 digest;
  digest.init();
  uint8_t buffer[1024];
  for (size_t offset = 0; offset < size;) {
    const size_t count = std::min(sizeof(buffer), size - offset);
    if (esp_partition_read(partition, offset, buffer, count) != ESP_OK) return -1;
    digest.add(buffer, count);
    offset += count;
    esphome::App.feed_wdt();
  }
  digest.calculate();
  return digest.equals_hex(version.c_str()) ? 1 : 0;
}
