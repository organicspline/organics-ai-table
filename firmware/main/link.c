#include "link.h"

#include <stdio.h>
#include <string.h>

#include "cJSON.h"
#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "esp_check.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "mbedtls/base64.h"

#define LINE_MAX_BYTES 16384
#define PROTOCOL 5   // in both directions, as in bridge/lock.mjs
#define STR(x) #x
#define MARK(kind, version) "\n" kind STR(version) " "   // how every line to the Mac begins
#ifdef ORGANICS_DEBUG
#define LINK_STACK 24576   // the screenshot is drawn in this task
#define TX_BUFFER 8192     // one line of a screenshot has to fit in one piece
#else
#define TX_BUFFER 4096
#define LINK_STACK 8192
#endif

static const char *TAG = "link";
static link_events_t s_on;
static board_state_t *s_state;
static page_t *s_page;
static volatile bool s_outdated;   // the last line had another version: only locking still goes out

// Copies text and never cuts it inside a UTF-8 character.
static bool copy_text(char *dst, size_t size, const cJSON *item)
{
    if (!cJSON_IsString(item) || !item->valuestring) return false;
    size_t n = strnlen(item->valuestring, size);
    if (n == size) {
        n = size - 1;
        while (n > 0 && ((unsigned char)item->valuestring[n] & 0xC0) == 0x80) n--;
    }
    memcpy(dst, item->valuestring, n);
    dst[n] = 0;
    return true;
}

static bool copy_int(int *dst, const cJSON *item, int max)
{
    if (!cJSON_IsNumber(item) || !(item->valuedouble >= 0) || item->valuedouble > max) return false;
    *dst = (int)item->valuedouble;
    return true;
}

static bool parse_status(agent_status_t *status, agent_kind_t *kind, const cJSON *o)
{
    static const char *const names[] = {"wait", "err", "run", "done", "idle"};
    const cJSON *s = cJSON_GetObjectItemCaseSensitive(o, "s");
    const cJSON *g = cJSON_GetObjectItemCaseSensitive(o, "g");
    if (!cJSON_IsString(s) || !cJSON_IsString(g)) return false;
    *kind = !strcmp(g->valuestring, "claude") ? KIND_CLAUDE : !strcmp(g->valuestring, "codex") ? KIND_CODEX : KIND_OTHER;
    for (int i = 0; i < 5; i++)
        if (!strcmp(s->valuestring, names[i])) {
            *status = (agent_status_t)i;
            return true;
        }
    return false;
}

static bool parse_agent(agent_t *a, const cJSON *o)
{
    int minutes = 0;
    if (!parse_status(&a->status, &a->kind, o) || !copy_int(&minutes, cJSON_GetObjectItemCaseSensitive(o, "m"), 99999) ||
        !copy_int(&a->key, cJSON_GetObjectItemCaseSensitive(o, "i"), 999999)) return false;
    a->minutes = (uint32_t)minutes;
    const cJSON *subs = cJSON_GetObjectItemCaseSensitive(o, "u"), *waiting = cJSON_GetObjectItemCaseSensitive(o, "w");
    if ((subs && !copy_int(&a->subs, subs, 9999)) || (waiting && !copy_int(&a->subs_waiting, waiting, 9999))) return false;
    return copy_text(a->project, sizeof a->project, cJSON_GetObjectItemCaseSensitive(o, "p")) &&
           copy_text(a->device, sizeof a->device, cJSON_GetObjectItemCaseSensitive(o, "d")) &&
           copy_text(a->title, sizeof a->title, cJSON_GetObjectItemCaseSensitive(o, "t")) &&
           copy_text(a->label, sizeof a->label, cJSON_GetObjectItemCaseSensitive(o, "l")) &&
           copy_text(a->sober, sizeof a->sober, cJSON_GetObjectItemCaseSensitive(o, "j"));
}

// cJSON goes down recursively (up to 1000 levels) and would blow the stack. Our format has 3 levels.
static bool shallow(const char *line, size_t len)
{
    int depth = 0;
    bool text = false;
    for (size_t i = 0; i < len; i++) {
        char c = line[i];
        if (text) {
            if (c == '\\') i++;
            else if (c == '"') text = false;
        } else if (c == '"') text = true;
        else if (c == '{' || c == '[') {
            if (++depth > 3) return false;
        } else if (c == '}' || c == ']') depth--;
    }
    return true;
}

static bool parse_filter(filter_view_t *f, const cJSON *root)
{
    const cJSON *o, *numbers = cJSON_GetObjectItemCaseSensitive(root, "q");
    if (!copy_int(&f->device, cJSON_GetObjectItemCaseSensitive(root, "d"), 99) ||
        !copy_int(&f->hits, cJSON_GetObjectItemCaseSensitive(root, "m"), 9999) ||
        !copy_text(f->text, sizeof f->text, cJSON_GetObjectItemCaseSensitive(root, "t")) ||
        !copy_text(f->project, sizeof f->project, cJSON_GetObjectItemCaseSensitive(root, "c"))) return false;
    cJSON_ArrayForEach(o, cJSON_GetObjectItemCaseSensitive(root, "v"))
        if (f->device_n == FILTER_DEVICES || !copy_text(f->devices[f->device_n++], sizeof f->devices[0], o)) return false;
    cJSON_ArrayForEach(o, cJSON_GetObjectItemCaseSensitive(root, "p")) {
        if (f->name_n == FILTER_NAMES || !copy_text(f->names[f->name_n], sizeof f->names[0], o) ||
            !copy_int(&f->numbers[f->name_n], cJSON_GetArrayItem(numbers, f->name_n), 999999)) return false;
        f->name_n++;
    }
    return true;
}

static bool parse_state(board_state_t *st, const cJSON *root)
{
    memset(st, 0, sizeof *st);
    const cJSON *o, *list = cJSON_GetObjectItemCaseSensitive(root, "a"), *filter = cJSON_GetObjectItemCaseSensitive(root, "f");
    if (filter && !parse_filter(&st->filter, filter)) return false;
    if (!copy_int(&st->lock, cJSON_GetObjectItemCaseSensitive(root, "k"), 2) ||
        !copy_text(st->language, sizeof st->language, cJSON_GetObjectItemCaseSensitive(root, "z")) ||
        !copy_text(st->host, sizeof st->host, cJSON_GetObjectItemCaseSensitive(root, "h")) ||
        !copy_int(&st->total, cJSON_GetObjectItemCaseSensitive(root, "n"), 9999) ||
        !copy_int(&st->waiting, cJSON_GetObjectItemCaseSensitive(root, "w"), 9999) ||
        !copy_int(&st->running, cJSON_GetObjectItemCaseSensitive(root, "r"), 9999) || !cJSON_IsArray(list)) return false;
    cJSON_ArrayForEach(o, list)
        if (st->count == MAX_AGENTS || !parse_agent(&st->agents[st->count++], o)) return false;
    return true;
}

static bool parse_page(page_t *p, const cJSON *root)
{
    memset(p, 0, sizeof *p);
    const cJSON *o, *list = cJSON_GetObjectItemCaseSensitive(root, "a"), *key = cJSON_GetObjectItemCaseSensitive(root, "i"), *ask = cJSON_GetObjectItemCaseSensitive(root, "w");
    if ((key && !copy_int(&p->key, key, 999999)) || (ask && !copy_int(&p->ask, ask, 1))) return false;
    if (!parse_status(&p->status, &p->kind, root) || !copy_int(&p->nonce, cJSON_GetObjectItemCaseSensitive(root, "x"), INT32_MAX) ||
        !copy_text(p->head, sizeof p->head, cJSON_GetObjectItemCaseSensitive(root, "p")) ||
        !copy_text(p->sub, sizeof p->sub, cJSON_GetObjectItemCaseSensitive(root, "c")) ||
        !copy_text(p->text, sizeof p->text, cJSON_GetObjectItemCaseSensitive(root, "b")) || !cJSON_IsArray(list)) return false;
    cJSON_ArrayForEach(o, list) {
        if (p->count == PAGE_BUTTONS || !copy_int(&p->button[p->count].flags, cJSON_GetObjectItemCaseSensitive(o, "f"), 7) ||
            !copy_text(p->button[p->count].name, sizeof p->button[0].name, cJSON_GetObjectItemCaseSensitive(o, "n"))) return false;
        const cJSON *hint = cJSON_GetObjectItemCaseSensitive(o, "h");
        if (hint && !copy_text(p->button[p->count].hint, sizeof p->button[0].hint, hint)) return false;
        p->count++;
    }
    cJSON_ArrayForEach(o, cJSON_GetObjectItemCaseSensitive(root, "r")) {
        if (p->row_n == PAGE_ROWS || !parse_status(&p->row[p->row_n].status, &p->row[p->row_n].kind, o) ||
            !copy_int(&p->row[p->row_n].minutes, cJSON_GetObjectItemCaseSensitive(o, "m"), 99999) ||
            !copy_int(&p->row[p->row_n].type, cJSON_GetObjectItemCaseSensitive(o, "k"), 2) ||
            !copy_text(p->row[p->row_n].title, sizeof p->row[0].title, cJSON_GetObjectItemCaseSensitive(o, "t")) ||
            !copy_text(p->row[p->row_n].label, sizeof p->row[0].label, cJSON_GetObjectItemCaseSensitive(o, "l")) ||
            !copy_text(p->row[p->row_n].sober, sizeof p->row[0].sober, cJSON_GetObjectItemCaseSensitive(o, "j"))) return false;
        p->row_n++;
    }
    return true;
}

// Kinds of lines: "l" list, "d" page, "m" note, "c" close the page
static bool handle_line(const char *line, size_t len)
{
    if (!shallow(line, len)) return false;
    cJSON *root = cJSON_ParseWithLength(line, len);
    if (!root) return false;
    const cJSON *version = cJSON_GetObjectItemCaseSensitive(root, "v");
    char kind[4] = "", text[184], detail[184] = "";
    int note = NOTE_SMALL;
    if (cJSON_IsNumber(version)) {
        s_outdated = version->valuedouble != PROTOCOL;
        if (s_outdated) s_on.outdated();
    }
    bool ok = cJSON_IsNumber(version) && !s_outdated && copy_text(kind, sizeof kind, cJSON_GetObjectItemCaseSensitive(root, "y"));
    if (ok && !strcmp(kind, "l")) {
        if ((ok = parse_state(s_state, root))) s_on.state(s_state);
    } else if (ok && !strcmp(kind, "d")) {
        if ((ok = parse_page(s_page, root))) s_on.page(s_page);
        memset(s_page, 0, sizeof *s_page);
    } else if (ok && !strcmp(kind, "m")) {
        const cJSON *big = cJSON_GetObjectItemCaseSensitive(root, "k"), *more = cJSON_GetObjectItemCaseSensitive(root, "t");
        ok = copy_text(text, sizeof text, cJSON_GetObjectItemCaseSensitive(root, "b")) && (!big || copy_int(&note, big, NOTE_FAILED)) &&
             (!more || copy_text(detail, sizeof detail, more));
        if (ok) s_on.note((note_kind_t)note, text, detail);
    } else if (ok && !strcmp(kind, "c")) s_on.page(NULL);
    else ok = false;
    cJSON_Delete(root);
    return ok;
}

#ifdef ORGANICS_DEBUG
#include "lvgl_port.h"
void ui_debug_look(const int v[6]);
void ui_debug_scroll(int y);

// "!look w t f s e a" sets the look (-1 only shows it), "!scroll y" scrolls the list, "!shot" sends the screen as Base64, "!tap x y" taps, "!hold x y ms" holds.
static void debug_command(const char *cmd)
{
    int x, y, v[6] = {-1};
    if (sscanf(cmd, "!look %d %d %d %d %d %d", v, v + 1, v + 2, v + 3, v + 4, v + 5) >= 1 && lvgl_port_lock(-1)) {
        ui_debug_look(v);
        lvgl_port_unlock();
    }
    if (sscanf(cmd, "!scroll %d", &y) == 1 && lvgl_port_lock(-1)) {
        ui_debug_scroll(y);
        lvgl_port_unlock();
    }
    if (!strcmp(cmd, "!mem")) {
        TaskHandle_t lvgl = xTaskGetHandle("lvgl");
        printf("MEM link=%u lvgl=%u intern=%u psram=%u\n", (unsigned)uxTaskGetStackHighWaterMark(NULL),
               lvgl ? (unsigned)uxTaskGetStackHighWaterMark(lvgl) : 0, (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL),
               (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
        return;
    }
    if (sscanf(cmd, "!tap %d %d", &x, &y) == 2 && lvgl_port_lock(-1)) {
        lv_point_t p = {x, y};
        lv_display_trigger_activity(NULL);   // counts like a touch, otherwise the display falls asleep in the middle of a test
        lv_obj_t *o = lv_indev_search_obj(lv_screen_active(), &p);
        if (o) lv_obj_send_event(o, LV_EVENT_CLICKED, NULL);
        lvgl_port_unlock();
    }
    int ms;
    if (sscanf(cmd, "!hold %d %d %d", &x, &y, &ms) == 3 && lvgl_port_lock(-1)) {
        lv_point_t p = {x, y};
        lv_obj_t *o = lv_indev_search_obj(lv_screen_active(), &p);
        if (o) lv_obj_send_event(o, LV_EVENT_PRESSED, NULL);
        lvgl_port_unlock();
        vTaskDelay(pdMS_TO_TICKS(ms));
        if (lvgl_port_lock(-1)) {
            if (o) lv_obj_send_event(o, LV_EVENT_PRESSING, NULL);
            if (o) lv_obj_send_event(o, LV_EVENT_RELEASED, NULL);
            lvgl_port_unlock();
        }
    }
    if (strcmp(cmd, "!shot") || !lvgl_port_lock(-1)) return;
    lv_draw_buf_t *shot = lv_snapshot_take(lv_screen_active(), LV_COLOR_FORMAT_RGB565);
    lvgl_port_unlock();
    if (!shot) {
        ESP_LOGE(TAG, "no memory for the screenshot");
        return;
    }
    printf("\nSHOT %d %d\n", (int)shot->header.w, (int)shot->header.h);
    fflush(stdout);
    unsigned char out[1100];
    for (int row = 0; row < shot->header.h; row++, vTaskDelay(1))
        for (int part = 0; part < 2; part++) {
            size_t n = 0;
            mbedtls_base64_encode(out, sizeof out, &n, shot->data + row * shot->header.stride + part * 800, 800);
            out[n++] = '\n';
            usb_serial_jtag_write_bytes(out, n, pdMS_TO_TICKS(1000));   // in blocks, printf would go byte by byte
        }
    printf("ENDSHOT\n");
    fflush(stdout);
    if (lvgl_port_lock(-1)) {
        lv_draw_buf_destroy(shot);
        lvgl_port_unlock();
    }
}
#endif

static void link_task(void *arg)
{
    char *line = heap_caps_malloc(LINE_MAX_BYTES, MALLOC_CAP_SPIRAM);
    s_state = heap_caps_malloc(sizeof *s_state, MALLOC_CAP_SPIRAM);
    s_page = heap_caps_malloc(sizeof *s_page, MALLOC_CAP_SPIRAM);
    ESP_ERROR_CHECK(line && s_state && s_page ? ESP_OK : ESP_ERR_NO_MEM);
    size_t used = 0;
    bool overflow = false;
    uint8_t chunk[256];
    for (;;) {
        int n = usb_serial_jtag_read_bytes(chunk, sizeof chunk, pdMS_TO_TICKS(500));
        for (int i = 0; i < n; i++) {
            if (chunk[i] != '\n') {
                if (used < LINE_MAX_BYTES) line[used++] = (char)chunk[i];
                else overflow = true;
                continue;
            }
#ifdef ORGANICS_DEBUG
            if (!overflow && used > 0 && used < 40 && line[0] == '!') {
                char cmd[40];
                memcpy(cmd, line, used);
                cmd[used] = 0;
                debug_command(cmd);
                used = 0;
                continue;
            }
#endif
            if (overflow || !used || !handle_line(line, used)) ESP_LOGW(TAG, "line dropped (%u bytes%s)", (unsigned)used, overflow ? ", too long" : "");
            used = 0;
            overflow = false;
        }
    }
}

// Short wait: this runs in the display task. If the word gets lost, it comes again.
void link_say(const char *word)
{
    char line[32];
    if (s_outdated && strcmp(word, "sleep")) return;
    int n = snprintf(line, sizeof line, MARK("@", PROTOCOL) "%s\n", word);
    usb_serial_jtag_write_bytes(line, n, pdMS_TO_TICKS(20));
}

void link_audio(const void *pcm, size_t size)
{
    static unsigned char line[1300] = MARK("#", PROTOCOL);
    const size_t head = sizeof MARK("#", PROTOCOL) - 1;
    size_t n = 0;
    if (s_outdated || size > 960 || mbedtls_base64_encode(line + head, sizeof line - head - 1, &n, pcm, size)) return;
    line[head + n] = '\n';
    usb_serial_jtag_write_bytes(line, head + n + 1, pdMS_TO_TICKS(100));
}

void link_start(const link_events_t *events)
{
    s_on = *events;
    usb_serial_jtag_driver_config_t cfg = {.tx_buffer_size = TX_BUFFER, .rx_buffer_size = LINE_MAX_BYTES};
    ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&cfg));
    usb_serial_jtag_vfs_use_driver();
    ESP_ERROR_CHECK(xTaskCreatePinnedToCore(link_task, "link", LINK_STACK, NULL, 3, NULL, 0) == pdPASS ? ESP_OK : ESP_ERR_NO_MEM);
}
