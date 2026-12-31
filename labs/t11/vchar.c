// SPDX-License-Identifier: GPL-2.0
/* Teaching driver for Linux 6.12 API; load only in a disposable Linux VM. */
#include <linux/module.h>
#include <linux/init.h>
#include <linux/fs.h>
#include <linux/cdev.h>
#include <linux/device.h>
#include <linux/mutex.h>
#include <linux/atomic.h>
#include <linux/uaccess.h>
#include <linux/err.h>
#include <linux/kobject.h>
#include <linux/kernel.h>
#include "vchar_ram.h"

#define VCHAR_NAME "vchar"

struct vchar_dev {
    struct cdev cdev;
    struct mutex lock;
    struct vchar_ram ram;
    atomic_t opens;
};

static struct vchar_dev vdev;
static dev_t devno;
static struct class *vclass;
static int fail_step;
module_param(fail_step, int, 0444);
MODULE_PARM_DESC(fail_step, "Inject init failure after region(1), class(2), device(3)");

static int vchar_open(struct inode *inode, struct file *file)
{
    struct vchar_dev *d = container_of(inode->i_cdev, struct vchar_dev, cdev);
    int ret;

    if (file->f_flags & O_APPEND)
        return -EINVAL;  /* Explicitly unsupported by this teaching ABI. */
    ret = nonseekable_open(inode, file);
    if (ret)
        return ret;
    file->private_data = d;
    pr_info("vchar: open descriptions=%d\n", atomic_inc_return(&d->opens));
    return 0;
}

static int vchar_release(struct inode *inode, struct file *file)
{
    struct vchar_dev *d = file->private_data;

    (void)inode;
    pr_info("vchar: release descriptions=%d\n", atomic_dec_return(&d->opens));
    return 0;
}

static ssize_t vchar_read(struct file *file, char __user *buf,
                          size_t count, loff_t *ppos)
{
    struct vchar_dev *d = file->private_data;
    ssize_t ret;

    if (mutex_lock_interruptible(&d->lock))
        return -ERESTARTSYS;
    /* Bounds, EOF, partial user copy and advancing *ppos are handled here. */
    ret = simple_read_from_buffer(buf, count, ppos, d->ram.bytes, d->ram.len);
    mutex_unlock(&d->lock);
    return ret;
}

static ssize_t vchar_write(struct file *file, const char __user *buf,
                           size_t count, loff_t *ppos)
{
    struct vchar_dev *d = file->private_data;
    unsigned char tmp[VCHAR_CAP];
    size_t n, copied;
    ssize_t ret;

    if (!count)
        return 0;
    if (file->f_flags & O_APPEND)
        return -EINVAL;
    if (mutex_lock_interruptible(&d->lock))
        return -ERESTARTSYS;

    if (*ppos < 0) {
        ret = -EINVAL;
        goto out;
    }
    if (*ppos >= VCHAR_CAP) {
        ret = -ENOSPC;
        goto out;
    }
    n = vchar_space((size_t)*ppos, count);
    /* copy_from_user returns the number of bytes NOT copied. */
    copied = n - copy_from_user(tmp, buf, n);
    if (!copied) {
        ret = -EFAULT;
        goto out;
    }
    /* Commit only the copied prefix; failed copy must not zero old RAM. */
    ret = vchar_store(&d->ram, (size_t)*ppos, tmp, copied);
    *ppos += ret;
out:
    mutex_unlock(&d->lock);
    return ret;
}

static const struct file_operations vchar_fops = {
    .owner   = THIS_MODULE,
    .open    = vchar_open,
    .release = vchar_release,
    .read    = vchar_read,
    .write   = vchar_write,
    /* nonseekable_open disables lseek, pread and pwrite. */
};

static int __init vchar_init(void)
{
    struct device *device;
    int ret;

    if (fail_step < 0 || fail_step > 3)
        return -EINVAL;
    mutex_init(&vdev.lock);
    atomic_set(&vdev.opens, 0);
    memset(&vdev.ram, 0, sizeof(vdev.ram));

    ret = alloc_chrdev_region(&devno, 0, 1, VCHAR_NAME);
    if (ret)
        return ret;
    if (fail_step == 1) {
        ret = -EIO;
        goto err_region;
    }

    vclass = class_create(VCHAR_NAME); /* Linux >= 6.4 */
    if (IS_ERR(vclass)) {
        ret = PTR_ERR(vclass);
        goto err_region;
    }
    if (fail_step == 2) {
        ret = -EIO;
        goto err_class;
    }

    device = device_create(vclass, NULL, devno, NULL, VCHAR_NAME);
    if (IS_ERR(device)) {
        ret = PTR_ERR(device);
        goto err_class;
    }
    if (fail_step == 3) {
        ret = -EIO;
        goto err_device;
    }

    /* Publish dispatch LAST: no fallible setup after cdev_add.
     * A node may briefly be visible before open can succeed.
     */
    cdev_init(&vdev.cdev, &vchar_fops);
    vdev.cdev.owner = THIS_MODULE;
    ret = cdev_add(&vdev.cdev, devno, 1);
    if (ret) {
        kobject_put(&vdev.cdev.kobj); /* init happened; add did not */
        goto err_device;
    }
    pr_info("vchar: ready %u:%u, capacity=%u\n",
            MAJOR(devno), MINOR(devno), VCHAR_CAP);
    return 0;

err_device:
    device_destroy(vclass, devno);
err_class:
    class_destroy(vclass);
err_region:
    unregister_chrdev_region(devno, 1);
    return ret;
}

static void __exit vchar_exit(void)
{
    /* .owner pins module while normal opens are held. Never force unload. */
    cdev_del(&vdev.cdev);
    device_destroy(vclass, devno);
    class_destroy(vclass);
    unregister_chrdev_region(devno, 1);
    pr_info("vchar: removed\n");
}

module_init(vchar_init);
module_exit(vchar_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("Embedded Linux Mastery: bounded RAM character device");
