#include "ui.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

#include "esp_check.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "io_extension.h"
#include "link.h"
#include "lvgl.h"
#include "mascot.h"
#include "mic.h"
#include "nvs_flash.h"
#include "strings.h"

// Colors come from the chosen color world (looks/looks.py)
#define L (&WORLDS[s_look.tone][s_look.world])
#define C_GROUND lv_color_hex(L->bg)
#define C_TAB lv_color_hex(L->tab)
#define C_ON lv_color_hex(L->on)
#define C_LINE lv_color_hex(L->line)
#define C_INK lv_color_hex(L->ink)
#define C_INK2 lv_color_hex(L->sub)
#define C_DARK lv_color_hex(0x10182A)

// Measures of the two layouts: Large is the original view, Technical a grid with hairlines and small cells.
typedef struct {
    str_id_t name;
    int per_page, header, x, y, w, h, gap;        // Grid. per_page: how many tiles there are, in Technical they move along while swiping
    int scale, fig_x, fig_y, text_x, project_y, project_w, title_y;
    int bar_y, bar_h;
    int tile, head, big, text, text_l;            // Font sizes
    int sheet_head, row, row_gap;                 // Page: head and rows of buttons
} layout_t;
#define LAYOUT_N 2
static const layout_t LAYOUTS[LAYOUT_N] = {
    {T_LAYOUT_LARGE, 6, 66, 16, 74, 248, 158, 12, 4, 10, 10, 94, 24, 146, 104, 412, 64, 20, 28, 40, 16, 20, 92, 68, 8},
    {T_LAYOUT_TECHNICAL, 12, 44, 0, 45, 266, 144, 1, 2, 14, 12, 66, 30, 190, 92, 0, 0, 20, 20, 28, 16, 18, 60, 44, 8},
};
#define G (&LAYOUTS[s_look.layout])
#define TECH (s_look.layout == 1)
#define WORDS(id) tr(TECH ? id##_SOBER : id##_PLAYFUL)   // Technical speaks plainly
#define TILE_W (G->w)
#define TILE_H (G->h)
#define HEADER_H (G->header)
#define MAX_TILES 12
#define ROW_H (TILE_H + G->gap)
#define PER_PAGE (G->per_page)
#define CELL_RADIUS 10   // Technical: where lines cross they run together into a small area
#define FIG (G->scale * 16 + 8)
#define RECENT_MAX (TECH ? 36 : 12)
#define ASK_US (35 * 1000000LL)   // a little longer than the prompt on the Mac
#define STALE_US (15 * 1000000LL)
#define HOLD_US 900000LL            // an important button has to be held this long
#define ANSWER_US (12 * 1000000LL)  // after that the Mac counts as silent
#define GLOW_US (20 * 1000000LL)    // how long the sleeping display glows when somebody new is waiting
#define NOTE_US (3500 * 1000LL)
#define DONE_US (2 * 1000000LL)     // how long the layer says that something has worked
#define BLINK_US (60 * 1000000LL)   // asleep and somebody waits: a few quick flashes this often
#define BLINKS 3
#define BLINK_ON_US (200 * 1000LL)  // each flash, and the pause after it

#ifdef ORGANICS_DEBUG
#define MINUTE_MS 1000   // test build: seconds instead of minutes
#else
#define MINUTE_MS 60000
#endif
// The chip counts the other way round: 0 is full brightness, 97 almost off.
#define LIGHT_ON 0
#define LIGHT_SLEEP 90

#define FONT(name) \
    extern const uint8_t name##_start[] asm("_binary_" #name "_ttf_start"); \
    extern const uint8_t name##_end[] asm("_binary_" #name "_ttf_end")
FONT(Nunito_SemiBold);
FONT(Nunito_ExtraBold);
FONT(SourGummy_ExtraBold);
FONT(RubikBubbles_Regular);
FONT(RubikWetPaint_Regular);
FONT(RubikBeastly_Ziffern);
FONT(BarlowCondensed_SemiBold);
FONT(Barlow_Medium);
FONT(ChakraPetch_SemiBold);
FONT(OrganicsMono_Medium);
FONT(OrganicsSans_Medium);

#define TYPO_N 7
static const struct {
    str_id_t name;
    const uint8_t *head, *head_end, *huge, *huge_end;   // huge: only the number while asleep
    const uint8_t *text, *text_end;                     // body text
} TYPOS[TYPO_N] = {
    {T_FONT_CHUBBY, RubikBubbles_Regular_start, RubikBubbles_Regular_end, RubikBubbles_Regular_start, RubikBubbles_Regular_end,
     Nunito_SemiBold_start, Nunito_SemiBold_end},
    {T_FONT_SLIME, RubikWetPaint_Regular_start, RubikWetPaint_Regular_end, RubikWetPaint_Regular_start, RubikWetPaint_Regular_end,
     Nunito_SemiBold_start, Nunito_SemiBold_end},
    {T_FONT_FUR, SourGummy_ExtraBold_start, SourGummy_ExtraBold_end, RubikBeastly_Ziffern_start, RubikBeastly_Ziffern_end,
     Nunito_SemiBold_start, Nunito_SemiBold_end},
    {T_FONT_ROUND, Nunito_ExtraBold_start, Nunito_ExtraBold_end, Nunito_ExtraBold_start, Nunito_ExtraBold_end,
     Nunito_SemiBold_start, Nunito_SemiBold_end},
#define PLAIN(name, head, text) {name, head##_start, head##_end, head##_start, head##_end, text##_start, text##_end}
    PLAIN(T_FONT_BARLOW, BarlowCondensed_SemiBold, Barlow_Medium),
    PLAIN(T_FONT_CHAKRA, ChakraPetch_SemiBold, Barlow_Medium),
    PLAIN(T_FONT_MONO, OrganicsMono_Medium, OrganicsSans_Medium),
};

#define CORNER_N 4
static const struct { str_id_t name; int radius; } CORNERS[CORNER_N] = {{T_CORNER_SHARP, 2}, {T_CORNER_CLEAN, 7}, {T_CORNER_SOFT, 16}, {T_CORNER_ROUND, 30}};
#define TONE_N 2
static const str_id_t TONES[TONE_N] = {T_TONE_BOLD, T_TONE_CALM};
// In the order of looks/looks.py
static const str_id_t WORLD_NAMES[] = {T_WORLD_LAGOON, T_WORLD_DEEP_SEA, T_WORLD_ALGAE, T_WORLD_JELLYFISH, T_WORLD_CYBER};
_Static_assert(sizeof WORLD_NAMES / sizeof *WORLD_NAMES == WORLD_N, "every look needs a name");
// By the identifier of the set. An extra set brings its own name.
static const str_id_t SET_NAMES[] = {[1] = T_SET_MONSTERS, T_SET_SEA, T_SET_SPACE, T_SET_GHOSTS, T_SET_TREATS, T_SET_CLASSIC};
#define SET_EXTRA 100   // identifier of the first extra set
#define RADIUS (CORNERS[s_look.corner].radius)

// What is set on the display. Lives in NVS, so it survives a power cut.
// Add new fields only at the end, then old settings stay valid.
// set is the identifier from looks.py. In version 0, which had no field for it, it was a place in a list: 0 was a set that is an extra one now, 1 to 6 are the same.
#define LOOK_VERSION 1
static struct { uint8_t sleep, world, set, typo, corner, tone, layout, version; } s_look = {.sleep = 3, .set = 1, .corner = 1, .version = LOOK_VERSION};

static int find_set(int id)   // -1: this firmware does not have it
{
    for (int i = 0; i < SET_N; i++)
        if (SETS[i].id == id) return i;
    return -1;
}
// An unknown set shows the first one, but stays stored until another one is chosen.
static int shown_set(void) { int i = find_set(s_look.set); return i < 0 ? 0 : i; }
static const figure_t *figure_of(agent_kind_t kind) { return &SETS[shown_set()].fig[kind]; }
static const char *set_name(void)
{
    const figure_set_t *set = &SETS[shown_set()];
    return set->name ? set->name : tr(SET_NAMES[set->id]);
}

typedef struct {
    lv_obj_t *box, *stage, *canvas, *edge, *cell, *device, *project, *status, *title, *subs;
    uint16_t *px;
    mascot_pose_t pose;   // the pose drawn last
} tile_t;

static board_state_t *s_state;
static tile_t s_tiles[MAX_TILES], s_face;
static lv_obj_t *s_summary, *s_arrow[2], *s_menu_btn, *s_empty;
static uint16_t *s_row_px[PAGE_ROWS];
static lv_image_dsc_t s_row_img[PAGE_ROWS];
static lv_font_t *f_text, *f_text_l, *f_tile, *f_head, *f_big;
static lv_obj_t *s_tab[3], *s_tab_label[3], *s_tab_line[3];
static int s_page;
static uint32_t s_tick;   // beat of the figures, 400 ms
static lv_obj_t *s_list, *s_list_end;   // Technical: the list to swipe and the mark that sets its height
static int s_slot[MAX_TILES];           // which place of the list is in which tile
typedef enum { F_WAIT, F_RUN, F_RECENT } filter_t;
static filter_t s_filter = F_RECENT;
static lv_obj_t *s_find, *s_find_btn, *s_find_text, *s_find_hits, *s_find_device[FILTER_DEVICES + 1], *s_find_name[FILTER_NAMES];   // Technical only
static lv_obj_t *s_timer_label, *s_menu, *s_choice[6], *s_looks, *s_sample, *s_sleep, *s_sleep_label;
static uint16_t *s_timer_px, *s_gear_px;
static lv_obj_t *s_timer_icon, *s_gear_icon;
static tile_t s_models[3];
static const agent_status_t MODEL_POSE[3] = {ST_RUN, ST_DONE, ST_IDLE};   // preview in the Look menu
static lv_font_t *f_huge, *f_yes;   // yes: the button that confirms a question
static lv_obj_t *s_ask_label, *s_snooze;
static bool s_snoozed;   // no more blinking for those who wait right now
static int64_t s_blink_us;   // next change of the light, 0 = no blinking
static int s_blink_step;   // 0 = dark until the next flashes, odd = light on
static int64_t s_ask_until;   // until then the display waits for the finger on the Mac
static bool s_unconfirmed;   // asleep, but the Mac has not confirmed the lock yet
static bool s_asleep;
static const int SLEEP_MIN[6] = {0, 1, 5, 10, 30, 60};   // 0 = always on
static page_t *s_sheet;                      // the page from the Mac that is open right now
static lv_obj_t *s_sheet_box, *s_scroll, *s_updown[2], *s_note, *s_result, *s_rec, *s_rec_text, *s_rec_bar;
static bool s_sheet_open, s_listening;
static int64_t s_asked_us, s_hold_us, s_note_us, s_result_us, s_glow_us;   // 0 = not active
static int s_view[MAX_AGENTS], s_view_n;   // indexes into s_state->agents that fit the filter
static int64_t s_last_us;
static bool s_connected;
static bool s_outdated;   // the Mac speaks another version of the protocol

static int page_count(void) { return TECH ? 1 : s_view_n ? (s_view_n + PER_PAGE - 1) / PER_PAGE : 1; }

// If a sub waits, the whole agent counts as waiting.
static bool needs_you(const agent_t *a) { return a->status == ST_WAIT || a->subs_waiting; }

// The Mac sends the latest activity first. In the tab for waiting agents the longest wait comes first.
static void build_view(void)
{
    s_view_n = 0;
    for (int i = 0; i < s_state->count; i++) {
        agent_status_t st = s_state->agents[i].status;
        if (s_filter == F_RECENT && s_view_n == RECENT_MAX) break;
        if ((s_filter == F_WAIT && !needs_you(&s_state->agents[i])) || (s_filter == F_RUN && st != ST_RUN)) continue;
        int k = s_view_n++;
        if (s_filter == F_WAIT)
            for (; k > 0 && s_state->agents[s_view[k - 1]].minutes < s_state->agents[i].minutes; k--) s_view[k] = s_view[k - 1];
        s_view[k] = i;
    }
}

static void set_text(lv_obj_t *label, const char *text)
{
    if (strcmp(lv_label_get_text(label), text)) lv_label_set_text(label, text);
}

static void format_status(char *out, size_t size, const char *label, uint32_t minutes)
{
    if (minutes < 1) snprintf(out, size, tr(T_SINCE_NOW), label);
    else if (minutes < 60) snprintf(out, size, tr(T_SINCE_MINUTES), label, (int)minutes);
    else if (minutes < 1440) snprintf(out, size, tr(T_SINCE_HOURS), label, (int)(minutes / 60));
    else snprintf(out, size, tr(T_SINCE_DAYS), label, (int)(minutes / 1440));
}

static lv_color_t tile_color(agent_status_t st) { return lv_color_hex(L->status[st]); }
// lv_color_brightness in LVGL 9.2 gives blue the most weight instead of green.
static lv_color_t ink_on(lv_color_t c) { return (3 * c.red + 6 * c.green + c.blue) / 10 > 105 ? C_DARK : lv_color_white(); }
static lv_color_t stage_color(lv_color_t c) { return lv_color_mix(lv_color_white(), c, s_look.tone ? 14 : 90); }
// Edge and status word. In the bold tone the area itself carries the color.
static lv_color_t mark_color(agent_status_t st) { return s_look.tone ? lv_color_hex(L->mark[st]) : ink_on(tile_color(st)); }

// Outline inside the area. It does not change the layout and also fits between hairlines.
static void frame_it(lv_obj_t *o, int width, lv_color_t color)
{
    lv_obj_set_style_outline_width(o, width, 0);
    lv_obj_set_style_outline_pad(o, TECH ? -width : 0, 0);
    lv_obj_set_style_outline_color(o, color, 0);
}

// The figure keeps its colors in every tone: in the calm tone it is the spot of color.
static void paint_figure(tile_t *t, agent_kind_t kind, agent_status_t status, int seed)
{
    t->pose = mascot_pose(status, s_tick, seed);
    mascot_draw(t->px, figure_of(kind), status, t->pose, stage_color(tile_color(status)), G->scale);
    lv_obj_invalidate(t->canvas);
}

// Next beat: it is drawn only if the pose changes.
static void move_figure(tile_t *t, agent_kind_t kind, agent_status_t status, int seed)
{
    mascot_pose_t pose = mascot_pose(status, s_tick, seed);
    if (memcmp(&pose, &t->pose, sizeof pose)) paint_figure(t, kind, status, seed);
}

static void fill(tile_t *t, const agent_t *a)
{
    char text[48];
    lv_color_t color = tile_color(a->status), ink = ink_on(color);
    lv_obj_set_style_bg_color(t->box, color, 0);
    lv_obj_set_style_bg_color(t->stage, stage_color(color), 0);
    lv_obj_set_style_text_color(t->box, s_look.tone ? C_INK : ink, 0);   // the texts of the tile inherit it
    if (s_look.tone) {
        lv_obj_set_style_text_color(t->status, mark_color(a->status), 0);
        lv_obj_set_style_text_color(t->device, C_INK2, 0);
        lv_obj_set_style_text_color(t->title, C_INK2, 0);
    }
    lv_obj_set_style_bg_color(t->edge, mark_color(a->status), 0);
    set_text(t->device, a->device);
    if (TECH) {   // the status gets what the device leaves over
        lv_point_t used;
        lv_text_get_size(&used, a->device, f_text, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
        int w = used.x + 2 < 110 ? used.x + 2 : 110;
        lv_obj_set_size(t->device, w, 22);
        lv_obj_set_x(t->device, TILE_W - 10 - w);
        lv_obj_set_width(t->status, TILE_W - 18 - w - G->text_x);
    }
    set_text(t->project, a->project);
    // The status moves up below the name, whether that needs one line or two.
    lv_point_t size;
    int line = lv_font_get_line_height(f_tile);
    lv_text_get_size(&size, a->project, f_tile, 0, 0, G->project_w, LV_TEXT_FLAG_NONE);
    int h = size.y > line ? 2 * line : line;
    lv_obj_set_height(t->project, h);
    if (a->subs_waiting) snprintf(text, sizeof text, trn(T_SUBS_WAITING, a->subs_waiting), a->subs, a->subs_waiting);
    else if (a->subs) snprintf(text, sizeof text, tr(T_SUBS), a->subs);
    else text[0] = 0;
    set_text(t->subs, text);
    lv_obj_set_style_text_color(t->subs, mark_color(!s_look.tone ? a->status : a->subs_waiting ? ST_WAIT : ST_RUN), 0);
    int foot = a->subs ? 24 : 0;   // the line of the subs always stands at the bottom
    if (!TECH) lv_obj_set_y(t->status, G->project_y + h);
    else {   // the text uses all the room below name and figure, in whole lines
        int y = G->project_y + h + 3, text_h = lv_font_get_line_height(f_text);
        if (y < G->fig_y + FIG + 8) y = G->fig_y + FIG + 8;
        lv_obj_set_y(t->title, y);
        lv_obj_set_height(t->title, (TILE_H - 4 - foot - y) / text_h * text_h);
    }
    if (!TECH) lv_obj_set_height(t->title, foot ? 23 : 46);
    set_text(t->title, a->title);
    format_status(text, sizeof text, TECH ? a->sober : a->label, a->minutes);
    set_text(t->status, text);
    paint_figure(t, a->kind, a->status, a->key);
}

// Button in the base color or highlighted. The text in it inherits the color.
static void paint_button(lv_obj_t *o, bool on)
{
    lv_obj_set_style_bg_color(o, on ? C_ON : C_TAB, 0);
    if (TECH) frame_it(o, 1, on ? C_ON : C_LINE);
    lv_obj_set_style_text_color(o, on ? ink_on(C_ON) : C_INK, 0);
}

// Icons made of lines instead of coarse pixels, with soft edges. The math uses a field of 24 x 24.
static float to_line(float x, float y, float x1, float y1, float x2, float y2)   // distance to the line
{
    float dx = x2 - x1, dy = y2 - y1, t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return hypotf(x - x1 - t * dx, y - y1 - t * dy);
}
static bool clock_at(float x, float y)   // clock: after how long the display goes dark
{
    return fabsf(hypotf(x - 12, y - 12) - 9) < 1 || to_line(x, y, 12, 12, 12, 6.5f) < 1 || to_line(x, y, 12, 12, 16, 14) < 1;
}
static bool sliders_at(float x, float y)   // sliders: set the look
{
    static const float knob[3] = {15.5f, 8, 14};
    for (int i = 0; i < 3; i++) {
        float line = 5 + 7 * i, d = hypotf(x - knob[i], y - line);
        if (fabsf(d - 2.2f) < 0.9f || (d > 3 && to_line(x, y, 3, line, 21, line) < 0.9f)) return true;
    }
    return false;
}
static void draw_icon(uint16_t *px, lv_obj_t *canvas, bool (*at)(float, float))
{
    int size = TECH ? 24 : 36;
    for (int y = 0; y < size; y++)
        for (int x = 0; x < size; x++) {
            int hits = 0;   // 16 samples for each pixel
            for (int k = 0; k < 16; k++) hits += at((x + (k % 4 + 0.5f) / 4) * 24 / size, (y + (k / 4 + 0.5f) / 4) * 24 / size);
            px[y * size + x] = lv_color_to_u16(lv_color_mix(C_INK, C_GROUND, hits * 255 / 16));
        }
    lv_obj_invalidate(canvas);
}

static void sleep_name(char *out, size_t size, int i)
{
    int min = SLEEP_MIN[i];
    if (!min) snprintf(out, size, "%s", tr(T_SLEEP_NEVER));
    else snprintf(out, size, tr(min < 60 ? T_MINUTES : T_HOURS), min < 60 ? min : min / 60);
}

static void show_timer(void)
{
    char text[32];
    sleep_name(text, sizeof text, s_look.sleep);
    set_text(s_timer_label, SLEEP_MIN[s_look.sleep] ? text : tr(T_ALWAYS));
    for (int i = 0; i < 6; i++) {
        paint_button(s_choice[i], i == s_look.sleep);
    }
}

static void refresh(void);
static void close_sheet(void);
static void close_find(void);
static void place_tiles(bool all);

// Forget at once, do not wait for the answer of the Mac.
static void forget(void)
{
    s_state->lock = 1;
    s_state->count = 0;
    memset(&s_state->filter, 0, sizeof s_state->filter);
    close_find();
    close_sheet();
    s_unconfirmed = true;
    link_say("sleep");
}

static void close_result(void)
{
    s_result_us = 0;
    lv_obj_add_flag(s_result, LV_OBJ_FLAG_HIDDEN);
}

static void set_asleep(bool asleep)
{
    s_asleep = asleep;
    s_ask_until = s_glow_us = s_blink_us = 0;
    if (!asleep) s_snoozed = false;
    close_result();
    lv_obj_add_flag(s_ask_label, LV_OBJ_FLAG_HIDDEN);
    if (asleep && s_state->lock == 2) {
        forget();
        refresh();
    }
    if (asleep) lv_obj_remove_flag(s_sleep, LV_OBJ_FLAG_HIDDEN);
    else lv_obj_add_flag(s_sleep, LV_OBJ_FLAG_HIDDEN);
    IO_EXTENSION_Pwm_Output(asleep ? LIGHT_SLEEP : LIGHT_ON);
}

static void show(lv_obj_t *o, bool on)
{
    if (on) lv_obj_remove_flag(o, LV_OBJ_FLAG_HIDDEN);
    else lv_obj_add_flag(o, LV_OBJ_FLAG_HIDDEN);
}

static void fill_slot(int i)
{
    int n = s_slot[i];
    tile_t *t = &s_tiles[i];
    if (!s_connected || n >= s_view_n) {
        lv_obj_add_flag(t->box, LV_OBJ_FLAG_HIDDEN);
        set_text(t->project, "");   // while locked no text stays behind
        set_text(t->title, "");
        set_text(t->device, "");
        set_text(t->subs, "");
        return;
    }
    const agent_t *a = &s_state->agents[s_view[n]];
    lv_obj_remove_flag(t->box, LV_OBJ_FLAG_HIDDEN);
    // Outline instead of border: that way its width does not change the layout.
    frame_it(t->box, !needs_you(a) ? 0 : TECH ? 2 : 3, TECH ? mark_color(ST_WAIT) : C_INK);
    fill(t, a);
}

// Large turns pages. Technical swipes: twelve tiles are enough for any length, the row that left at the top comes back in at the bottom.
static int s_first;   // topmost visible row
static void place_tiles(bool all)   // all: also refill tiles that keep their place
{
    if (!TECH) {
        for (int i = 0; i < PER_PAGE; i++) {
            s_slot[i] = s_page * PER_PAGE + i;
            fill_slot(i);
        }
        return;
    }
    int rows = s_connected ? (s_view_n + 2) / 3 : 0;
    if (rows < 3) rows = 3;
    lv_obj_set_y(s_list_end, rows * ROW_H - 2);
    lv_obj_update_layout(s_list);
    int over = -lv_obj_get_scroll_bottom(s_list);   // the list has become shorter
    if (over > 0) lv_obj_scroll_by_bounded(s_list, 0, over, LV_ANIM_OFF);
    int first = s_first = lv_obj_get_scroll_y(s_list) / ROW_H;
    for (int i = 0; i < PER_PAGE; i++) {
        int row = first + (i / 3 - first % 4 + 4) % 4;
        if (!all && s_slot[i] == row * 3 + i % 3) continue;
        s_slot[i] = row * 3 + i % 3;
        lv_obj_set_y(s_tiles[i].cell, row < rows ? row * ROW_H : 0);
        lv_obj_set_y(s_tiles[i].box, row < rows ? row * ROW_H : 0);
        fill_slot(i);
        show(s_tiles[i].cell, row < rows && lv_obj_has_flag(s_tiles[i].box, LV_OBJ_FLAG_HIDDEN));   // covered it only costs time while swiping
    }
}

static void on_list(lv_event_t *e)
{
    if (lv_obj_get_scroll_y(s_list) / ROW_H != s_first) place_tiles(false);
}

static bool filtered(void)
{
    const filter_view_t *f = &s_state->filter;
    return f->device || f->text[0] || f->project[0];
}

static void name_button(lv_obj_t *o, const char *text, bool on)
{
    paint_button(o, on);
    set_text(lv_obj_get_child(o, 0), text);
}

static void show_filter(void)
{
    if (!TECH) return;
    const filter_view_t *f = &s_state->filter;
    char text[112];
    bool device = f->device > 0 && f->device <= f->device_n;
    name_button(s_find_btn, f->project[0] ? f->project : f->text[0] ? f->text : device ? f->devices[f->device - 1] : tr(T_FILTER), filtered());
    if (!filtered()) lv_obj_set_style_bg_color(s_find_btn, C_GROUND, 0);
    frame_it(s_find_btn, 0, C_LINE);
    show(s_find_btn, s_connected);
    for (int i = 0; i <= FILTER_DEVICES; i++) {
        show(s_find_device[i], i <= f->device_n);
        if (i <= f->device_n) name_button(s_find_device[i], i ? f->devices[i - 1] : tr(T_FILTER_ALL_DEVICES), i == f->device);
    }
    if (f->project[0]) snprintf(text, sizeof text, tr(T_FILTER_PROJECT), f->project);
    else if (f->text[0]) snprintf(text, sizeof text, tr(T_FILTER_TYPING), f->text);
    else snprintf(text, sizeof text, "%s", tr(T_FILTER_HINT));
    set_text(s_find_text, text);
    lv_obj_set_style_text_color(s_find_text, f->project[0] || f->text[0] ? C_INK : C_INK2, 0);
    snprintf(text, sizeof text, trn(T_FILTER_HITS, f->hits), f->hits);
    set_text(s_find_hits, text);
    for (int i = 0; i < FILTER_NAMES; i++) {
        show(s_find_name[i], i < f->name_n);
        name_button(s_find_name[i], i < f->name_n ? f->names[i] : "", i < f->name_n && !strcmp(f->names[i], f->project));
    }
}

static void refresh(void)
{
    char text[96];
    build_view();
    int pages = page_count();
    if (s_page >= pages) s_page = 0;
    place_tiles(true);
    const char *const names[3] = {WORDS(T_TAB_WAIT), WORDS(T_TAB_RUN), WORDS(T_TAB_RECENT)};
    const char *const empty[3] = {WORDS(T_EMPTY_WAIT), WORDS(T_EMPTY_RUN), WORDS(T_EMPTY_RECENT)};
    const int counts[] = {s_state->waiting, s_state->running, 0};
    for (int i = 0; i < 3; i++) {
        bool on = (int)s_filter == i;
        static const char *const forms[] = {"%s  [%d]", "%s [%d]", "%s %d"};   // in a wide font the brackets do not always fit
        snprintf(text, sizeof text, "%s", names[i]);
        for (int k = TECH ? 0 : 2; counts[i] && k < 3; k++) {
            lv_point_t size;
            snprintf(text, sizeof text, forms[k], names[i], counts[i]);
            lv_text_get_size(&size, text, f_head, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
            if (size.x <= 125) break;
        }
        set_text(s_tab_label[i], text);
        if (TECH) {   // tabs with an underline instead of a filled area
            lv_color_t c = i == F_WAIT && counts[i] ? tile_color(ST_WAIT) : C_ON;
            if (s_look.tone && i == F_WAIT && counts[i]) c = mark_color(ST_WAIT);
            lv_obj_set_style_bg_color(s_tab[i], on ? C_TAB : C_GROUND, 0);
            lv_obj_set_style_text_color(s_tab[i], i == F_WAIT && counts[i] ? c : on ? C_INK : C_INK2, 0);
            lv_obj_set_style_bg_color(s_tab_line[i], c, 0);
            show(s_tab_line[i], on);
        } else {
            paint_button(s_tab[i], on);
            frame_it(s_tab[i], i == F_WAIT && counts[i] ? 3 : 0, C_INK);
        }
        if (s_connected) lv_obj_remove_flag(s_tab[i], LV_OBJ_FLAG_HIDDEN);
        else lv_obj_add_flag(s_tab[i], LV_OBJ_FLAG_HIDDEN);
    }
    set_text(s_summary, s_connected || s_outdated ? "" : tr(T_DISCONNECTED));
    show_filter();
    set_text(s_empty, s_connected ? (filtered() ? tr(T_EMPTY_FILTER) : empty[s_filter]) : s_outdated ? tr(T_UPDATE_FIRMWARE) : WORDS(T_NO_MAC));
    lv_obj_set_style_text_color(s_empty, s_outdated ? C_INK : C_INK2, 0);
    if (s_connected && s_view_n) lv_obj_add_flag(s_empty, LV_OBJ_FLAG_HIDDEN);
    else lv_obj_remove_flag(s_empty, LV_OBJ_FLAG_HIDDEN);
    snprintf(text, sizeof text, "%d", s_state->waiting);
    lv_obj_set_style_text_font(s_sleep_label, s_connected ? f_huge : f_big, 0);
    lv_obj_set_style_text_color(s_sleep_label, s_outdated ? C_INK : !s_connected ? tile_color(ST_ERR) : s_state->waiting ? lv_color_hex(L->num) : C_LINE, 0);
    set_text(s_sleep_label, s_connected ? text : tr(s_outdated ? T_UPDATE_FIRMWARE : T_DISCONNECTED));
    show(s_snooze, s_connected && s_state->waiting && !s_snoozed && !s_ask_until);
    bool paging = s_connected && pages > 1;
    if (paging) snprintf(text, sizeof text, tr(T_MENU_PAGE), s_page + 1, pages);
    set_text(lv_obj_get_child(s_menu_btn, 0), paging ? text : tr(T_MENU));
    if (s_connected) lv_obj_remove_flag(s_menu_btn, LV_OBJ_FLAG_HIDDEN);
    else {
        lv_obj_add_flag(s_menu_btn, LV_OBJ_FLAG_HIDDEN);
        close_sheet();
    }
    for (int i = 0; i < 2 && !TECH; i++) {
        if (paging) lv_obj_remove_flag(s_arrow[i], LV_OBJ_FLAG_HIDDEN);
        else lv_obj_add_flag(s_arrow[i], LV_OBJ_FLAG_HIDDEN);
    }
}

static lv_obj_t *box(lv_obj_t *parent, int x, int y, int w, int h, lv_color_t color);
static lv_obj_t *label(lv_obj_t *parent, int x, int y, int w, int h, const lv_font_t *font, lv_color_t color);
static lv_obj_t *button(lv_obj_t *parent, int x, int y, int w, int h, const lv_font_t *font, const char *text, lv_event_cb_t cb, int code);
static void make_canvas(tile_t *t, int x, int y);
static uint16_t *pixels(uint16_t *px, int size);
static lv_obj_t *cell(lv_obj_t *parent, int x, int y, int w, int h, lv_color_t color);

static void stop_listening(bool keep)
{
    if (!s_listening) return;
    s_listening = false;
    mic_stop(keep);
    show(s_rec, false);
    if (keep) s_asked_us = esp_timer_get_time();
}

// Clears the page in memory too, so nothing stays behind while locked.
static void close_sheet(void)
{
    stop_listening(false);
    s_sheet_open = false;
    s_asked_us = s_hold_us = 0;
    memset(s_sheet, 0, sizeof *s_sheet);
    lv_obj_clean(s_sheet_box);
    s_scroll = NULL;
    show(s_sheet_box, false);
}

static void on_sheet_close(lv_event_t *e)
{
    close_sheet();
    link_say("close");
}

static void show_updown(void)
{
    show(s_updown[0], lv_obj_get_scroll_top(s_scroll) > 4);
    show(s_updown[1], lv_obj_get_scroll_bottom(s_scroll) > 4);
}
static void on_updown(lv_event_t *e)
{
    int step = (lv_obj_get_height(s_scroll) - 32) * (int)(intptr_t)lv_event_get_user_data(e);
    lv_obj_scroll_by_bounded(s_scroll, 0, step, LV_ANIM_OFF);
    show_updown();
}
static void on_scrolled(lv_event_t *e) { show_updown(); }

// Each page takes only one press of a button, then it is the turn of the Mac.
static void press(int n)
{
    char word[24];
    if (s_asked_us || s_listening || n >= s_sheet->count) return;
    bool mic = s_sheet->button[n].flags & BUTTON_MIC;
    if (mic && mic_state() == MIC_ON) return;   // the last recording is still ending
    snprintf(word, sizeof word, "%s %d %d", mic ? "rec" : "act", s_sheet->nonce, n);
    link_say(word);
    if (!mic) {
        s_asked_us = esp_timer_get_time();
        return;
    }
    if (!mic_start()) return ui_note(NOTE_FAILED, tr(T_MIC_NOT_STARTING), tr(T_TAP_TO_GO_ON));
    s_listening = true;
    set_text(s_rec_text, tr(T_LISTENING));
    show(s_rec, true);
}
static void on_press(lv_event_t *e) { press((int)(intptr_t)lv_event_get_user_data(e)); }

static void on_hold(lv_event_t *e)
{
    lv_obj_t *o = lv_event_get_current_target(e), *bar = lv_obj_get_child(o, 0);
    lv_event_code_t code = lv_event_get_code(e);
    int64_t held = esp_timer_get_time() - s_hold_us;
    if (code == LV_EVENT_PRESSED) s_hold_us = s_asked_us ? 0 : esp_timer_get_time();
    else if (code == LV_EVENT_PRESSING && s_hold_us) {
        lv_obj_set_width(bar, (int)(lv_obj_get_width(o) * (held < HOLD_US ? held : HOLD_US) / HOLD_US));
        if (held < HOLD_US) return;
        s_hold_us = 0;
        press((int)(intptr_t)lv_event_get_user_data(e));
    } else if (code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST) {
        s_hold_us = 0;
        if (!s_asked_us) lv_obj_set_width(bar, 0);
    }
}

static void sheet_button(int x, int y, int w, int h, int n)
{
    char text[96];
    const char *name = s_sheet->button[n].name;
    const lv_font_t *font = f_text_l;
    int flags = s_sheet->button[n].flags;
    bool hold = flags & BUTTON_HOLD;
    snprintf(text, sizeof text, hold ? (TECH ? "%s %s" : "%s\n%s") : "%s", name, tr(T_HOLD));
    lv_point_t size;   // a long name gets the small font before anything is cut, above all the hint to hold
    lv_text_get_size(&size, text, font, 0, -4, w - 12, LV_TEXT_FLAG_NONE);
    if (size.y > h - 4) {
        font = f_text;
        if (hold) snprintf(text, sizeof text, "%s\n%s", name, tr(T_HOLD));
    }
    lv_obj_t *o = button(s_sheet_box, x, y, w, h, font, text, on_press, n), *l = lv_obj_get_child(o, 0);
    paint_button(o, flags & BUTTON_MAIN);
    lv_label_set_long_mode(l, LV_LABEL_LONG_DOT);
    lv_obj_set_size(l, w - 12, LV_SIZE_CONTENT);
    lv_obj_set_style_max_height(l, h - 4, 0);
    lv_obj_set_style_text_line_space(l, -4, 0);
    lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_center(l);
    if (!hold) return;
    lv_obj_remove_event_cb(o, on_press);
    lv_obj_add_event_cb(o, on_hold, LV_EVENT_ALL, (void *)(intptr_t)n);
    lv_obj_t *bar = box(o, 0, 0, 0, h, tile_color(ST_DONE));
    lv_obj_remove_flag(bar, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_move_to_index(bar, 0);
}

static void on_row(lv_event_t *e)
{
    char word[24];
    if (s_asked_us) return;
    snprintf(word, sizeof word, "row %d %d", s_sheet->nonce, (int)(intptr_t)lv_event_get_user_data(e));
    link_say(word);
    s_asked_us = esp_timer_get_time();
}

// One row for each sub: edge and status in its color, small figure, title. Below on the right stands what kind it is.
// The row draws itself: as six separate objects, 24 rows took nearly all of the internal memory.
#define SUB_H 48
#define SUB_TITLE 462
static void row_text(lv_layer_t *layer, const lv_area_t *row, int x, int y, int w, int h, const lv_font_t *font, lv_color_t color, const char *text)
{
    lv_draw_label_dsc_t d;
    lv_draw_label_dsc_init(&d);
    d.font = font;
    d.color = color;
    d.text = text;
    d.text_local = 1;
    if (font == f_text) d.align = LV_TEXT_ALIGN_RIGHT;
    lv_area_t area = {row->x1 + x, row->y1 + y, row->x1 + x + w - 1, row->y1 + y + h - 1};
    lv_draw_label(layer, &d, &area);
}

static void on_row_draw(lv_event_t *e)
{
    int i = (int)(intptr_t)lv_event_get_user_data(e);
    if (i >= s_sheet->row_n) return;
    lv_layer_t *layer = lv_event_get_layer(e);
    agent_status_t st = s_sheet->row[i].status;
    lv_color_t color = s_look.tone ? mark_color(st) : tile_color(st);
    lv_area_t row, area;
    lv_obj_get_coords(lv_event_get_current_target(e), &row);

    lv_draw_rect_dsc_t rect;
    lv_draw_rect_dsc_init(&rect);
    rect.bg_color = color;
    area = (lv_area_t){row.x1, row.y1, row.x1 + 2, row.y2 - 1};
    lv_draw_rect(layer, &rect, &area);
    rect.bg_color = C_LINE;
    area = (lv_area_t){row.x1, row.y2, row.x2, row.y2};
    lv_draw_rect(layer, &rect, &area);

    lv_draw_image_dsc_t image;
    lv_draw_image_dsc_init(&image);
    image.src = &s_row_img[i];
    area = (lv_area_t){row.x1 + 14, row.y1 + 11, row.x1 + 37, row.y1 + 34};
    lv_draw_image(layer, &image, &area);

    char text[48];
    lv_point_t size;
    lv_text_get_size(&size, s_sheet->row[i].title, f_text_l, 0, 0, SUB_TITLE, LV_TEXT_FLAG_NONE);
    row_text(layer, &row, 50, (SUB_H - 1 - size.y) / 2, SUB_TITLE, size.y, f_text_l, C_INK, s_sheet->row[i].title);
    int type = s_sheet->row[i].type;
    format_status(text, sizeof text, TECH ? s_sheet->row[i].sober : s_sheet->row[i].label, s_sheet->row[i].minutes);
    row_text(layer, &row, 519, type ? 3 : 13, 166, 21, f_text, color, text);
    if (type) row_text(layer, &row, 519, 24, 166, 21, f_text, C_INK2, tr(type == 1 ? T_TYPE_TASK : T_TYPE_THREAD));
}

static void sub_row(int i)
{
    // At most two lines of title, what does not fit ends in three dots.
    char *title = s_sheet->row[i].title;
    size_t n = strlen(title);
    lv_point_t size;
    for (;;) {
        lv_text_get_size(&size, title, f_text_l, 0, 0, SUB_TITLE, LV_TEXT_FLAG_NONE);
        if (size.y <= 2 * lv_font_get_line_height(f_text_l) || n < 4) break;
        do n--; while (n > 0 && ((unsigned char)title[n] & 0xC0) == 0x80);
        if (n + 4 > sizeof s_sheet->row[0].title) continue;
        strcpy(title + n, "...");
    }
    s_row_px[i] = pixels(s_row_px[i], 24);
    mascot_draw(s_row_px[i], figure_of(s_sheet->row[i].kind), s_sheet->row[i].status, (mascot_pose_t){0}, C_GROUND, 1);
    s_row_img[i] = (lv_image_dsc_t){
        .header = {.magic = LV_IMAGE_HEADER_MAGIC, .cf = LV_COLOR_FORMAT_RGB565, .w = 24, .h = 24, .stride = 48},
        .data_size = 24 * 24 * 2, .data = (const uint8_t *)s_row_px[i]};
    lv_image_cache_drop(&s_row_img[i]);
    lv_obj_t *o = lv_obj_create(s_scroll);
    lv_obj_remove_style_all(o);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_pos(o, 0, i * SUB_H);
    lv_obj_set_size(o, 690, SUB_H);
    lv_obj_set_style_bg_color(o, C_TAB, LV_STATE_PRESSED);
    lv_obj_set_style_bg_opa(o, LV_OPA_COVER, LV_STATE_PRESSED);
    lv_obj_add_event_cb(o, on_row, LV_EVENT_CLICKED, (void *)(intptr_t)i);
    lv_obj_add_event_cb(o, on_row_draw, LV_EVENT_DRAW_MAIN, (void *)(intptr_t)i);
}

// Colors of the layers, readable on the ground in both tones
static lv_color_t warn_color(void) { return s_look.tone ? mark_color(ST_ERR) : tile_color(ST_ERR); }
static lv_color_t good_color(void) { return s_look.tone ? mark_color(ST_DONE) : tile_color(ST_DONE); }

// A layer: everything behind it goes dark and cannot be pressed.
static void darken(lv_obj_t *o)
{
    lv_obj_set_style_bg_color(o, lv_color_hex(L->night), 0);
    lv_obj_set_style_bg_opa(o, 215, 0);
}
static lv_obj_t *frame(lv_obj_t *parent, int x, int y, int w, int h, lv_color_t color)
{
    lv_obj_t *o = box(parent, x, y, w, h, C_GROUND);
    lv_obj_set_style_border_width(o, 3, 0);
    lv_obj_set_style_border_color(o, color, 0);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_CLICKABLE);
    return o;
}
// Exclamation mark or check mark out of squares, like the figures. 64 x 64
static void sign(lv_obj_t *parent, int x, int y, bool warn)
{
    static const char *const rows[2][7] = {{"       ", "      #", "     ##", "#   ## ", "## ##  ", " ###   ", "  #    "}, {"  ###  ", "  ###  ", "  ###  ", "  ###  ", "       ", "  ###  ", "  ###  "}};
    lv_obj_t *o = box(parent, x, y, 64, 64, warn ? warn_color() : good_color());
    lv_obj_set_style_radius(o, warn ? 32 : RADIUS, 0);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_CLICKABLE);
    int size = warn ? 5 : 7, at = (64 - 7 * size) / 2;
    for (int j = 0; j < 7; j++)
        for (int i = 0; i < 7; i++) {
            if (rows[warn][j][i] != '#') continue;
            lv_obj_t *dot = box(o, at + i * size, at + j * size, size, size, C_GROUND);
            lv_obj_set_style_radius(dot, 0, 0);
            lv_obj_remove_flag(dot, LV_OBJ_FLAG_CLICKABLE);
        }
}

// The yes is larger than the rest and white on a deeper red, in the calm tone too, so it stands out on the dark layer.
static void ask_button(int x, int y, int w, int h, int n)
{
    char text[96];
    int flags = s_sheet->button[n].flags;
    bool main = flags & BUTTON_MAIN;
    const lv_font_t *f = main ? f_yes : TECH ? f_big : f_head;   // 28 in both layouts
    snprintf(text, sizeof text, flags & BUTTON_HOLD ? "%s %s" : "%s", s_sheet->button[n].name, tr(T_HOLD));
    lv_obj_t *o = button(s_sheet_box, x, y, w, h, f, text, on_press, n), *l = lv_obj_get_child(o, 0);
    paint_button(o, main);
    if (main) lv_obj_set_style_bg_color(o, lv_color_mix(lv_color_hex(WORLDS[0][s_look.world].status[ST_ERR]), lv_color_black(), 205), 0);
    lv_obj_set_style_text_color(l, main ? lv_color_white() : C_INK, 0);
    lv_label_set_long_mode(l, LV_LABEL_LONG_DOT);
    lv_obj_set_size(l, w - 8, lv_font_get_line_height(f));
    lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_center(l);
    if (!(flags & BUTTON_HOLD)) return;
    lv_obj_remove_event_cb(o, on_press);
    lv_obj_add_event_cb(o, on_hold, LV_EVENT_ALL, (void *)(intptr_t)n);
    lv_obj_t *bar = box(o, 0, 0, 0, h, tile_color(ST_DONE));
    lv_obj_remove_flag(bar, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_move_to_index(bar, 0);
}

// The first button is the yes, the last one leads back, all others stand between them in two columns.
#define ASK_YES 96
#define ASK_H 64
#define ASK_GAP 10
static void draw_ask(void)
{
    s_scroll = NULL;
    darken(s_sheet_box);
    frame(s_sheet_box, 20, 12, 760, 456, warn_color());
    sign(s_sheet_box, 44, 30, true);
    lv_label_set_text(label(s_sheet_box, 128, TECH ? 32 : 26, 628, lv_font_get_line_height(f_big), f_big, C_INK), s_sheet->head);
    lv_label_set_text(label(s_sheet_box, 128, 72, 628, lv_font_get_line_height(f_text_l), f_text_l, C_INK2), s_sheet->sub);
    int n = s_sheet->count, between = n > 2 ? n - 2 : 0, rows = (between + 1) / 2 + (n > 1);   // rows below the yes
    int top = 450 - ASK_YES - rows * (ASK_H + ASK_GAP);
    if (top > 150) {   // with many buttons there is no room, and they say enough
        lv_obj_t *l = label(s_sheet_box, 44, 108, 712, top - 116, f_text_l, C_INK);
        lv_label_set_text(l, s_sheet->text);
    }
    for (int i = 0; i < n; i++) {
        bool alone = !i || i == n - 1 || (i == between && between % 2);
        int row = i == n - 1 ? rows : (i + 1) / 2;
        int y = i ? top + ASK_YES + ASK_GAP + (row - 1) * (ASK_H + ASK_GAP) : top;
        ask_button(!alone && i % 2 == 0 ? 406 : 44, y, alone ? 712 : 350, i ? ASK_H : ASK_YES, i);
    }
    show(s_sheet_box, true);
}

static void draw_sheet(int scroll)   // scroll: how far the list had been scrolled
{
    s_hold_us = 0;   // the finger held another page. LVGL waits until it is lifted, because its button is gone.
    lv_obj_clean(s_sheet_box);
    if (s_sheet->ask) return draw_ask();
    lv_obj_set_style_bg_color(s_sheet_box, TECH ? C_LINE : C_GROUND, 0);
    lv_obj_set_style_bg_opa(s_sheet_box, LV_OPA_COVER, 0);
    lv_color_t color = tile_color(s_sheet->status);
    int hh = G->sheet_head, step = G->row + G->row_gap;
    lv_color_t ink = s_look.tone ? C_INK : ink_on(color);
    lv_obj_t *head = box(s_sheet_box, 0, 0, 800, hh, color);
    lv_obj_set_style_radius(head, TECH ? CELL_RADIUS : 0, 0);
    lv_obj_set_style_text_color(head, ink, 0);
    s_face.box = head;
    make_canvas(&s_face, TECH ? 14 : 16, TECH ? 10 : 8);
    lv_obj_set_style_bg_color(s_face.stage, stage_color(color), 0);
    paint_figure(&s_face, s_sheet->kind, s_sheet->status, 0);
    lv_obj_t *l = label(head, TECH ? 66 : 108, TECH ? 7 : 12, TECH ? 580 : 500, TECH ? 26 : 38, f_head, ink);
    lv_label_set_text(l, s_sheet->head);
    l = label(head, TECH ? 66 : 108, TECH ? 33 : 54, TECH ? 580 : 500, TECH ? 24 : 28, f_text_l, s_look.tone ? mark_color(s_sheet->status) : ink);
    lv_label_set_text(l, s_sheet->sub);
    if (TECH) {
        button(head, 668, 8, 120, 44, f_text_l, tr(T_OVERVIEW), on_sheet_close, 0);
    } else button(head, 632, 14, 152, 64, f_text_l, tr(T_OVERVIEW), on_sheet_close, 0);

    int rows = (s_sheet->count + 3) / 4, h = 480 - hh - 12 - (rows ? rows * step + 8 : 12);
    if (TECH) {
        int foot = rows ? 480 - rows * step - 8 : 481;
        cell(s_sheet_box, 0, hh + 1, 800, foot - hh - 2, C_GROUND);
        if (rows) cell(s_sheet_box, 0, foot, 800, 480 - foot, C_GROUND);
    }
    s_scroll = box(s_sheet_box, 20, hh + 12, 690, TECH ? h - 8 : h, C_GROUND);
    lv_obj_set_style_radius(s_scroll, 0, 0);
    lv_obj_add_flag(s_scroll, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_scroll_dir(s_scroll, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(s_scroll, LV_SCROLLBAR_MODE_OFF);
    for (int i = 0; i < s_sheet->row_n; i++) sub_row(i);
    if (!s_sheet->row_n) {
        l = label(s_scroll, 0, 0, 690, LV_SIZE_CONTENT, f_text_l, C_INK);
        lv_label_set_long_mode(l, LV_LABEL_LONG_WRAP);
        lv_label_set_text(l, s_sheet->text);
    }
    int uh = TECH ? 44 : 64;
    for (int i = 0; i < 2; i++) s_updown[i] = button(s_sheet_box, 724, hh + 12 + (i ? h - uh - (TECH ? 8 : 0) : 0), TECH ? 64 : 60, uh, f_text_l, tr(i ? T_PAGE_DOWN : T_PAGE_UP), on_updown, i ? -1 : 1);
    lv_obj_add_event_cb(s_scroll, on_scrolled, LV_EVENT_SCROLL_END, NULL);
    for (int i = 0; i < s_sheet->count; i++) {
        int first = rows > 1 ? (s_sheet->count + 1) / 2 : s_sheet->count, row = i >= first;   // 5 buttons: 3 on top, 2 below
        int in_row = row ? s_sheet->count - first : first, w = (768 - (in_row - 1) * 12) / in_row;
        sheet_button(16 + (i - row * first) * (w + 12), 480 - step * (rows - row), w, G->row, i);
    }
    show(s_sheet_box, true);
    lv_obj_update_layout(s_sheet_box);
    if (scroll) lv_obj_scroll_by_bounded(s_scroll, 0, -scroll, LV_ANIM_OFF);
    show_updown();
}

// Shows something at once until the page from the Mac is there.
static void await_sheet(const char *head, agent_kind_t kind, agent_status_t status, const char *word)
{
    memset(s_sheet, 0, sizeof *s_sheet);
    s_sheet->kind = kind;
    s_sheet->status = status;
    snprintf(s_sheet->head, sizeof s_sheet->head, "%s", head);
    snprintf(s_sheet->sub, sizeof s_sheet->sub, "%s", tr(T_LOADING));
    s_sheet_open = true;
    s_asked_us = esp_timer_get_time();
    draw_sheet(0);
    link_say(word);
}

static void on_tile(lv_event_t *e)
{
    char word[24];
    int n = s_slot[(intptr_t)lv_event_get_user_data(e)];
    if (n >= s_view_n) return;
    const agent_t *a = &s_state->agents[s_view[n]];
    snprintf(word, sizeof word, "open %d", a->key);
    await_sheet(a->project, a->kind, a->status, word);
}
static void on_mac_menu(lv_event_t *e) { await_sheet(tr(TECH ? T_MENU : T_MENU_HEAD), KIND_CLAUDE, ST_DONE, "menu"); }
static void on_rec(lv_event_t *e) { stop_listening((intptr_t)lv_event_get_user_data(e)); }

static void save_look(void)
{
    nvs_handle_t h;
    if (nvs_open("table", NVS_READWRITE, &h) != ESP_OK) return;
    if (nvs_set_blob(h, "look", &s_look, sizeof s_look) == ESP_OK) nvs_commit(h);
    nvs_close(h);
}

static void save_language(void)
{
    nvs_handle_t h;
    if (nvs_open("table", NVS_READWRITE, &h) != ESP_OK) return;
    if (nvs_set_blob(h, "lang", LANG_CODES[s_lang], strlen(LANG_CODES[s_lang])) == ESP_OK) nvs_commit(h);
    nvs_close(h);
}

static int language_of(const char *code)   // -1: unknown
{
    for (int i = 0; i < LANG_N; i++)
        if (!strcmp(code, LANG_CODES[i])) return i;
    return -1;
}

static void load_settings(void)
{
    char code[sizeof s_state->language] = "";
    size_t length = sizeof code - 1;
    typeof(s_look) saved = s_look;
    saved.version = 0;   // stays 0 if the stored look is an old, shorter one
    size_t size = sizeof saved;
    nvs_handle_t h;
    if (nvs_flash_init() != ESP_OK || nvs_open("table", NVS_READONLY, &h) != ESP_OK) return;
    if (nvs_get_blob(h, "look", &saved, &size) == ESP_OK && size >= 4 && saved.sleep < 6 &&
        saved.world < WORLD_N && saved.typo < TYPO_N && saved.corner < CORNER_N &&
        saved.tone < TONE_N && saved.layout < LAYOUT_N && saved.version <= LOOK_VERSION) {
        if (!saved.version && !saved.set) saved.set = find_set(SET_EXTRA) < 0 ? 1 : SET_EXTRA;
        saved.version = LOOK_VERSION;
        s_look = saved;   // stored with the next change
    }
    if (nvs_get_blob(h, "lang", code, &length) == ESP_OK && language_of(code) >= 0) s_lang = language_of(code);
    nvs_close(h);
}

#define LOOK_ROWS 6
static void build(void *arg);

static void on_looks(lv_event_t *e)
{
    close_find();
    lv_obj_add_flag(s_menu, LV_OBJ_FLAG_HIDDEN);
    if (lv_obj_has_flag(s_looks, LV_OBJ_FLAG_HIDDEN)) lv_obj_remove_flag(s_looks, LV_OBJ_FLAG_HIDDEN);
    else {
        lv_obj_add_flag(s_looks, LV_OBJ_FLAG_HIDDEN);
        save_look();
    }
}

// Rows in the Look menu, +8 means back
static void on_look(lv_event_t *e)
{
    int code = (int)(intptr_t)lv_event_get_user_data(e);
    uint8_t set = shown_set();
    uint8_t *const value[LOOK_ROWS] = {&s_look.world, &s_look.tone, &set, &s_look.typo, &s_look.corner, &s_look.layout};
    static const int count[LOOK_ROWS] = {WORLD_N, TONE_N, SET_N, TYPO_N, CORNER_N, LAYOUT_N};
    int row = code & 7, n = count[row];
    *value[row] = (*value[row] + (code & 8 ? n - 1 : 1)) % n;
    if (value[row] == &set) s_look.set = SETS[set].id;
    lv_async_call(build, NULL);   // not here: the pressed button disappears in the process
}

// Only asks. The language changes when the next list of the Mac names it.
static void on_language(lv_event_t *e)
{
    char word[16];
    if (!s_connected) return ui_note(NOTE_SMALL, tr(T_NO_MAC_SOBER), "");
    snprintf(word, sizeof word, "lang %s", LANG_CODES[(intptr_t)lv_event_get_user_data(e)]);
    link_say(word);
}

static void close_find(void) { if (s_find) lv_obj_add_flag(s_find, LV_OBJ_FLAG_HIDDEN); }

static void on_find(lv_event_t *e)
{
    if (!lv_obj_has_flag(s_looks, LV_OBJ_FLAG_HIDDEN)) on_looks(e);
    lv_obj_add_flag(s_menu, LV_OBJ_FLAG_HIDDEN);
    show(s_find, lv_obj_has_flag(s_find, LV_OBJ_FLAG_HIDDEN));
}

// Reports the key to the Mac. What counts is shown by its next list.
#define FIND_ALL 1000
#define FIND_DEVICE 1001
#define FIND_NAME 1100
static void on_find_key(lv_event_t *e)
{
    int code = (int)(intptr_t)lv_event_get_user_data(e);
    char word[24];
    if (code < 128) snprintf(word, sizeof word, "key %c", code);
    else if (code == FIND_ALL) snprintf(word, sizeof word, "all");
    else if (code < FIND_NAME) snprintf(word, sizeof word, "device %d", code - FIND_DEVICE);
    else snprintf(word, sizeof word, "project %d", s_state->filter.numbers[code - FIND_NAME]);
    lv_obj_scroll_to_y(s_list, 0, LV_ANIM_OFF);
    link_say(word);
    if (code >= FIND_NAME) close_find();   // a project is chosen, back to the list
}

static void on_menu(lv_event_t *e)
{
    close_find();
    if (!lv_obj_has_flag(s_looks, LV_OBJ_FLAG_HIDDEN)) on_looks(e);
    if (lv_obj_has_flag(s_menu, LV_OBJ_FLAG_HIDDEN)) lv_obj_remove_flag(s_menu, LV_OBJ_FLAG_HIDDEN);
    else lv_obj_add_flag(s_menu, LV_OBJ_FLAG_HIDDEN);
}
static void on_choice(lv_event_t *e)
{
    s_look.sleep = (int)(intptr_t)lv_event_get_user_data(e);
    save_look();
    lv_obj_add_flag(s_menu, LV_OBJ_FLAG_HIDDEN);
    show_timer();
}
// Only on release, so waking up does not hit a tile at the same time.
static void on_wake(lv_event_t *e)
{
    lv_display_trigger_activity(NULL);
    if (s_connected && s_state->lock == 1) {
        s_ask_until = esp_timer_get_time() + ASK_US;
        s_blink_us = 0;
        show(s_snooze, false);
        lv_obj_remove_flag(s_ask_label, LV_OBJ_FLAG_HIDDEN);
        IO_EXTENSION_Pwm_Output(LIGHT_ON);
        link_say(s_unconfirmed ? "sleep" : "touch");   // "touch" follows with the confirmation
        return;
    }
    set_asleep(false);
}
// Works while locked: it only keeps the light off, until somebody new is waiting.
static void on_snooze(lv_event_t *e)
{
    s_snoozed = true;
    s_glow_us = s_blink_us = 0;
    show(s_snooze, false);
    IO_EXTENSION_Pwm_Output(LIGHT_SLEEP);
}
static void on_result(lv_event_t *e) { close_result(); }

static void on_blink(lv_timer_t *timer)
{
    int64_t now = esp_timer_get_time();
    if (!s_asleep || !s_connected || !s_state->waiting || s_snoozed || s_ask_until || s_glow_us) {
        if (s_blink_us && s_blink_step % 2 && s_asleep && !s_ask_until && !s_glow_us) IO_EXTENSION_Pwm_Output(LIGHT_SLEEP);
        s_blink_us = 0;
        return;
    }
    if (s_blink_us && now < s_blink_us) return;
    s_blink_step = s_blink_us ? (s_blink_step + 1) % (2 * BLINKS) : 0;   // the first time it only starts to wait
    IO_EXTENSION_Pwm_Output(s_blink_step % 2 ? LIGHT_ON : LIGHT_SLEEP);
    s_blink_us = now + (s_blink_step ? BLINK_ON_US : BLINK_US);
}

static void on_tab(lv_event_t *e)
{
    if (!lv_obj_has_flag(s_looks, LV_OBJ_FLAG_HIDDEN)) on_looks(e);
    lv_obj_add_flag(s_menu, LV_OBJ_FLAG_HIDDEN);
    close_find();
    s_filter = (filter_t)(intptr_t)lv_event_get_user_data(e);
    s_page = 0;
    if (TECH) lv_obj_scroll_to_y(s_list, 0, LV_ANIM_OFF);
    refresh();
}
static void on_page(lv_event_t *e)
{
    int pages = page_count(), step = (int)(intptr_t)lv_event_get_user_data(e);
    s_page = (s_page + step + pages) % pages;
    refresh();
}

static void close_menus(void)
{
    lv_obj_add_flag(s_menu, LV_OBJ_FLAG_HIDDEN);
    close_find();
    if (!lv_obj_has_flag(s_looks, LV_OBJ_FLAG_HIDDEN)) on_looks(NULL);
}

static void on_tick(lv_timer_t *timer)
{
    uint32_t limit = (uint32_t)SLEEP_MIN[s_look.sleep] * MINUTE_MS;
    if (!s_asleep && limit && lv_display_get_inactive_time(NULL) >= limit) {
        close_menus();
        set_asleep(true);
    }
    if (s_ask_until && esp_timer_get_time() > s_ask_until) set_asleep(true);
    int64_t now = esp_timer_get_time();
    if (s_glow_us && now > s_glow_us) {
        s_glow_us = 0;
        if (s_asleep && !s_ask_until) IO_EXTENSION_Pwm_Output(LIGHT_SLEEP);
    }
    if (s_result_us && now > s_result_us) close_result();
    if (s_note_us && now > s_note_us) {
        s_note_us = 0;
        show(s_note, false);
    }
    if (s_asked_us && now - s_asked_us > ANSWER_US) {
        s_asked_us = 0;
        ui_note(NOTE_FAILED, tr(T_MAC_SILENT), tr(T_TAP_TO_GO_ON));
    }
    if (s_listening) {
        char text[64];
        lv_display_trigger_activity(NULL);
        snprintf(text, sizeof text, tr(T_LISTENING_FOR), mic_seconds());
        set_text(s_rec_text, text);
        lv_obj_set_width(s_rec_bar, 8 + 592 * mic_level() / 100);
        if (mic_state() != MIC_ON) {   // time is up or the microphone has failed
            if (mic_state() == MIC_FAILED) ui_note(NOTE_FAILED, tr(T_MIC_FAILED), tr(T_TAP_TO_GO_ON));
            stop_listening(mic_state() == MIC_OFF);
        }
    }
    if (s_connected && now - s_last_us > STALE_US) {
        s_connected = false;
        refresh();
        return;
    }
    if (!s_connected || s_asleep) return;
    s_tick++;
    if (!lv_obj_has_flag(s_looks, LV_OBJ_FLAG_HIDDEN)) {   // covers the tiles
        for (int i = 0; i < 3; i++) move_figure(&s_models[i], i, MODEL_POSE[i], i);
        return;
    }
    if (s_sheet_open) {
        if (!s_sheet->ask) move_figure(&s_face, s_sheet->kind, s_sheet->status, 0);
        return;
    }
    if (TECH && lv_obj_is_scrolling(s_list)) return;   // swiping needs all the drawing time
    for (int i = 0; i < PER_PAGE; i++) {
        int n = s_slot[i];
        if (n >= s_view_n) continue;
        const agent_t *a = &s_state->agents[s_view[n]];
        move_figure(&s_tiles[i], a->kind, a->status, a->key);
    }
}

static lv_obj_t *box(lv_obj_t *parent, int x, int y, int w, int h, lv_color_t color)
{
    lv_obj_t *o = lv_obj_create(parent);
    lv_obj_remove_style_all(o);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_pos(o, x, y);
    lv_obj_set_size(o, w, h);
    lv_obj_set_style_radius(o, RADIUS, 0);
    lv_obj_set_style_outline_color(o, C_INK, 0);
    lv_obj_set_style_bg_color(o, color, 0);
    lv_obj_set_style_bg_opa(o, LV_OPA_COVER, 0);
    return o;
}

static lv_obj_t *label(lv_obj_t *parent, int x, int y, int w, int h, const lv_font_t *font, lv_color_t color)
{
    lv_obj_t *l = lv_label_create(parent);
    lv_label_set_long_mode(l, LV_LABEL_LONG_DOT);
    lv_obj_set_pos(l, x, y);
    lv_obj_set_size(l, w, h);
    lv_obj_set_style_text_font(l, font, 0);
    lv_obj_set_style_text_color(l, color, 0);
    lv_label_set_text(l, "");
    return l;
}

// Rounded cell on an area in the line color. The pixel of distance to the next cell is the line.
static lv_obj_t *cell(lv_obj_t *parent, int x, int y, int w, int h, lv_color_t color)
{
    lv_obj_t *o = box(parent, x, y, w, h, color);
    lv_obj_set_style_radius(o, CELL_RADIUS, 0);
    lv_obj_remove_flag(o, LV_OBJ_FLAG_CLICKABLE);
    return o;
}

// Label that inherits its color from the area
static lv_obj_t *plain(lv_obj_t *parent, int x, int y, int w, int h, const lv_font_t *font)
{
    lv_obj_t *l = label(parent, x, y, w, h, font, C_INK);
    lv_obj_remove_local_style_prop(l, LV_STYLE_TEXT_COLOR, 0);
    return l;
}

static lv_obj_t *button(lv_obj_t *parent, int x, int y, int w, int h, const lv_font_t *font, const char *text, lv_event_cb_t cb, int code)
{
    lv_obj_t *o = box(parent, x, y, w, h, C_TAB);
    paint_button(o, false);
    lv_obj_set_style_bg_color(o, C_LINE, LV_STATE_PRESSED);
    lv_obj_add_flag(o, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(o, cb, LV_EVENT_CLICKED, (void *)(intptr_t)code);
    lv_obj_t *l = lv_label_create(o);
    lv_obj_set_style_text_font(l, font, 0);
    lv_label_set_text(l, text);
    lv_obj_center(l);
    return o;
}

static uint16_t *pixels(uint16_t *px, int size)
{
    if (!px) px = heap_caps_aligned_calloc(64, (size_t)size * size, 2, MALLOC_CAP_SPIRAM);
    ESP_ERROR_CHECK(px ? ESP_OK : ESP_ERR_NO_MEM);
    return px;
}

static lv_obj_t *icon(lv_obj_t *parent, uint16_t **px)
{
    *px = pixels(*px, 36);
    lv_obj_t *o = lv_canvas_create(parent);
    int size = TECH ? 24 : 36;
    lv_canvas_set_buffer(o, *px, size, size, LV_COLOR_FORMAT_RGB565);
    lv_obj_set_pos(o, TECH ? 10 : 24, TECH ? 10 : 2);
    return o;
}

static void make_canvas(tile_t *t, int x, int y)
{
    t->stage = box(t->box, x, y, FIG + 4, FIG + 4, C_TAB);
    lv_obj_set_style_radius(t->stage, RADIUS / 2 < 12 ? RADIUS / 2 : 12, 0);
    lv_obj_remove_flag(t->stage, LV_OBJ_FLAG_CLICKABLE);
    t->px = pixels(t->px, MASCOT_SIZE);
    t->canvas = lv_canvas_create(t->box);
    lv_canvas_set_buffer(t->canvas, t->px, FIG, FIG, LV_COLOR_FORMAT_RGB565);
    lv_obj_set_pos(t->canvas, x + 2, y + 2);
}

static void one_line(lv_obj_t *l, int w)
{
    lv_label_set_long_mode(l, LV_LABEL_LONG_DOT);
    lv_obj_set_size(l, w, lv_font_get_line_height(lv_obj_get_style_text_font(l, 0)));
    lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_center(l);
}

static lv_font_t *font(const uint8_t *start, const uint8_t *end, int size)
{
    // tiny_ttf reads kerning from the file again each time it draws. The small fonts in the tiles
    // go without it, otherwise swiping stutters.
    lv_font_t *f = lv_tiny_ttf_create_data_ex(start, end - start, size, size > 24 ? LV_FONT_KERNING_NORMAL : LV_FONT_KERNING_NONE, 256);
    ESP_ERROR_CHECK(f ? ESP_OK : ESP_ERR_NO_MEM);
    return f;
}

static lv_obj_t *find_button(int x, int y, int w, int h, const lv_font_t *font, const char *text, int code)
{
    lv_obj_t *o = button(s_find, x, y, w, h, font, text, on_find_key, code), *l = lv_obj_get_child(o, 0);
    lv_obj_set_style_radius(o, CELL_RADIUS, 0);
    if (!text[0]) one_line(l, w - 12);   // names come later and can be too long
    return o;
}

// Builds the whole interface in the chosen look, also while running.
static void build(void *arg)
{
    lv_obj_t *scr = lv_screen_active();
    bool choosing = s_looks && !lv_obj_has_flag(s_looks, LV_OBJ_FLAG_HIDDEN);
    int scroll = s_sheet_open && s_scroll ? lv_obj_get_scroll_y(s_scroll) : 0;
    int64_t ask_until = s_ask_until;
    stop_listening(false);
    lv_obj_clean(scr);
    lv_font_t **fonts[] = {&f_tile, &f_head, &f_big, &f_yes, &f_huge, &f_text, &f_text_l};
    const int sizes[] = {G->tile, G->head, G->big, 38, 160, G->text, G->text_l};
    for (int i = 0; i < 7; i++) {
        if (*fonts[i]) lv_tiny_ttf_destroy(*fonts[i]);
        // Project names: Chubby and Slime run too wide at 20 px.
        if (i > 4) *fonts[i] = font(TYPOS[s_look.typo].text, TYPOS[s_look.typo].text_end, sizes[i]);
        else if (i == 0 && s_look.typo < 2) *fonts[i] = font(SourGummy_ExtraBold_start, SourGummy_ExtraBold_end, sizes[i]);
        else *fonts[i] = i < 4 ? font(TYPOS[s_look.typo].head, TYPOS[s_look.typo].head_end, sizes[i])
                          : font(TYPOS[s_look.typo].huge, TYPOS[s_look.typo].huge_end, sizes[i]);
    }
    lv_obj_set_style_bg_color(scr, C_GROUND, 0);

    if (TECH) {   // Grid: one area in the line color, on it all cells, the empty ones too
        lv_obj_t *grid = box(scr, 0, 0, 800, 480, C_LINE);
        lv_obj_set_style_radius(grid, 0, 0);
        for (int i = 0; i < 3; i++) cell(grid, i * 134, 0, 133, 44, C_GROUND);
        cell(grid, 402, 0, 107, 44, C_GROUND);
        cell(grid, 510, 0, 71, 44, C_GROUND);
    }
    s_summary = label(scr, 16, 8, 540, TECH ? 32 : 48, f_big, tile_color(ST_ERR));
    for (int i = 0; i < 3; i++) {
        s_tab[i] = TECH ? button(scr, i * 134, 0, 133, 44, f_head, "", on_tab, i) : button(scr, 16 + i * 196, 5, 184, 56, f_head, "", on_tab, i);
        s_tab_label[i] = lv_obj_get_child(s_tab[i], 0);
        s_tab_line[i] = box(s_tab[i], 12, 41, 109, 3, C_ON);
        lv_obj_set_style_radius(s_tab_line[i], 0, 0);
        lv_obj_remove_flag(s_tab_line[i], LV_OBJ_FLAG_CLICKABLE);
        show(s_tab_line[i], false);
        if (TECH) {
            lv_obj_set_style_radius(s_tab[i], CELL_RADIUS, 0);
            frame_it(s_tab[i], 0, C_LINE);
        }
    }
    if (TECH) {
        s_find_btn = button(scr, 402, 0, 107, 44, f_head, "", on_find, 0);
        one_line(lv_obj_get_child(s_find_btn, 0), 97);
        lv_obj_set_style_radius(s_find_btn, CELL_RADIUS, 0);
        s_menu_btn = button(scr, 510, 0, 71, 44, f_head, tr(T_MENU), on_mac_menu, 0);
        lv_obj_set_style_radius(s_menu_btn, CELL_RADIUS, 0);
        lv_obj_set_style_bg_color(s_menu_btn, C_GROUND, 0);
        frame_it(s_menu_btn, 0, C_LINE);
        s_list = box(scr, 0, HEADER_H + 1, 800, 480 - HEADER_H - 1, C_LINE);
        lv_obj_set_style_radius(s_list, 0, 0);
        lv_obj_add_flag(s_list, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(s_list, LV_OBJ_FLAG_SCROLL_ELASTIC);
        lv_obj_set_scroll_dir(s_list, LV_DIR_VER);
        lv_obj_set_scrollbar_mode(s_list, LV_SCROLLBAR_MODE_AUTO);
        lv_obj_set_style_width(s_list, 4, LV_PART_SCROLLBAR);
        lv_obj_set_style_bg_color(s_list, C_ON, LV_PART_SCROLLBAR);
        lv_obj_set_style_bg_opa(s_list, LV_OPA_COVER, LV_PART_SCROLLBAR);
        s_list_end = box(s_list, 0, 0, 1, 1, C_LINE);
        lv_obj_add_event_cb(s_list, on_list, LV_EVENT_SCROLL, NULL);
    } else {
        if (filtered()) link_say("all");   // Large has no filter button, so it has no filter either
        for (int i = 0; i < 2; i++) s_arrow[i] = button(scr, i ? 536 : 16, G->bar_y, TILE_W, G->bar_h, f_big, i ? ">" : "<", on_page, i ? 1 : -1);
        s_menu_btn = button(scr, 276, G->bar_y, TILE_W, G->bar_h, f_head, tr(T_MENU), on_mac_menu, 0);
    }

    for (int i = 0; i < PER_PAGE; i++) {
        tile_t *t = &s_tiles[i];
        int x = G->x + (i % 3) * (TILE_W + G->gap);
        if (TECH) t->cell = cell(s_list, x, 0, TILE_W, TILE_H, C_GROUND);   // stays as an empty cell
        t->box = TECH ? box(s_list, x, 0, TILE_W, TILE_H, C_TAB) : box(scr, x, G->y + (i / 3) * ROW_H, TILE_W, TILE_H, C_TAB);
        if (TECH) lv_obj_set_style_radius(t->box, CELL_RADIUS, 0);
        lv_obj_set_style_bg_opa(t->box, LV_OPA_70, LV_STATE_PRESSED);
        lv_obj_add_flag(t->box, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(t->box, on_tile, LV_EVENT_CLICKED, (void *)(intptr_t)i);
        t->edge = box(t->box, 0, 14, 3, TILE_H - 28, C_LINE);   // ends before the round corners
        lv_obj_set_style_radius(t->edge, 0, 0);
        lv_obj_remove_flag(t->edge, LV_OBJ_FLAG_CLICKABLE);
        show(t->edge, TECH);
        make_canvas(t, G->fig_x, G->fig_y);
        // Large: device, name, status below each other. Technical: status left and device right in one line, the name below.
        t->device = TECH ? plain(t->box, TILE_W - 98, 8, 88, 22, f_text) : plain(t->box, 94, 4, TILE_W - 104, 22, f_text);
        lv_obj_set_style_text_align(t->device, LV_TEXT_ALIGN_RIGHT, 0);
        t->project = plain(t->box, G->text_x, G->project_y, G->project_w, 28, f_tile);
        t->status = TECH ? plain(t->box, G->text_x, 8, TILE_W - 98 - G->text_x, 22, f_text) : plain(t->box, 94, 52, TILE_W - 98, 22, f_text);
        t->title = plain(t->box, 14, G->title_y, TILE_W - 26, TECH ? 44 : 46, f_text);
        t->subs = plain(t->box, 14, TILE_H - 27, TILE_W - 26, 22, f_text);
    }

    s_empty = label(scr, 16, 240, 768, LV_SIZE_CONTENT, f_text_l, C_INK2);
    lv_label_set_long_mode(s_empty, LV_LABEL_LONG_WRAP);
    lv_obj_set_style_text_align(s_empty, LV_TEXT_ALIGN_CENTER, 0);

    lv_obj_t *timer_btn = TECH ? box(scr, 582, 0, 115, 44, C_GROUND) : box(scr, 612, 1, 84, 64, C_GROUND);
    lv_obj_t *gear_btn = TECH ? box(scr, 698, 0, 102, 44, C_GROUND) : box(scr, 704, 1, 84, 64, C_GROUND);
    if (TECH) {
        lv_obj_set_style_radius(timer_btn, CELL_RADIUS, 0);
        lv_obj_set_style_radius(gear_btn, CELL_RADIUS, 0);
    }
    lv_obj_add_flag(timer_btn, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(timer_btn, on_menu, LV_EVENT_CLICKED, NULL);
    lv_obj_add_flag(gear_btn, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(gear_btn, on_looks, LV_EVENT_CLICKED, NULL);
    s_timer_icon = icon(timer_btn, &s_timer_px);
    s_gear_icon = icon(gear_btn, &s_gear_px);
    draw_icon(s_timer_px, s_timer_icon, clock_at);
    draw_icon(s_gear_px, s_gear_icon, sliders_at);
    s_timer_label = label(timer_btn, TECH ? 42 : 0, TECH ? 12 : 41, TECH ? 72 : 84, 22, f_text, C_INK2);
    lv_obj_set_style_text_align(s_timer_label, TECH ? LV_TEXT_ALIGN_LEFT : LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_t *gear_label = label(gear_btn, TECH ? 42 : 0, TECH ? 12 : 41, TECH ? 58 : 84, 22, f_text, C_INK2);
    lv_obj_set_style_text_align(gear_label, TECH ? LV_TEXT_ALIGN_LEFT : LV_TEXT_ALIGN_CENTER, 0);
    lv_label_set_text(gear_label, tr(T_LOOK));

    s_find = NULL;
    if (TECH) {   // Filter: device, matching projects, small keyboard
        s_find = box(scr, 0, HEADER_H + 1, 800, 479 - HEADER_H, C_LINE);
        lv_obj_set_style_radius(s_find, 0, 0);
        lv_obj_add_flag(s_find, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_HIDDEN);
        for (int i = 0; i <= FILTER_DEVICES; i++) s_find_device[i] = find_button(i * 134, 0, 133, 44, f_text_l, "", FIND_DEVICE + i);
        find_button(670, 0, 130, 44, f_text_l, tr(T_FILTER_RESET), FIND_ALL);
        cell(s_find, 0, 45, 800, 44, C_GROUND);
        s_find_text = label(s_find, 16, 55, 600, 26, f_text_l, C_INK2);
        s_find_hits = label(s_find, 620, 55, 164, 26, f_text_l, C_INK2);
        lv_obj_set_style_text_align(s_find_hits, LV_TEXT_ALIGN_RIGHT, 0);
        for (int i = 0; i < FILTER_NAMES; i++) {
            cell(s_find, i % 3 * 267, 90 + i / 3 * 45, 266, 44, C_GROUND);
            s_find_name[i] = find_button(i % 3 * 267, 90 + i / 3 * 45, 266, 44, f_tile, "", FIND_NAME + i);
        }
        const char *const keys[3] = {s_lang == LANG_DE ? "QWERTZUIOP" : "QWERTYUIOP", "ASDFGHJKL", s_lang == LANG_DE ? "YXCVBNM" : "ZXCVBNM"};
        for (int row = 0; row < 3; row++)
            for (int i = 0; keys[row][i]; i++) {
                char text[2] = {keys[row][i], 0};
                find_button(i * 80, 180 + row * 85, i == 9 ? 80 : 79, 84, f_head, text, keys[row][i] + 32);
            }
        find_button(720, 265, 80, 84, f_text, tr(T_FILTER_DELETE), '<');
        lv_obj_t *done = button(s_find, 560, 350, 240, 85, f_head, tr(T_FILTER_SHOW), on_find, 0);
        lv_obj_set_style_radius(done, CELL_RADIUS, 0);
        paint_button(done, true);
    }

    s_menu = box(scr, 0, HEADER_H, 800, 480 - HEADER_H, C_GROUND);
    lv_obj_set_style_radius(s_menu, 0, 0);
    lv_obj_add_flag(s_menu, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(s_menu, on_menu, LV_EVENT_CLICKED, NULL);
    if (TECH) {
        lv_obj_set_style_bg_color(s_menu, C_LINE, 0);
        cell(s_menu, 0, 1, 800, 479 - HEADER_H, C_GROUND);
    }
    lv_label_set_text(label(s_menu, 16, 40, 768, 40, f_head, C_INK), WORDS(T_SLEEP_HEAD));
    lv_obj_t *l = label(s_menu, 16, 84, 768, LV_SIZE_CONTENT, f_text_l, C_INK2);
    lv_label_set_long_mode(l, LV_LABEL_LONG_WRAP);
    lv_label_set_text(l, WORDS(T_SLEEP_TEXT));
    for (int i = 0; i < 6; i++) {
        char text[32];
        sleep_name(text, sizeof text, i);
        s_choice[i] = button(s_menu, 16 + (i % 3) * 260, 140 + (i / 3) * (TECH ? 56 : 96), 248, TECH ? 44 : 80, f_head, text, on_choice, i);
    }
    l = label(s_menu, 16, TECH ? 252 : 326, 768, LV_SIZE_CONTENT, f_text_l, C_INK);   // a choice closes the menu, so the warning is always there
    lv_label_set_long_mode(l, LV_LABEL_LONG_WRAP);
    lv_label_set_text(l, tr(T_SLEEP_NEVER_WARNING));
    lv_obj_add_flag(s_menu, LV_OBJ_FLAG_HIDDEN);

    static const str_id_t rows[LOOK_ROWS] = {T_LOOK_COLORS, T_LOOK_TONE, T_LOOK_FIGURES, T_LOOK_FONT, T_LOOK_CORNERS, T_LOOK_LAYOUT};
    const char *const values[LOOK_ROWS] = {tr(WORLD_NAMES[s_look.world]), tr(TONES[s_look.tone]), set_name(), tr(TYPOS[s_look.typo].name), tr(CORNERS[s_look.corner].name), tr(G->name)};
    s_looks = box(scr, 0, HEADER_H, 800, 480 - HEADER_H, C_GROUND);
    lv_obj_set_style_radius(s_looks, 0, 0);
    lv_obj_add_flag(s_looks, LV_OBJ_FLAG_CLICKABLE);
    if (TECH) {
        lv_obj_set_style_bg_color(s_looks, C_LINE, 0);
        cell(s_looks, 0, 1, 800, 479 - HEADER_H, C_GROUND);
        lv_obj_set_style_radius(box(s_looks, 8, 47, 464, 295, C_LINE), CELL_RADIUS, 0);
    }
    lv_label_set_text(label(s_looks, 16, TECH ? 8 : 4, 768, 40, f_head, C_INK), WORDS(T_LOOK_HEAD));
    int top = TECH ? 50 : 44, step = TECH ? 49 : 46;
    for (int i = 0; i < LOOK_ROWS; i++) {
        int y = top + i * step, line_h = lv_font_get_line_height(f_head);
        if (TECH) cell(s_looks, 9, y - 2, 462, 48, C_GROUND);
        lv_label_set_text(label(s_looks, 16, y + 10, 84, 28, f_text_l, C_INK2), tr(rows[i]));
        button(s_looks, 104, y, 72, 44, f_head, "<", on_look, i | 8);
        lv_obj_t *value = label(s_looks, 184, y + (44 - line_h) / 2, 200, line_h, f_head, C_INK);
        lv_obj_set_style_text_align(value, LV_TEXT_ALIGN_CENTER, 0);
        lv_label_set_text(value, values[i]);
        button(s_looks, 392, y, 72, 44, f_head, ">", on_look, i);
    }
    lv_obj_t *models = box(s_looks, 488, top, 296, 6 * step - 5, lv_color_hex(L->night));
    for (int i = 0; i < 3; i++) {
        lv_color_t color = stage_color(tile_color(MODEL_POSE[i]));
        s_models[i].box = models;
        make_canvas(&s_models[i], TECH ? 36 + i * 90 : 20 + i * 90, 16);
        lv_obj_set_style_bg_color(s_models[i].stage, color, 0);
        paint_figure(&s_models[i], i, MODEL_POSE[i], i);
    }
    s_sample = lv_label_create(models);
    lv_obj_set_style_text_font(s_sample, f_huge, 0);
    lv_obj_set_style_text_color(s_sample, lv_color_hex(L->num), 0);
    lv_label_set_text(s_sample, "3");
    lv_obj_align(s_sample, LV_ALIGN_CENTER, 0, 44);
    for (int i = 0; i < LANG_N; i++)
        paint_button(button(s_looks, 16 + i * 155, TECH ? 348 : 324, 148, 38, f_text_l, LANG_NAMES[i], on_language, i), i == (int)s_lang);
    paint_button(button(s_looks, 16, TECH ? 392 : 368, 768, TECH ? 40 : 42, f_head, WORDS(T_LOOK_DONE), on_looks, 0), true);
    if (!choosing) lv_obj_add_flag(s_looks, LV_OBJ_FLAG_HIDDEN);

    s_sheet_box = box(scr, 0, 0, 800, 480, TECH ? C_LINE : C_GROUND);
    lv_obj_set_style_radius(s_sheet_box, 0, 0);
    lv_obj_add_flag(s_sheet_box, LV_OBJ_FLAG_CLICKABLE);

    s_rec = box(scr, 0, 0, 800, 480, C_GROUND);
    lv_obj_set_style_radius(s_rec, 0, 0);
    lv_obj_add_flag(s_rec, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_HIDDEN);
    s_rec_text = label(s_rec, 16, 110, 768, 52, f_big, C_INK);
    lv_obj_set_style_text_align(s_rec_text, LV_TEXT_ALIGN_CENTER, 0);
    box(s_rec, 100, 200, 600, TECH ? 12 : 36, C_TAB);
    s_rec_bar = box(s_rec, 100, 200, 8, TECH ? 12 : 36, tile_color(ST_RUN));
    button(s_rec, 100, 320, 180, TECH ? 48 : 88, f_head, tr(T_REC_DISCARD), on_rec, 0);
    paint_button(button(s_rec, 296, 320, 404, TECH ? 48 : 88, f_head, tr(T_REC_DONE), on_rec, 1), true);

    s_note = TECH ? box(scr, 60, 6, 512, 40, C_INK) : box(scr, 108, 14, 512, 64, C_INK);
    lv_obj_t *note_text = label(s_note, 12, TECH ? 8 : 18, 488, 28, f_text_l, C_GROUND);
    lv_obj_set_style_text_align(note_text, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_add_flag(s_note, LV_OBJ_FLAG_HIDDEN);
    s_result = box(scr, 0, 0, 800, 480, C_GROUND);
    lv_obj_set_style_radius(s_result, 0, 0);
    darken(s_result);
    lv_obj_add_flag(s_result, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(s_result, on_result, LV_EVENT_CLICKED, NULL);
    close_result();
    if (s_sheet_open) draw_sheet(scroll);   // same page, same nonce. A new language of its texts comes with the next page.
    else close_sheet();

    s_sleep = box(scr, 0, 0, 800, 480, lv_color_hex(L->night));
    lv_obj_set_style_radius(s_sleep, 0, 0);
    lv_obj_add_flag(s_sleep, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(s_sleep, on_wake, LV_EVENT_CLICKED, NULL);
    s_sleep_label = lv_label_create(s_sleep);
    lv_obj_set_width(s_sleep_label, 768);
    lv_obj_set_style_text_align(s_sleep_label, LV_TEXT_ALIGN_CENTER, 0);
    lv_label_set_text(s_sleep_label, "");
    lv_obj_center(s_sleep_label);
    s_ask_label = label(s_sleep, 16, 400, 768, 40, f_head, C_INK);
    lv_obj_set_style_text_align(s_ask_label, LV_TEXT_ALIGN_CENTER, 0);
    lv_label_set_text(s_ask_label, WORDS(T_UNLOCK));
    s_snooze = button(s_sleep, 688, 396, 96, 68, f_big, "Zz", on_snooze, 0);
    lv_obj_set_style_bg_opa(s_snooze, LV_OPA_TRANSP, 0);
    lv_obj_set_style_text_color(lv_obj_get_child(s_snooze, 0), C_INK2, 0);
    set_asleep(s_asleep);
    if (ask_until && s_asleep) {   // still waiting for the finger
        s_ask_until = ask_until;
        show(s_ask_label, true);
        IO_EXTENSION_Pwm_Output(LIGHT_ON);
    }
    show_timer();
    refresh();
}

void ui_init(void)
{
    s_state = heap_caps_calloc(1, sizeof *s_state, MALLOC_CAP_SPIRAM);
    s_sheet = heap_caps_calloc(1, sizeof *s_sheet, MALLOC_CAP_SPIRAM);
    ESP_ERROR_CHECK(s_state && s_sheet ? ESP_OK : ESP_ERR_NO_MEM);
    load_settings();
    lv_obj_remove_flag(lv_screen_active(), LV_OBJ_FLAG_SCROLLABLE);
    build(NULL);
    lv_timer_create(on_tick, 400, NULL);
    lv_timer_create(on_blink, 50, NULL);   // on_tick is too slow for quick flashes
}

void ui_set_state(const board_state_t *state)
{
    bool more = s_connected && state->waiting > s_state->waiting;
    if (more || !state->waiting) s_snoozed = false;
    *s_state = *state;
    s_last_us = esp_timer_get_time();
    s_connected = true;
    s_outdated = false;
    int language = language_of(s_state->language);
    if (language >= 0 && language != (int)s_lang) {
        s_lang = language;
        save_language();
        lv_async_call(build, NULL);   // in the LVGL task, it has the larger stack
    }
    if (s_state->lock == 1) {
        close_find();
        close_sheet();   // ends a recording too
        bool first = s_unconfirmed;
        s_unconfirmed = false;
        if (!s_asleep) set_asleep(true);
        else if (first && s_ask_until) link_say("touch");
        else if (more && !s_ask_until) {   // somebody new is waiting: get bright, but stay locked
            s_glow_us = esp_timer_get_time() + GLOW_US;
            IO_EXTENSION_Pwm_Output(LIGHT_ON);
        }
    } else if (s_state->lock == 2 && (s_unconfirmed || (s_asleep && !s_ask_until))) {
        // The Mac has not heard "sleep". Open counts only after it has locked once.
        forget();
        if (!s_asleep) set_asleep(true);
    } else if (s_ask_until) {
        lv_display_trigger_activity(NULL);
        set_asleep(false);
    }
    refresh();
}

// The Mac speaks another version: nothing of it is shown and nothing can be pressed until a valid list comes.
void ui_outdated(void)
{
    if (!s_outdated) close_menus();
    close_result();
    s_outdated = true;
    s_connected = false;
    if (s_ask_until) set_asleep(true);
    refresh();
}

void ui_set_page(const page_t *page)
{
    // While asleep and before the lock is confirmed every page stays out.
    if (s_asleep || s_unconfirmed || s_outdated || s_state->lock == 1) return;
    if (!page) return close_sheet();
    if (s_listening) return;
    // If the same list is drawn again, it stays at its place.
    bool same = s_sheet_open && s_scroll && s_sheet->row_n && page->row_n && s_sheet->key == page->key;
    int scroll = same ? lv_obj_get_scroll_y(s_scroll) : 0;
    *s_sheet = *page;
    s_sheet_open = true;
    s_asked_us = 0;
    draw_sheet(scroll);
}

#ifdef ORGANICS_DEBUG
// Scrolls the list and measures how long one picture takes.
static void scroll_steps(lv_timer_t *timer)
{
    int y = (int)(intptr_t)lv_timer_get_user_data(timer);
    int from = lv_obj_get_scroll_y(s_list), steps = 20;
    int64_t start = esp_timer_get_time();
    for (int i = 1; i <= steps; i++) {
        lv_obj_scroll_to_y(s_list, from + (y - from) * i / steps, LV_ANIM_OFF);
        lv_refr_now(NULL);
    }
    printf("SCROLL %d ms per picture, y=%d\n", (int)((esp_timer_get_time() - start) / 1000 / steps), (int)lv_obj_get_scroll_y(s_list));
}

// On a change of picture the port wakes only the LVGL task. From the USB task lv_refr_now would wait forever, hence the timer.
void ui_debug_scroll(int y)
{
    if (TECH) lv_timer_set_repeat_count(lv_timer_create(scroll_steps, 1, (void *)(intptr_t)y), 1);
}

// Sets the look for screenshots without saving it: world tone set (its identifier) typo corner layout. A value below 0 only shows it.
void ui_debug_look(const int v[6])
{
    printf("LOOK %d %d %d %d %d %d\n", s_look.world, s_look.tone, s_look.set, s_look.typo, s_look.corner, s_look.layout);
    if (v[0] < 0) return;
    s_look.world = v[0] % WORLD_N, s_look.tone = v[1] % TONE_N, s_look.set = v[2];
    s_look.typo = v[3] % TYPO_N, s_look.corner = v[4] % CORNER_N, s_look.layout = v[5] % LAYOUT_N;
    build(NULL);
}
#endif

void ui_note(note_kind_t kind, const char *text, const char *detail)
{
    if (s_asleep) return;
    if (kind != NOTE_SMALL) {
        bool warn = kind == NOTE_FAILED;
        lv_obj_clean(s_result);
        lv_obj_t *o = frame(s_result, 60, 140, 680, 200, warn ? warn_color() : good_color());
        sign(o, 32, 65, warn);
        lv_obj_t *column = box(o, 124, 0, 530, 194, C_GROUND), *l[2];
        lv_obj_remove_flag(column, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_flex_flow(column, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_flex_align(column, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
        lv_obj_set_style_pad_row(column, 8, 0);
        for (int i = 0; i < (detail[0] ? 2 : 1); i++) {
            l[i] = label(column, 0, 0, 530, LV_SIZE_CONTENT, i ? f_text_l : f_big, i ? C_INK2 : C_INK);
            lv_label_set_long_mode(l[i], LV_LABEL_LONG_WRAP);
            lv_label_set_text(l[i], i ? detail : text);
        }
        show(s_result, true);
        s_result_us = warn ? 0 : esp_timer_get_time() + DONE_US;
        return;
    }
    set_text(lv_obj_get_child(s_note, 0), text);
    show(s_note, true);
    s_note_us = esp_timer_get_time() + NOTE_US;
}
