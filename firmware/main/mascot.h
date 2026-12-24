#pragma once
#ifdef ORGANICS_LOOKS_H   // looks with extra figures, lives in the build folder, see build.sh
#include ORGANICS_LOOKS_H
#else
#include "looks.h"
#endif
#include "lvgl.h"
#include "model.h"

#define MASCOT_SIZE 72   // longest edge

// Pose of a figure. All 0: stands still, eyes open, without a sign.
typedef struct {
    int8_t eyes;     // 1 closed, 2 looks left, 3 looks right
    int8_t squash;   // 1 sunk in (breathes out), -1 stretched
    int8_t lift;     // 1 hops
    int8_t foot;     // 1 left, 2 right foot lifted
    int8_t mouth;    // 1 yawns
    int8_t sign;     // sign at the top right: 1 small, 2 large
} mascot_pose_t;

// Pose at the beat tick (400 ms). seed shifts the figures against each other, so they do not all breathe in step.
mascot_pose_t mascot_pose(agent_status_t status, uint32_t tick, uint32_t seed);

// Draws a 16 x 16 figure enlarged by scale with a dark outline into an RGB565 buffer (16 * scale + 8 squared).
void mascot_draw(uint16_t *px, const figure_t *figure, agent_status_t status, mascot_pose_t pose, lv_color_t background, int scale);
