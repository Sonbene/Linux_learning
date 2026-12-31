// SPDX-License-Identifier: GPL-2.0
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/mutex.h>
#include <linux/slab.h>
#include <linux/uaccess.h>
#include <linux/compat.h>
#include "record.h"
#include "rec_uapi.h"

static DEFINE_MUTEX(lock);
static struct record latest;
static __u64 generation;
static int ctrl_open(struct inode *inode, struct file *f)
{
    struct record *s;
    int ret;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, f);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    if (mutex_lock_interruptible(&lock)) {
        kfree(s);
        return -ERESTARTSYS;
    }
    *s = latest;
    mutex_unlock(&lock);
    f->private_data = s;
    return 0;
}
static int ctrl_release(struct inode *inode, struct file *f)
{
    (void)inode;
    kfree(f->private_data);
    return 0;
}
static ssize_t ctrl_read(struct file *f, char __user *buf,
                         size_t n, loff_t *pos)
{
    struct record *s = f->private_data;
    return simple_read_from_buffer(buf, n, pos, s->bytes, s->len);
}
static ssize_t ctrl_write(struct file *f, const char __user *buf,
                          size_t n, loff_t *pos)
{
    unsigned char tmp[REC_CAP];
    (void)pos;
    if (!n)
        return 0;
    if (f->f_flags & O_APPEND)
        return -EINVAL;
    if (n > REC_CAP)
        return -EMSGSIZE;
    if (copy_from_user(tmp, buf, n))
        return -EFAULT;
    if (mutex_lock_interruptible(&lock))
        return -ERESTARTSYS;
    rec_replace(&latest, tmp, n);
    ++generation;
    mutex_unlock(&lock);
    return n;
}
static long ctrl_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    void __user *p = (void __user *)arg;
    struct rec_stats stats;
    struct rec_clear req;
    long ret;
    switch (cmd) {
    case REC_GET_STATS:
        if (!(f->f_mode & FMODE_READ))
            return -EBADF;
        memset(&stats, 0, sizeof(stats));
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        stats.generation = generation;
        stats.version = REC_ABI_VERSION;
        stats.len = latest.len;
        stats.capacity = REC_CAP;
        mutex_unlock(&lock);
        return copy_to_user(p, &stats, sizeof(stats)) ? -EFAULT : 0;
    case REC_CLEAR:
        if (!(f->f_mode & FMODE_WRITE))
            return -EBADF;
        if (copy_from_user(&req, p, sizeof(req)))
            return -EFAULT;
        if (req.version != REC_ABI_VERSION || req.reserved)
            return -EINVAL;
        if (mutex_lock_interruptible(&lock))
            return -ERESTARTSYS;
        if (req.expected_generation != generation) {
            ret = -EAGAIN;
        } else {
            memset(&latest, 0, sizeof(latest));
            ++generation;
            ret = 0;
        }
        mutex_unlock(&lock);
        return ret;
    default:
        return -ENOTTY;
    }
}
static const struct file_operations ctrl_fops = {
    .owner = THIS_MODULE,
    .open = ctrl_open,
    .release = ctrl_release,
    .read = ctrl_read,
    .write = ctrl_write,
    .unlocked_ioctl = ctrl_ioctl,
#ifdef CONFIG_COMPAT
    .compat_ioctl = compat_ptr_ioctl,
#endif
};
static struct miscdevice ctrl_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labctrl",
    .fops = &ctrl_fops,
    .mode = 0600,
};
static int __init ctrl_init(void)
{
    return misc_register(&ctrl_dev);
}
static void __exit ctrl_exit(void)
{
    misc_deregister(&ctrl_dev);
}
module_init(ctrl_init);
module_exit(ctrl_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM fixed-layout ioctl teaching ABI");
