// SPDX-License-Identifier: GPL-2.0
/* Finite record teaching driver; load only in an isolated Linux VM. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/kref.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/workqueue.h>
#include <linux/compat.h>
#include "record.h"
#include "p2_uapi.h"

struct instance {
    struct kref ref;
    struct mutex lock;
    struct work_struct work;
    struct record latest;
    __u64 generation;
    unsigned int work_runs;
    bool offline;
};
struct session {
    struct instance *dev;
    struct record snapshot;
};
static DEFINE_MUTEX(control_lock);
static DEFINE_MUTEX(gate);
static struct instance *active; /* Owns one reference while published. */

static void destroy(struct kref *ref)
{
    struct instance *d = container_of(ref, struct instance, ref);
    kfree(d);
}
static void audit_work(struct work_struct *work)
{
    struct instance *d = container_of(work, struct instance, work);
    mutex_lock(&d->lock);
    if (!d->offline)
        ++d->work_runs;
    mutex_unlock(&d->lock);
}

static int data_open(struct inode *inode, struct file *f)
{
    struct session *s;
    int ret;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, f);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    mutex_lock(&gate);
    if (!active) {
        mutex_unlock(&gate);
        kfree(s);
        return -ENODEV;
    }
    s->dev = active;
    kref_get(&s->dev->ref); /* Pointer lookup + get protected together. */
    mutex_lock(&s->dev->lock);
    s->snapshot = s->dev->latest;
    mutex_unlock(&s->dev->lock);
    mutex_unlock(&gate);
    f->private_data = s;
    return 0;
}
static int data_release(struct inode *inode, struct file *f)
{
    struct session *s = f->private_data;
    (void)inode;
    kref_put(&s->dev->ref, destroy);
    kfree(s);
    return 0;
}
static ssize_t data_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    struct session *s = f->private_data;
    bool dead;
    mutex_lock(&s->dev->lock);
    dead = s->dev->offline;
    mutex_unlock(&s->dev->lock);
    /* A read admitted before STOP may finish against immutable RAM. */
    if (dead)
        return -ENODEV;
    return simple_read_from_buffer(buf, n, pos, s->snapshot.bytes,
                                   s->snapshot.len);
}
static ssize_t data_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    struct instance *d = ((struct session *)f->private_data)->dev;
    unsigned char staged[REC_CAP];
    ssize_t ret;
    (void)pos;
    if (n > REC_CAP)
        return -EMSGSIZE;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    if (n && copy_from_user(staged, buf, n))
        return -EFAULT;
    mutex_lock(&d->lock);
    if (d->offline) {
        ret = -ENODEV;
    } else if (!n) {
        ret = 0;
    } else {
        rec_replace(&d->latest, staged, n);
        ++d->generation;
        /* All enqueues are gated by the same state lock as STOP. */
        schedule_work(&d->work);
        ret = n;
    }
    mutex_unlock(&d->lock);
    return ret;
}
static long data_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    struct instance *d = ((struct session *)f->private_data)->dev;
    void __user *p = (void __user *)arg;
    struct rec_stats stats;
    struct rec_clear req;
    long ret = 0;
    switch (cmd) {
    case REC_GET_STATS:
        if (!(f->f_mode & FMODE_READ))
            return -EBADF;
        memset(&stats, 0, sizeof(stats));
        mutex_lock(&d->lock);
        if (d->offline)
            ret = -ENODEV;
        else {
            stats.generation = d->generation;
            stats.version = REC_ABI_VERSION;
            stats.len = d->latest.len;
            stats.capacity = REC_CAP;
        }
        mutex_unlock(&d->lock);
        if (ret)
            return ret;
        return copy_to_user(p, &stats, sizeof(stats)) ? -EFAULT : 0;
    case REC_CLEAR:
        if (!(f->f_mode & FMODE_WRITE))
            return -EBADF;
        if (copy_from_user(&req, p, sizeof(req)))
            return -EFAULT;
        if (req.version != REC_ABI_VERSION || req.reserved)
            return -EINVAL;
        mutex_lock(&d->lock);
        if (d->offline)
            ret = -ENODEV;
        else if (req.expected_generation != d->generation)
            ret = -EAGAIN;
        else {
            memset(&d->latest, 0, sizeof(d->latest));
            ++d->generation;
        }
        mutex_unlock(&d->lock);
        return ret;
    default:
        return -ENOTTY;
    }
}

static const struct file_operations data_fops = {
    .owner = THIS_MODULE,
    .open = data_open, .release = data_release,
    .read = data_read, .write = data_write, .unlocked_ioctl = data_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = compat_ptr_ioctl,
#endif
};
static struct miscdevice data_dev = {
    .minor = MISC_DYNAMIC_MINOR, .name = "labrec-p2",
    .fops = &data_fops, .mode = 0600,
};

/* Called only with control_lock; never hold gate while misc core locks. */
static int start(void)
{
    struct instance *d;
    int ret;
    if (active)
        return -EBUSY;
    d = kzalloc(sizeof(*d), GFP_KERNEL);
    if (!d)
        return -ENOMEM;
    kref_init(&d->ref);
    mutex_init(&d->lock);
    INIT_WORK(&d->work, audit_work);
    mutex_lock(&gate);
    active = d;
    mutex_unlock(&gate);
    data_dev.minor = MISC_DYNAMIC_MINOR;
    ret = misc_register(&data_dev);
    if (ret) {
        mutex_lock(&gate);
        active = NULL;
        mutex_unlock(&gate);
        kref_put(&d->ref, destroy);
    }
    return ret;
}
static int stop(void)
{
    struct instance *d;
    mutex_lock(&gate);
    d = active;
    if (!d) {
        mutex_unlock(&gate);
        return -ENODEV;
    }
    mutex_lock(&d->lock);
    d->offline = true;
    active = NULL;
    mutex_unlock(&d->lock);
    mutex_unlock(&gate);
    misc_deregister(&data_dev);
    /* Worker needs d->lock: do not wait while holding it. */
    cancel_work_sync(&d->work);
    /* Last open session, not necessarily STOP, releases the object. */
    kref_put(&d->ref, destroy);
    return 0;
}
static long ctl_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    int ret;
    (void)arg;
    if (cmd != P2_START && cmd != P2_STOP)
        return -ENOTTY;
    if (!(f->f_mode & FMODE_WRITE))
        return -EBADF;
    mutex_lock(&control_lock);
    ret = cmd == P2_START ? start() : stop();
    mutex_unlock(&control_lock);
    return ret;
}
static const struct file_operations ctl_fops = {
    .owner = THIS_MODULE, .unlocked_ioctl = ctl_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = ctl_ioctl,
#endif
};
static struct miscdevice ctl_dev = {
    .minor = MISC_DYNAMIC_MINOR, .name = "p2ctl",
    .fops = &ctl_fops, .mode = 0600,
};
static int __init p2_init(void) { return misc_register(&ctl_dev); }
static void __exit p2_exit(void)
{
    mutex_lock(&control_lock);
    if (active)
        stop();
    mutex_unlock(&control_lock);
    misc_deregister(&ctl_dev);
}
module_init(p2_init);
module_exit(p2_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM P2 finite record, explicit stop and reference lifetime");
