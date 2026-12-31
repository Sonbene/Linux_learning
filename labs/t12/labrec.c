// SPDX-License-Identifier: GPL-2.0
/* Linux 6.12 teaching module, disposable VM only. */
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/miscdevice.h>
#include <linux/slab.h>
#include <linux/mutex.h>
#include <linux/uaccess.h>
#include "record.h"

static DEFINE_MUTEX(data_lock);
static struct record latest;
struct session {
    struct record snapshot;
};

static int rec_open(struct inode *inode, struct file *file)
{
    struct session *s;
    int ret;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    ret = nonseekable_open(inode, file);
    if (ret)
        return ret;
    s = kzalloc(sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    if (mutex_lock_interruptible(&data_lock)) {
        kfree(s);
        return -ERESTARTSYS;
    }
    s->snapshot = latest;
    mutex_unlock(&data_lock);
    file->private_data = s;
    return 0;
}

static int rec_release(struct inode *inode, struct file *file)
{
    (void)inode;
    kfree(file->private_data);
    return 0;
}

static ssize_t rec_read(struct file *file, char __user *buf,
                        size_t count, loff_t *pos)
{
    struct session *s = file->private_data;
    /* Immutable per-open snapshot; VFS position is not a record lock. */
    return simple_read_from_buffer(buf, count, pos,
                                   s->snapshot.bytes, s->snapshot.len);
}

static ssize_t rec_write(struct file *file, const char __user *buf,
                         size_t count, loff_t *pos)
{
    unsigned char staged[REC_CAP];
    (void)pos; /* Record replacement, not positional overwrite. */
    if (!count)
        return 0;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    if (count > REC_CAP)
        return -EMSGSIZE;
    if (copy_from_user(staged, buf, count))
        return -EFAULT; /* No committed prefix on fault. */
    if (mutex_lock_interruptible(&data_lock))
        return -ERESTARTSYS;
    rec_replace(&latest, staged, count);
    mutex_unlock(&data_lock);
    return count;
}
static const struct file_operations rec_fops = {
    .owner = THIS_MODULE,
    .open = rec_open,
    .release = rec_release,
    .read = rec_read,
    .write = rec_write,
};
static struct miscdevice rec_dev = {
    .minor = MISC_DYNAMIC_MINOR,
    .name = "labrec",
    .fops = &rec_fops,
    .mode = 0600,
};
static int __init rec_init(void)
{
    return misc_register(&rec_dev);
}
static void __exit rec_exit(void)
{
    misc_deregister(&rec_dev);
}
module_init(rec_init);
module_exit(rec_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM finite snapshot record");
