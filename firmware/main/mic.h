#pragma once
#include <stdbool.h>

typedef enum { MIC_OFF, MIC_ON, MIC_FAILED } mic_state_t;

// Records and keeps sending the sound to the Mac. Outside a recording the microphone has no power.
bool mic_start(void);
// keep: the Mac should use the recording ("@end"), otherwise it throws it away ("@drop").
void mic_stop(bool keep);
mic_state_t mic_state(void);
int mic_level(void);     // 0 to 100
int mic_seconds(void);
