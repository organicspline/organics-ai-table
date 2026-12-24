#pragma once
#include <string.h>
static inline int mbedtls_base64_encode(unsigned char *out, size_t room, size_t *n, const void *data, size_t size)
{
    (void)data;
    *n = (size + 2) / 3 * 4;
    if (*n + 1 > room) return 1;
    memset(out, 'A', *n);
    return 0;
}
