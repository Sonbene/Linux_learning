/* SPDX-License-Identifier: GPL-2.0 */
#ifndef VCHAR_RAM_H
#define VCHAR_RAM_H

#ifdef __KERNEL__
#include <linux/types.h>
#include <linux/string.h>
#else
#include <stddef.h>
#include <string.h>
#endif

#define VCHAR_CAP 256U
struct vchar_ram {
    unsigned char bytes[VCHAR_CAP];
    size_t len;
};

/* Pure buffer policy; caller validates signed offsets and serializes access. */
static inline size_t vchar_space(size_t pos, size_t count)
{
    if (pos >= VCHAR_CAP)
        return 0;
    return count < VCHAR_CAP - pos ? count : VCHAR_CAP - pos;
}

/* src contains the bytes successfully copied from user space, not the request. */
static inline size_t vchar_store(struct vchar_ram *ram, size_t pos,
                                  const unsigned char *src, size_t count)
{
    size_t n = vchar_space(pos, count);

    if (!n)
        return 0;
    if (pos > ram->len)
        memset(ram->bytes + ram->len, 0, pos - ram->len);
    memcpy(ram->bytes + pos, src, n);
    if (pos + n > ram->len)
        ram->len = pos + n;
    return n;
}
#endif
