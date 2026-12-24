#pragma once
#include "model.h"

// All calls only while holding lvgl_port_lock.
void ui_init(void);
void ui_set_state(const board_state_t *state);
void ui_set_page(const page_t *page);   // NULL closes the page
void ui_outdated(void);   // the Mac speaks another version of the protocol
void ui_note(const char *text);
