#pragma once
#include <stdio.h>
typedef struct { int tx_buffer_size, rx_buffer_size; } usb_serial_jtag_driver_config_t;
#define usb_serial_jtag_driver_install(config) ((void)(config), ESP_OK)
#define usb_serial_jtag_read_bytes(data, size, wait) ((void)(data), 0)
#define usb_serial_jtag_write_bytes(data, size, wait) fwrite(data, 1, size, stdout)
