/* SPDX-License-Identifier: GPL-2.0 */
#ifndef ELM_RECORD_H
#define ELM_RECORD_H
#define REC_CAP 64
/* Shared RAM policy; caller serializes access. */
struct record {
    unsigned char bytes[REC_CAP];
    unsigned int len;
};
static inline void rec_replace(struct record *r, const unsigned char *src,
                               unsigned int n)
{
    unsigned int i;
    /* Precondition: 0 < n <= REC_CAP, entire src initialized. */
    for (i = 0; i < n; ++i)
        r->bytes[i] = src[i];
    for (; i < REC_CAP; ++i)
        r->bytes[i] = 0;
    r->len = n;
}
#endif
