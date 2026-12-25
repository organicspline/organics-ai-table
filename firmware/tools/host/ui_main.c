// The real ui.c and link.c on the Mac, with LVGL, a clock and a finger that the test moves. Usage: ui [stored language in hex [stored look in hex]]
//   {...}         a line from the Mac         !wait ms      time passes
//   !down <text>  finger on the last label with this text, !up lifts it, !tap <text> does both
//   !press x y    taps at this place
//   !layout n     0 Large, 1 Technical        !outdated     ui_outdated() without link.c, which blocks too
//   !texts        prints every visible text   !holding      whether a hold is running
//   !light        brightness of the display, 0 is full
//   !shot <file>  writes the pixels of the display, 800 x 480 in RGB565
//   !looks, !paper, !rect, !text, !figure and !save <file> are for the drawings of gallery.mjs, see ui_host.c
#include "link.c"
#include "lvgl.h"
#include "mic.h"
#include "nvs_flash.h"
#include "ui.h"

bool host_holding(void);
void host_layout(int layout);
void host_looks(void);
void host_paper(int w, int h, uint32_t color);
const uint16_t *host_paper_pixels(int *count);
void host_rect(int x, int y, int w, int h, uint32_t color);
void host_text(int x, int y, int w, char align, int typo, int face, int size, uint32_t color, const char *text);
void host_figure(int x, int y, int set, int kind, int status, int tick, int scale, int zoom, uint32_t background);

static int64_t s_now = 1000000;
int64_t esp_timer_get_time(void) { return s_now; }
static uint32_t ticks(void) { return s_now / 1000; }
static int s_light;
void IO_EXTENSION_Pwm_Output(int value) { s_light = value; }

static struct { char key[8], data[80]; size_t size; } s_store[2];   // look and language
int nvs_set_blob(nvs_handle_t handle, const char *key, const void *value, size_t size)
{
    int i = !strcmp(key, "lang");
    strcpy(s_store[i].key, key);
    memcpy(s_store[i].data, value, s_store[i].size = size);
    if (i) printf("saved %.*s\n", (int)size, (const char *)value);
    else {
        printf("look ");
        for (size_t k = 0; k < size; k++) printf("%02x", ((const uint8_t *)value)[k]);
        putchar('\n');
    }
    return ESP_OK;
}
int nvs_get_blob(nvs_handle_t handle, const char *key, void *value, size_t *size)
{
    int i = !strcmp(key, "lang");
    if (!s_store[i].key[0] || s_store[i].size > *size) return 1;
    memcpy(value, s_store[i].data, *size = s_store[i].size);
    return ESP_OK;
}

static bool s_recording;
bool mic_start(void) { return s_recording = true; }
void mic_stop(bool keep)
{
    if (s_recording) link_say(keep ? "end" : "drop");
    s_recording = false;
}
mic_state_t mic_state(void) { return s_recording ? MIC_ON : MIC_OFF; }
int mic_level(void) { return 100; }
int mic_seconds(void) { return 60; }

static bool s_down;
static lv_point_t s_finger;
static void touch(lv_indev_t *indev, lv_indev_data_t *data)
{
    data->point = s_finger;
    data->state = s_down ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
}
static void flush(lv_display_t *display, const lv_area_t *area, uint8_t *pixels) { lv_display_flush_ready(display); }
static void run(int ms)
{
    for (int i = 0; i < ms; i += 10) s_now += 10000, lv_timer_handler();
}

// Prints all visible labels, or finds the last one with this text: that one is on top.
static lv_obj_t *walk(lv_obj_t *o, const char *find)
{
    lv_obj_t *found = NULL;
    if (lv_obj_has_flag(o, LV_OBJ_FLAG_HIDDEN)) return NULL;
    if (lv_obj_check_type(o, &lv_label_class)) {
        const char *text = lv_label_get_text(o);
        if (find && strstr(text, find)) found = o;
        if (!find && text[0]) {
            printf("text ");
            for (; *text; text++) putchar(*text == '\n' ? ' ' : *text);
            putchar('\n');
        }
    }
    for (uint32_t i = 0; i < lv_obj_get_child_count(o); i++) {
        lv_obj_t *below = walk(lv_obj_get_child(o, i), find);
        if (below) found = below;
    }
    return found;
}
static void press(int x, int y)
{
    s_finger = (lv_point_t){x, y};
    s_down = true;
    run(50);
}
static void put_finger(const char *text)
{
    lv_obj_update_layout(lv_screen_active());
    lv_obj_t *o = walk(lv_screen_active(), text);
    if (!o) {
        printf("no label %s\n", text);
        exit(1);
    }
    lv_area_t area;
    lv_obj_get_coords(o, &area);
    press((area.x1 + area.x2) / 2, (area.y1 + area.y2) / 2);
}

static void save(const char *path, const uint16_t *px, int count)
{
    FILE *file = fopen(path, "wb");
    if (!file || fwrite(px, 2, count, file) != (size_t)count || fclose(file)) {
        printf("cannot write %s\n", path);
        exit(1);
    }
}

// The commands that draw on the paper
static bool draw(const char *line)
{
    int x, y, w, h, set, kind, status, tick, scale, zoom, at = 0;
    unsigned color;
    char align;
    if (sscanf(line, "!paper %d %d %x", &w, &h, &color) == 3) host_paper(w, h, color);
    else if (sscanf(line, "!rect %d %d %d %d %x%n", &x, &y, &w, &h, &color, &at) == 5 && !line[at]) host_rect(x, y, w, h, color);
    else if (sscanf(line, "!text %d %d %d %c %d %d %d %x %n", &x, &y, &w, &align, &set, &kind, &scale, &color, &at) == 8 && at) host_text(x, y, w, align, set, kind, scale, color, line + at);
    else if (sscanf(line, "!figure %d %d %d %d %d %d %d %d %x%n", &x, &y, &set, &kind, &status, &tick, &scale, &zoom, &color, &at) == 9 && !line[at]) host_figure(x, y, set, kind, status, tick, scale, zoom, color);
    else if (!strncmp(line, "!save ", 6)) {
        const uint16_t *px = host_paper_pixels(&w);
        save(line + 6, px, w);
    } else return false;
    return true;
}

int main(int argc, char **argv)
{
    static uint16_t pixels[800 * 480];
    static char line[LINE_MAX_BYTES + 2];
    int value, y;
    for (int arg = 1; arg < argc && arg < 3; arg++) {
        int i = arg == 1, n = 0;
        for (unsigned byte; sscanf(argv[arg] + 2 * n, "%2x", &byte) == 1; n++) s_store[i].data[n] = (char)byte;
        strcpy(s_store[i].key, i ? "lang" : "look");
        s_store[i].size = n;
    }
    lv_init();
    lv_tick_set_cb(ticks);
    lv_display_t *display = lv_display_create(800, 480);
    lv_display_set_color_format(display, LV_COLOR_FORMAT_RGB565);
    lv_display_set_buffers(display, pixels, NULL, sizeof pixels, LV_DISPLAY_RENDER_MODE_DIRECT);
    lv_display_set_flush_cb(display, flush);
    lv_indev_t *indev = lv_indev_create();
    lv_indev_set_type(indev, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(indev, touch);
    s_on = (link_events_t){ui_set_state, ui_set_page, ui_note, ui_outdated};
    s_state = calloc(1, sizeof *s_state), s_page = calloc(1, sizeof *s_page);
    ui_init();
    while (fgets(line, sizeof line, stdin)) {
        line[strcspn(line, "\n")] = 0;
        if (line[0] == '{') {
            if (!handle_line(line, strlen(line))) printf("dropped\n");
            run(50);
        } else if (sscanf(line, "!wait %d", &value) == 1) run(value);
        else if (sscanf(line, "!layout %d", &value) == 1) host_layout(value);
        else if (!strncmp(line, "!down ", 6)) put_finger(line + 6);
        else if (!strncmp(line, "!tap ", 5)) put_finger(line + 5), s_down = false, run(50);
        else if (sscanf(line, "!press %d %d", &value, &y) == 2) press(value, y), s_down = false, run(50);
        else if (!strcmp(line, "!up")) s_down = false, run(50);
        else if (!strcmp(line, "!outdated")) ui_outdated();
        else if (!strcmp(line, "!texts")) run(50), walk(lv_screen_active(), NULL);
        else if (!strcmp(line, "!light")) printf("light %d\n", s_light);
        else if (!strcmp(line, "!holding")) printf("holding %d\n", host_holding());
        else if (!strncmp(line, "!shot ", 6)) run(50), save(line + 6, pixels, 800 * 480);
        else if (!strcmp(line, "!looks")) host_looks();
        else if (!draw(line)) return 2;
    }
}
