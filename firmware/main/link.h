#pragma once
#include <stddef.h>

#include "model.h"

typedef struct {
    void (*state)(const board_state_t *state);
    void (*page)(const page_t *page);   // NULL: close the page
    void (*note)(note_kind_t kind, const char *text, const char *detail);
    void (*outdated)(void);   // a line in another version of the protocol
} link_events_t;

// Reads JSON lines from the Mac. Only valid lines cause a call.
void link_start(const link_events_t *events);
// Reports a word to the Mac, for example "touch" or "act 4711 2".
void link_say(const char *word);
// Sends a piece of sound, at most 960 bytes.
void link_audio(const void *pcm, size_t size);
