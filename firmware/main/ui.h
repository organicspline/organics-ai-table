#pragma once
#include "model.h"

// All calls only while holding lvgl_port_lock.
void ui_init(void);
void ui_set_state(const board_state_t *state);
void ui_set_page(const page_t *page);   // NULL closes the page
void ui_outdated(void);   // the Mac speaks another version of the protocol
void ui_note(note_kind_t kind, const char *text, const char *detail);   // detail: second line, only on a layer
