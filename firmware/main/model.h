#pragma once
#include <stdbool.h>
#include <stdint.h>

#define MAX_AGENTS 36

typedef enum { ST_WAIT, ST_ERR, ST_RUN, ST_DONE, ST_IDLE } agent_status_t;
typedef enum { KIND_CLAUDE, KIND_CODEX, KIND_OTHER } agent_kind_t;

// Lengths in bytes: Latin-1 needs up to 2 bytes for each character in UTF-8.
typedef struct {
    char project[84];
    char device[28];
    char title[244];
    char label[24], sober[24];   // the status in playful and in plain words
    agent_status_t status;
    agent_kind_t kind;
    uint32_t minutes;
    int subs, subs_waiting;   // agents working for this one right now, and how many of them are waiting
    int key;   // the number under which the Mac knows the agent
} agent_t;

#define FILTER_DEVICES 4
#define FILTER_NAMES 6

// The Mac keeps the filter, the board only shows it and reports keys.
typedef struct {
    int device, hits;   // device: 0 all, otherwise place in devices + 1
    char text[20], project[84];
    int device_n, name_n;
    char devices[FILTER_DEVICES][28], names[FILTER_NAMES][84];
    int numbers[FILTER_NAMES];
} filter_view_t;

typedef struct {
    filter_view_t filter;
    char host[44], language[8];
    int lock;   // 0 without a lock, 1 locked, 2 open
    int total, waiting, running;
    int count;
    agent_t agents[MAX_AGENTS];
} board_state_t;

#define PAGE_BUTTONS 8
#define PAGE_ROWS 24
#define BUTTON_HOLD 1   // only after a long press
#define BUTTON_MAIN 2   // highlighted
#define BUTTON_MIC 4    // starts a recording

// How a note is shown: a small line, or a layer over everything. A failure stays until somebody taps it.
typedef enum { NOTE_SMALL, NOTE_DONE, NOTE_FAILED } note_kind_t;

// A page the Mac has written completely. nonce goes back with every press of a button.
typedef struct {
    int nonce, count;
    int key;   // for a list of subs: the number of their agent, as in agent_t
    int ask;   // 1: a question before something happens, shown as a layer with an exclamation mark
    agent_status_t status;
    agent_kind_t kind;
    char head[84], sub[164], text[6000];
    struct { char name[56], hint[116]; int flags; } button[PAGE_BUTTONS];   // hint: second line, only on a question
    int row_n;   // rows of the subs, otherwise text counts
    struct {
        char title[184], label[24], sober[24];
        agent_status_t status;
        agent_kind_t kind;
        int minutes, type;   // type: 0 inside the thread, 1 task, 2 thread of its own
    } row[PAGE_ROWS];
} page_t;
