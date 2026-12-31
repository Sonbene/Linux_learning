#include <linux/init.h>
#include <linux/kernel.h>
#include <linux/kobject.h>
#include <linux/module.h>
#include <linux/mutex.h>
#include <linux/sysfs.h>
#include "threshold.h"

static struct kobject *node;
static DEFINE_MUTEX(lock);
static unsigned threshold = 50;

static ssize_t threshold_show(struct kobject *obj,
                              struct kobj_attribute *attr, char *buf)
{
    unsigned snapshot;
    mutex_lock(&lock);
    snapshot = threshold;
    mutex_unlock(&lock);
    return sysfs_emit(buf, "%u\n", snapshot);
}

static ssize_t threshold_store(struct kobject *obj,
                               struct kobj_attribute *attr,
                               const char *buf, size_t count)
{
    unsigned candidate;
    int rc = parse_threshold(buf, count, &candidate);
    if (rc)
        return rc;
    mutex_lock(&lock);
    threshold = candidate;
    mutex_unlock(&lock);
    return count;
}

static struct kobj_attribute threshold_attr =
    __ATTR(threshold, 0644, threshold_show, threshold_store);
static struct attribute *attrs[] = { &threshold_attr.attr, NULL };
static const struct attribute_group group = { .attrs = attrs };

static int __init threshold_init(void)
{
    int rc;
    node = kobject_create_and_add("elm_threshold", kernel_kobj);
    if (!node)
        return -ENOMEM;
    rc = sysfs_create_group(node, &group);
    if (rc) {
        kobject_put(node);
        node = NULL;
    }
    return rc;
}

static void __exit threshold_exit(void)
{
    sysfs_remove_group(node, &group);
    kobject_put(node);
}
module_init(threshold_init);
module_exit(threshold_exit);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM bounded text attribute");
