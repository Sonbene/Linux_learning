/* SPDX-License-Identifier: GPL-2.0 WITH Linux-syscall-note */
#ifndef ELM_REC_UAPI_H
#define ELM_REC_UAPI_H
#include <linux/types.h>
#include <linux/ioctl.h>
#define REC_ABI_VERSION 1U
#define REC_IOC_MAGIC 'R' /* Local teaching ABI, not globally allocated. */
struct rec_stats {
    __u64 generation;
    __u32 version;
    __u32 len;
    __u32 capacity;
    __u32 reserved;
};
struct rec_clear {
    __u64 expected_generation;
    __u32 version;
    __u32 reserved;
};
#define REC_GET_STATS _IOR(REC_IOC_MAGIC, 0, struct rec_stats)
#define REC_CLEAR _IOW(REC_IOC_MAGIC, 1, struct rec_clear)
#endif
