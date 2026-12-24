#pragma once
#define xTaskCreatePinnedToCore(task, ...) ((void)(task), pdPASS)
