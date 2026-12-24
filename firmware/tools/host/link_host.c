// Reads lines from stdin into link.c and prints what comes out. "!word" is sent to the Mac, "#" is a piece of audio.
#include "link.c"
static void state(const board_state_t *s) { printf("list %s %d %d %s %s\n", s->language, s->lock, s->count, s->count ? s->agents[0].label : "", s->count ? s->agents[0].sober : ""); }
static void page(const page_t *p) { p ? printf("page %d %d %s\n", p->nonce, p->key, p->row_n ? p->row[0].sober : "") : printf("close\n"); }
static void note(const char *t) { printf("note %s\n", t); }
static void outdated(void) { printf("outdated\n"); }

int main(void)
{
    static char line[LINE_MAX_BYTES + 2], pcm[960];
    s_on = (link_events_t){state, page, note, outdated};
    s_state = malloc(sizeof *s_state), s_page = malloc(sizeof *s_page);
    while (fgets(line, sizeof line, stdin)) {
        line[strcspn(line, "\n")] = 0;
        if (line[0] == '!') link_say(line + 1);
        else if (line[0] == '#') link_audio(pcm, sizeof pcm);
        else if (!handle_line(line, strlen(line))) printf("dropped\n");
    }
}
