/* SPDX-License-Identifier: GPL-2.0 WITH Linux-syscall-note */
#ifndef ELM_FIFO_UAPI_H
#define ELM_FIFO_UAPI_H
#include <linux/ioctl.h>
#define FIFO_WIDTH 4
#define FIFO_CAP 8
#define FIFO_FINISH _IO('Q', 0) /* Local teaching ABI; ignored arg. */
#endif
