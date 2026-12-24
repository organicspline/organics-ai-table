// Compiles firmware/main/mascot.c on the Mac and checks the movements of all figures. MASCOT_SHEET=<file.ppm> writes a contact sheet.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LVGL = `#pragma once
#include <stdint.h>
typedef struct { uint8_t blue, green, red; } lv_color_t;
static inline lv_color_t lv_color_hex(uint32_t c) { return (lv_color_t){c, c >> 8, c >> 16}; }
static inline lv_color_t lv_color_white(void) { return lv_color_hex(0xFFFFFF); }
static inline uint16_t lv_color_to_u16(lv_color_t c) { return (c.red >> 3) << 11 | (c.green >> 2) << 5 | c.blue >> 3; }
`;
const MAIN = `#include "mascot.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define TICKS 720   // four full rounds of dozing
int main(int argc, char **argv)
{
    for (int set = 0; set < SET_N; set++) for (int k = 0; k < 3; k++) for (int st = 0; st < 5; st++) for (int P = 2; P <= 4; P += 2) {
        int size = 16 * P + 8, bytes = size * size * 2, kinds = 0, still = 0, longest = 0, changes = 0;
        uint16_t *seen[64], *px = malloc(bytes), *last = malloc(bytes);   // exactly this size, so the sanitizer finds overflows
        for (int t = 0; t < TICKS; t++) {
            mascot_draw(px, &SETS[set].fig[k], st, mascot_pose(st, t, 5), lv_color_hex(0x406080), P);
            bool same = t && !memcmp(px, last, bytes);
            still = same ? still + 1 : 0;
            changes += t && !same;
            if (still > longest) longest = still;
            memcpy(last, px, bytes);
            int i = 0;
            while (i < kinds && memcmp(seen[i], px, bytes)) i++;
            if (i == kinds && kinds < 64) memcpy(seen[kinds++] = malloc(bytes), px, bytes);
        }
        printf("%d %d %d %d %d %d %d\\n", set, k, st, P, kinds, longest, changes);
    }
    int together = 0;
    for (int t = 0; t < TICKS; t++) {
        mascot_pose_t a = mascot_pose(ST_IDLE, t, 1), b = mascot_pose(ST_IDLE, t, 2);
        together += !memcmp(&a, &b, sizeof a);
    }
    printf("together %d\\n", together * 100 / TICKS);
    if (argc < 2) return 0;
    static const mascot_pose_t POSES[] = {{0}, {.eyes = 1, .sign = 2}, {.eyes = 1, .squash = 1, .sign = 1}, {.eyes = 2}, {.eyes = 3},
                                          {.eyes = 1, .squash = -1, .mouth = 1}, {.foot = 1}, {.foot = 2}, {.lift = 1}};
    enum { N = sizeof POSES / sizeof *POSES, C = 72 };
    static uint16_t sheet[SET_N * 3 * C][N * C], cell[C * C];
    for (int f = 0; f < SET_N * 3; f++) for (int i = 0; i < N; i++) {
        mascot_draw(cell, &SETS[f / 3].fig[f % 3], ST_IDLE, POSES[i], lv_color_hex(0x406080), 4);
        for (int y = 0; y < C; y++) memcpy(&sheet[f * C + y][i * C], cell + y * C, C * 2);
    }
    FILE *o = fopen(argv[1], "wb");
    fprintf(o, "P6 %d %d 255\\n", N * C, SET_N * 3 * C);
    for (int i = 0; i < SET_N * 3 * C * N * C; i++) { uint16_t v = ((uint16_t *)sheet)[i]; fputc((v >> 11) * 255 / 31, o); fputc((v >> 5 & 63) * 255 / 63, o); fputc((v & 31) * 255 / 31, o); }
    return fclose(o);
}
`;

test("every figure moves in every state", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "mascot-"));
  t.after(() => rmSync(dir, { recursive: true }));
  writeFileSync(join(dir, "lvgl.h"), LVGL);
  writeFileSync(join(dir, "main.c"), MAIN);
  const main = new URL("../firmware/main/", import.meta.url).pathname;
  execFileSync("cc", ["-O1", "-g", "-Wall", "-Werror", "-fsanitize=address,undefined", "-fno-sanitize-recover=all", "-I" + dir, "-iquote", main,
    join(dir, "main.c"), main + "mascot.c", "-o", join(dir, "mascot")]);
  const lines = execFileSync(join(dir, "mascot"), process.env.MASCOT_SHEET ? [process.env.MASCOT_SHEET] : [], { encoding: "utf8" }).trim().split("\n");
  assert.equal(lines.length, 6 * 3 * 5 * 2 + 1);
  // At least this many different pictures: waiting, stumbled, working, done, dozing.
  const kinds = [2, 3, 3, 4, 6];
  for (const line of lines.slice(0, -1)) {
    const [, , status, , seen, still, changes] = line.split(" ").map(Number);
    assert.ok(seen >= kinds[status], `too few pictures: ${line}`);
    assert.ok(still < 60, `stands still too long: ${line}`);
    // Only waiting and working change with every tick, the rest stays calm and spares the display.
    if (status !== 0 && status !== 2) assert.ok(changes < 432, `too restless: ${line}`);
  }
  assert.ok(Number(lines.at(-1).split(" ")[1]) < 60, `in step: ${lines.at(-1)}`);
});
