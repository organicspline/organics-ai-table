#pragma once
#include <stddef.h>
typedef int nvs_handle_t;
enum { NVS_READONLY, NVS_READWRITE };
#define nvs_flash_init() ESP_OK
#define nvs_open(name, mode, handle) (*(handle) = 1, ESP_OK)
#define nvs_commit(handle) (void)(handle)
#define nvs_close(handle) (void)(handle)
int nvs_set_blob(nvs_handle_t handle, const char *key, const void *value, size_t size);
int nvs_get_blob(nvs_handle_t handle, const char *key, void *value, size_t *size);
