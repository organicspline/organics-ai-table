// The parts of ui.c that the test has to reach. Everything else goes through touches and lines, see ui_main.c.
#include "ui.c"
bool host_holding(void) { return s_hold_us != 0; }
void host_layout(int layout) { s_look.layout = layout, build(NULL); }

// The pictures of the documentation (gallery.mjs) are drawn on a paper, with the fonts, colors and figures of the display.
static uint16_t *s_paper;
static int s_paper_w, s_paper_h;
void host_paper(int w, int h, uint32_t color)
{
    free(s_paper);
    s_paper = malloc((size_t)(s_paper_w = w) * (s_paper_h = h) * 2);
    for (int i = 0; i < w * h; i++) s_paper[i] = lv_color_to_u16(lv_color_hex(color));
}
const uint16_t *host_paper_pixels(int *count) { *count = s_paper_w * s_paper_h; return s_paper; }

void host_rect(int x, int y, int w, int h, uint32_t color)
{
    for (int j = y; j < y + h; j++)
        for (int i = x; i < x + w; i++) s_paper[j * s_paper_w + i] = lv_color_to_u16(lv_color_hex(color));
}

// align: l, c or r. face: 0 head, 1 body text, 2 the large number while asleep. Says so if the text is wider than w.
void host_text(int x, int y, int w, char align, int typo, int face, int size, uint32_t color, const char *text)
{
    const uint8_t *start = face == 0 ? TYPOS[typo].head : face == 1 ? TYPOS[typo].text : TYPOS[typo].huge;
    const uint8_t *end = face == 0 ? TYPOS[typo].head_end : face == 1 ? TYPOS[typo].text_end : TYPOS[typo].huge_end;
    lv_font_t *f = lv_tiny_ttf_create_data_ex(start, end - start, size, LV_FONT_KERNING_NORMAL, 256);
    lv_point_t used;
    lv_text_get_size(&used, text, f, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
    if (used.x > w) printf("too wide by %d: %s\n", (int)used.x - w, text);

    lv_obj_t *canvas = lv_canvas_create(lv_screen_active());
    lv_canvas_set_buffer(canvas, s_paper, s_paper_w, s_paper_h, LV_COLOR_FORMAT_RGB565);
    lv_layer_t layer;
    lv_canvas_init_layer(canvas, &layer);
    lv_draw_label_dsc_t d;
    lv_draw_label_dsc_init(&d);
    d.font = f;
    d.color = lv_color_hex(color);
    d.text = text;
    d.align = align == 'c' ? LV_TEXT_ALIGN_CENTER : align == 'r' ? LV_TEXT_ALIGN_RIGHT : LV_TEXT_ALIGN_LEFT;
    lv_area_t area = {x, y, x + w - 1, y + used.y - 1};
    lv_draw_label(&layer, &d, &area);
    lv_canvas_finish_layer(canvas, &layer);
    lv_obj_delete(canvas);
    lv_tiny_ttf_destroy(f);
}

// tick: beat of the movement, or -1 for a figure that stands still without a sign. zoom: whole number
void host_figure(int x, int y, int set, int kind, int status, int tick, int scale, int zoom, uint32_t background)
{
    int size = 16 * scale + 8;
    uint16_t *px = malloc((size_t)size * size * 2);
    mascot_draw(px, &SETS[set].fig[kind], status, tick < 0 ? (mascot_pose_t){0} : mascot_pose(status, tick, 0), lv_color_hex(background), scale);
    for (int j = 0; j < size * zoom; j++)
        for (int i = 0; i < size * zoom; i++) s_paper[(y + j) * s_paper_w + x + i] = px[j / zoom * size + i / zoom];
    free(px);
}

// Prints the names of the fonts and worlds. For each world and tone: ground, text, second text, and for each status its color, the one behind the figure and the one of the status word.
static unsigned hex(lv_color_t c) { return c.red << 16 | c.green << 8 | c.blue; }
void host_looks(void)
{
    for (int i = 0; i < TYPO_N; i++) printf("font %s\n", tr(TYPOS[i].name));
    typeof(s_look) before = s_look;
    for (s_look.world = 0; s_look.world < WORLD_N; s_look.world++) {
        printf("world %s\n", tr(WORLD_NAMES[s_look.world]));
        for (s_look.tone = 0; s_look.tone < TONE_N; s_look.tone++) {
            printf("colors %06x %06x %06x", (unsigned)L->bg, (unsigned)L->ink, (unsigned)L->sub);
            for (int st = 0; st < 5; st++) printf(" %06x %06x %06x", hex(tile_color(st)), hex(stage_color(tile_color(st))), hex(mark_color(st)));
            putchar('\n');
        }
    }
    s_look = before;
}
