// Draws the figures from looks.h. The status shows in the pose, the eyes and a sign at the top right.
#include "mascot.h"

#include <string.h>

static void block(uint16_t *px, int size, int x, int y, int w, int h, uint16_t color)
{
    for (int j = y < 0 ? 0 : y; j < y + h && j < size; j++)
        for (int i = x < 0 ? 0 : x; i < x + w && i < size; i++) px[j * size + i] = color;
}

mascot_pose_t mascot_pose(agent_status_t status, uint32_t tick, uint32_t seed)
{
    uint32_t t = tick + (seed * 2654435761u >> 16);
    mascot_pose_t p = {.sign = 2};
    if (status == ST_WAIT) p.lift = t & 1;
    if (status == ST_RUN) p.foot = 1 + (t & 1), p.eyes = t % 13 == 0;
    if (status == ST_ERR && t % 40 < 6) p.foot = 1 + (t & 1);   // kicks its feet
    if (status == ST_DONE) {
        int u = t % 70;
        p.eyes = u < 60;
        if (u < 60) p.squash = u / 5 & 1;
        else p.lift = u == 62 || u == 64;
    }
    if (status == ST_IDLE) {
        int u = t % 90, awake = u - 72;
        if (awake < 0) {   // sleeps: breathes, the Z grows
            static const int8_t z[4] = {0, 1, 2, 2};
            p.eyes = 1, p.squash = u / 4 & 1, p.sign = z[u / 2 % 4];
        } else {   // is bored, in two ways that take turns
            p.sign = 0;
            if (t / 90 & 1) p.eyes = awake < 3 ? 0 : awake < 7 ? 2 : awake < 11 ? 3 : awake < 13 ? 0 : 1;
            else p.eyes = awake < 13 ? 0 : 1, p.foot = awake > 2 && awake < 11 ? awake & 1 : 0;
            if (awake >= 13 && awake < 17) p.mouth = 1, p.squash = -1;   // yawns
        }
    }
    return p;
}

static bool eye_rows(char g[16][17], int *first, int *last)
{
    for (*first = 0; *first < 16 && !strchr(g[*first], 'o'); ++*first) {}
    for (*last = *first; *last < 15 && strchr(g[*last + 1], 'o'); ++*last) {}
    return *first < 16;
}

// Collects one eye from (x, y) on: the pupil and, depending on the figure, the white (C) or the dark (k) around it.
static void collect(char g[16][17], bool eye[16][16], int x, int y, const char *parts)
{
    if (x < 0 || y < 0 || x > 15 || y > 15 || eye[y][x] || g[y][x] == ' ' || !strchr(parts, g[y][x])) return;
    eye[y][x] = true;
    for (int i = 0; i < 9; i++) collect(g, eye, x + i % 3 - 1, y + i / 3 - 1, parts);
}

// Only a line in its lowest row remains of each eye.
static void close_eyes(char g[16][17], const figure_t *f, int from, int to)
{
    const char *parts = f->c == 0xFFFFFF ? "oC" : f->c == f->eye ? "ok" : "o";   // "ok": Blitz has dark eyes with a light dot
    for (int n = from * 16; n < to * 16 + 16; n++) {
        if (g[n / 16][n % 16] != 'o') continue;
        bool eye[16][16] = {0};
        int last = 0;
        collect(g, eye, n % 16, n / 16, parts);
        for (int i = 0; i < 256; i++)
            if (eye[i / 16][i % 16]) last = i / 16;
        for (int y = 0; y <= last; y++)
            for (int x = 1; x < 16; x++)
                if (eye[y][x]) g[y][x] = y < last ? g[y][x - 1] : parts[1] == 'k' ? 'k' : 'o';
    }
}

// Moves the pupils one field towards dx. In white eyes they stay in the white.
static void turn_eyes(char g[16][17], int first, int last, int dx)
{
    for (int y = first; y <= last; y++) {
        char row[17];
        memcpy(row, g[y], 17);
        for (int a = 0, b; a < 16; a = b + 1) {
            b = a;
            if (row[a] != 'o') continue;
            while (b < 15 && row[b + 1] == 'o') b++;
            int to = dx > 0 ? b + 1 : a - 1, back = dx > 0 ? a : b, behind = dx > 0 ? a - 1 : b + 1;
            if (to < 0 || to > 15 || behind < 0 || behind > 15 || row[to] == ' ' || (row[behind] == 'C' && row[to] != 'C')) continue;
            g[y][back] = row[to];
            g[y][to] = 'o';
        }
    }
}

// Mouth two fields wide, centered below the eyes.
static void yawn(char g[16][17], int first, int last)
{
    int left = 15, right = 0;
    for (int x = 0; x < 16; x++)
        if (g[last][x] == 'o') left = x < left ? x : left, right = x;
    int x = (left + right) / 2;
    if (last > 13 || (g[last + 1][x] == 'C' && g[last + 2][x] != 'C')) return;   // eyes on a screen: there is no mouth below it
    for (int y = last + 2; y < last + 4 && y < 16; y++)
        if (g[y][x] != ' ' && g[y][x + 1] != ' ') g[y][x] = g[y][x + 1] = 'k';
}

// Takes out one row below the eyes (by 1) or doubles it (by -1), where it is least noticeable.
static void squash(char g[16][17], int below, int feet, int by)
{
    int at = -1, best = 17;
    for (int y = below; y + 1 < feet; y++) {
        int diff = 0;
        for (int x = 0; x < 16; x++) diff += g[y][x] != g[y + 1][x];
        if (diff < best) best = diff, at = y;
    }
    if (at < 0) return;
    if (by > 0) {
        memmove(g[1], g[0], (at + 1) * sizeof g[0]);
        memset(g[0], ' ', 16);
    } else if (strspn(g[0], " ") == 16) memmove(g[0], g[1], at * sizeof g[0]);
}

void mascot_draw(uint16_t *px, const figure_t *f, agent_status_t status, mascot_pose_t pose, lv_color_t background, int P)
{
    const int size = 16 * P + 8, rim = P / 2;   // outline
    char g[16][17];
    int feet = 0, first, last;
    for (int y = 0; y < 16; y++) {
        memcpy(g[y], f->px[y], 17);
        if (strspn(g[y], " ") < 16) feet = y;
    }
    if (pose.foot) memset(&g[feet][pose.foot == 1 ? 0 : 8], ' ', 8);
    if (eye_rows(g, &first, &last)) {
        if (pose.mouth) yawn(g, first, last);
        if (pose.eyes == 1) close_eyes(g, f, first, last);
        if (pose.eyes > 1) turn_eyes(g, first, last, pose.eyes == 2 ? -1 : 1);
        if (pose.squash) squash(g, last + 1, feet, pose.squash);
    }
    if (status == ST_ERR)   // stumbled: stands on its head
        for (int y = 0; y < 8; y++) {
            char row[17];
            memcpy(row, g[y], 17), memcpy(g[y], g[15 - y], 17), memcpy(g[15 - y], row, 17);
        }

    const uint16_t dark = lv_color_to_u16(lv_color_hex(0x1B1420)), bg = lv_color_to_u16(background);
    const uint16_t a = lv_color_to_u16(lv_color_hex(f->a)), b = lv_color_to_u16(lv_color_hex(f->b)),
                   c = lv_color_to_u16(lv_color_hex(f->c)), eye = lv_color_to_u16(lv_color_hex(f->eye));
    for (int i = 0; i < size * size; i++) px[i] = bg;
    int top = pose.lift ? 2 : 2 + P;
    for (int outline = 1; outline >= 0; outline--)
        for (int y = 0; y < 16; y++)
            for (int x = 0; x < 16; x++) {
                char ch = g[y][x];
                if (ch == ' ') continue;
                if (outline) block(px, size, x * P + 4 - rim, y * P + top - rim, P + 2 * rim, P + 2 * rim, dark);
                else block(px, size, x * P + 4, y * P + top, P, P, ch == 'A' ? a : ch == 'B' ? b : ch == 'C' ? c : ch == 'o' ? eye : dark);
            }

    static const char *const SIGNS[5][5] = {
        [ST_WAIT] = {" XX  ", " XX  ", " XX  ", "     ", " XX  "}, [ST_ERR] = {"X   X", " X X ", "  X  ", " X X ", "X   X"},
        [ST_RUN] = {"", "", "", "", ""}, [ST_DONE] = {"    X", "   XX", "X XX ", "XXX  ", " X   "},
        [ST_IDLE] = {"XXXX ", "   X ", " XX  ", "X    ", "XXXX "}};
    if (!pose.sign) return;
    const int dot = (P > 2 ? 3 : 2) - (pose.sign == 1);
    uint16_t sign = lv_color_to_u16(lv_color_white());
    for (int outline = 1; outline >= 0; outline--)
        for (int y = 0; y < 5; y++)
            for (int x = 0; SIGNS[status][y][x]; x++)
                if (SIGNS[status][y][x] == 'X')
                    block(px, size, size - 2 - 5 * dot + x * dot - rim * outline, 2 + y * dot - rim * outline, dot + 2 * rim * outline, dot + 2 * rim * outline, outline ? dark : sign);
}
