#include "mic.h"

#include <math.h>
#include <stdatomic.h>
#include <string.h>

#include "driver/i2s_std.h"
#include "esp_check.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "i2c.h"
#include "link.h"

#define RATE 16000
#define MAX_SECONDS 60
#define FRAMES 480   // 30 ms
#define ES7210 0x40

static const char *TAG = "mic";
static atomic_int s_state = MIC_OFF, s_level, s_seconds;
static atomic_bool s_stop, s_keep;

typedef struct { uint8_t reg, value; } reg_t;

// Register sequence for 16 kHz, 16 bit, I2S, MCLK 4.096 MHz (data sheet ES7210, values as in Espressif's driver)
static const reg_t ON[] = {
    {0x00, 0xFF}, {0x00, 0x32}, {0x09, 0x30}, {0x0A, 0x30}, {0x23, 0x2A}, {0x22, 0x0A}, {0x21, 0x2A}, {0x20, 0x0A},
    {0x11, 0x60}, {0x12, 0x00}, {0x40, 0xC3}, {0x41, 0x70}, {0x42, 0x70}, {0x43, 0x1A}, {0x44, 0x1A}, {0x45, 0x1A}, {0x46, 0x1A},
    {0x47, 0x08}, {0x48, 0x08}, {0x49, 0x08}, {0x4A, 0x08}, {0x07, 0x20}, {0x02, 0xC1}, {0x04, 0x01}, {0x05, 0x00},
    {0x06, 0x04}, {0x4B, 0x0F}, {0x4C, 0x0F}, {0x00, 0x71}, {0x00, 0x41}};
static const reg_t OFF[] = {{0x47, 0xFF}, {0x48, 0xFF}, {0x49, 0xFF}, {0x4A, 0xFF}, {0x4B, 0xFF}, {0x4C, 0xFF}, {0x40, 0xC0}, {0x01, 0x7F}, {0x06, 0x07}};

static esp_err_t write_regs(i2c_master_dev_handle_t dev, const reg_t *list, size_t n)
{
    for (size_t i = 0; i < n; i++) ESP_RETURN_ON_ERROR(i2c_master_transmit(dev, (const uint8_t *)&list[i], 2, 100), TAG, "register %02x", list[i].reg);
    return ESP_OK;
}

static esp_err_t open_mic(i2s_chan_handle_t *rx, i2c_master_dev_handle_t *dev)
{
    i2s_chan_config_t chan = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_1, I2S_ROLE_MASTER);
    chan.dma_frame_num = FRAMES;
    ESP_RETURN_ON_ERROR(i2s_new_channel(&chan, NULL, rx), TAG, "I2S");
    i2s_std_config_t cfg = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO),
        .gpio_cfg = {.mclk = 6, .bclk = 44, .ws = 16, .dout = I2S_GPIO_UNUSED, .din = 43},
    };
    ESP_RETURN_ON_ERROR(i2s_channel_init_std_mode(*rx, &cfg), TAG, "I2S format");
    ESP_RETURN_ON_ERROR(i2s_channel_enable(*rx), TAG, "I2S start");   // the converter needs the clock already while it is set up
    i2c_device_config_t at = {.dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = ES7210, .scl_speed_hz = 400000};
    ESP_RETURN_ON_ERROR(i2c_master_bus_add_device(DEV_I2C_Get_Bus_Device(), &at, dev), TAG, "I2C");
    return write_regs(*dev, ON, sizeof ON / sizeof *ON);
}

static void mic_task(void *arg)
{
    i2s_chan_handle_t rx = NULL;
    i2c_master_dev_handle_t dev = NULL;
    static int16_t in[FRAMES * 2], out[FRAMES];
    bool ok = open_mic(&rx, &dev) == ESP_OK;
    int blocks = 0, limit = MAX_SECONDS * RATE / FRAMES;
    while (ok && !s_stop && blocks < limit) {
        size_t got = 0;
        if (i2s_channel_read(rx, in, sizeof in, &got, 500) != ESP_OK || got != sizeof in) {
            ok = false;
            break;
        }
        int64_t sum = 0;
        for (int i = 0; i < FRAMES; i++) {
            out[i] = (int16_t)((in[2 * i] + in[2 * i + 1]) / 2);
            sum += (int32_t)out[i] * out[i];
        }
        if (++blocks <= 5) continue;   // settling
        float loud = 20 * log10f(sqrtf((float)sum / FRAMES) + 1);   // 0 to 90 dB
        s_level = loud < 25 ? 0 : loud > 75 ? 100 : (int)((loud - 25) * 2);
        s_seconds = blocks * FRAMES / RATE;
        link_audio(out, sizeof out);
    }
    if (dev) {
        write_regs(dev, OFF, sizeof OFF / sizeof *OFF);
        i2c_master_bus_rm_device(dev);
    }
    if (rx) {
        i2s_channel_disable(rx);
        i2s_del_channel(rx);
    }
    link_say(ok && (s_keep || !s_stop) ? "end" : "drop");
    if (!ok) ESP_LOGE(TAG, "recording failed");
    s_state = ok ? MIC_OFF : MIC_FAILED;
    vTaskDelete(NULL);
}

bool mic_start(void)
{
    if (s_state == MIC_ON) return false;
    s_stop = s_keep = false;
    s_level = s_seconds = 0;
    s_state = MIC_ON;
    if (xTaskCreatePinnedToCore(mic_task, "mic", 6144, NULL, 5, NULL, 0) == pdPASS) return true;
    s_state = MIC_FAILED;
    return false;
}

void mic_stop(bool keep)
{
    s_keep = keep;
    s_stop = true;
}

mic_state_t mic_state(void) { return s_state; }
int mic_level(void) { return s_level; }
int mic_seconds(void) { return s_seconds; }
