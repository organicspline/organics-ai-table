// Organics AI Table: shows agents and the pages of the Mac, reports presses and sound.
#include "esp_check.h"
#include "esp_log.h"
#include "gt911.h"
#include "i2c.h"
#include "io_extension.h"
#include "link.h"
#include "lvgl_port.h"
#include "rgb_lcd_port.h"
#include "ui.h"

static const char *TAG = "main";

#define LOCKED(call) do { if (lvgl_port_lock(-1)) { call; lvgl_port_unlock(); } } while (0)
static void on_state(const board_state_t *state) { LOCKED(ui_set_state(state)); }
static void on_page(const page_t *page) { LOCKED(ui_set_page(page)); }
static void on_outdated(void) { LOCKED(ui_outdated()); }
static void on_note(note_kind_t kind, const char *text, const char *detail) { LOCKED(ui_note(kind, text, detail)); }

void app_main(void)
{
    DEV_I2C_Init();
    IO_EXTENSION_Init();
    waveshare_rgb_lcd_bl_off();
    esp_lcd_touch_handle_t touch = touch_gt911_init(DEV_I2C_Get_Bus_Device());
    esp_lcd_panel_handle_t panel = waveshare_esp32_s3_rgb_lcd_init();
    ESP_ERROR_CHECK(lvgl_port_init(panel, touch));
    LOCKED(ui_init());
    waveshare_rgb_lcd_bl_on();
    static const link_events_t events = {on_state, on_page, on_note, on_outdated};
    link_start(&events);
    ESP_LOGI(TAG, "ready");
}
