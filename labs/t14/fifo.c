// SPDX-License-Identifier: GPL-2.0
/* Record stream, not T12's finite snapshot device. Linux 6.12. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/poll.h>
#include <linux/uaccess.h>
#include <linux/wait.h>
#include "fifo_uapi.h"

static DEFINE_MUTEX(lock);
static DECLARE_WAIT_QUEUE_HEAD(can_read);
static DECLARE_WAIT_QUEUE_HEAD(can_write);
static unsigned char ring[FIFO_CAP][FIFO_WIDTH];
static unsigned int head, used;
static bool finished;

static ssize_t fifo_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    int ret;
    (void)pos;
    if (!n)
        return 0;
    if (n < FIFO_WIDTH)
        return -EMSGSIZE;
    for (;;) {
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (used)
            break;
        if (finished) {
            mutex_unlock(&lock);
            return 0;
        }
        mutex_unlock(&lock);
        if (f->f_flags & O_NONBLOCK)
            return -EAGAIN;
        ret = wait_event_interruptible(can_read,
                READ_ONCE(used) != 0 || READ_ONCE(finished));
        if (ret)
            return ret;
    }
    /* Do not consume on partial fault; user buffer may be partly changed. */
    if (copy_to_user(buf, ring[head], FIFO_WIDTH)) {
        mutex_unlock(&lock);
        return -EFAULT;
    }
    head = (head + 1) % FIFO_CAP;
    WRITE_ONCE(used, used - 1);
    mutex_unlock(&lock);
    wake_up_interruptible(&can_write);
    return FIFO_WIDTH;
}

static ssize_t fifo_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    unsigned char staged[FIFO_WIDTH];
    unsigned int tail;
    int ret;
    (void)pos;
    if (!n)
        return 0;
    if (n != FIFO_WIDTH)
        return -EMSGSIZE;
    if (copy_from_user(staged, buf, n))
        return -EFAULT;
    for (;;) {
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (finished) {
            mutex_unlock(&lock);
            return -EPIPE;
        }
        if (used < FIFO_CAP)
            break;
        mutex_unlock(&lock);
        if (f->f_flags & O_NONBLOCK)
            return -EAGAIN;
        ret = wait_event_interruptible(can_write,
                READ_ONCE(used) < FIFO_CAP || READ_ONCE(finished));
        if (ret)
            return ret;
    }
    tail = (head + used) % FIFO_CAP;
    memcpy(ring[tail], staged, FIFO_WIDTH);
    WRITE_ONCE(used, used + 1);
    mutex_unlock(&lock);
    wake_up_interruptible(&can_read);
    return FIFO_WIDTH;
}

static __poll_t fifo_poll(struct file *f, poll_table *pt)
{
    __poll_t mask = 0;
    unsigned int n;
    bool done;
    poll_wait(f, &can_read, pt);
    poll_wait(f, &can_write, pt);
    /* Advisory readiness, not a reservation. */
    n = READ_ONCE(used);
    done = READ_ONCE(finished);
    if (n)
        mask |= EPOLLIN | EPOLLRDNORM;
    if (!done && n < FIFO_CAP)
        mask |= EPOLLOUT | EPOLLWRNORM;
    if (done)
        mask |= EPOLLHUP;
    return mask;
}

static long fifo_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    (void)arg;
    if (cmd != FIFO_FINISH)
        return -ENOTTY;
    if (!(f->f_mode & FMODE_WRITE))
        return -EBADF;
    if (mutex_lock_interruptible(&lock))
        return -ERESTARTSYS;
    WRITE_ONCE(finished, true);
    mutex_unlock(&lock);
    wake_up_interruptible_all(&can_read);
    wake_up_interruptible_all(&can_write);
    return 0;
}

static const struct file_operations fifo_fops = {
    .owner = THIS_MODULE,
    .open = stream_open,
    .read = fifo_read,
    .write = fifo_write,
    .poll = fifo_poll,
    .unlocked_ioctl = fifo_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = fifo_ioctl,
#endif
};
static struct miscdevice fifo_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labfifo",
    .fops = &fifo_fops,
    .mode = 0600,
};
static int __init fifo_init(void)
{
    return misc_register(&fifo_dev);
}
static void __exit fifo_exit(void)
{
    misc_deregister(&fifo_dev);
}
module_init(fifo_init);
module_exit(fifo_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM bounded record stream with wait queues");
