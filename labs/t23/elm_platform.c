// SPDX-License-Identifier: GPL-2.0
/* Linux 6.12 example; no hardware I/O. */
#include <linux/device.h>
#include <linux/module.h>
#include <linux/of.h>
#include <linux/platform_device.h>
#include <linux/property.h>
#include <linux/slab.h>
struct elm_state {
    u32 id;
};
static ssize_t lab_id_show(struct device *dev, struct device_attribute *attr,
                           char *buf)
{
    struct elm_state *s = dev_get_drvdata(dev);
    return sysfs_emit(buf, "%u\n", s->id);
}
static DEVICE_ATTR_RO(lab_id);
static struct attribute *elm_attrs[] = {
    &dev_attr_lab_id.attr, NULL,
};
ATTRIBUTE_GROUPS(elm);
static int elm_probe(struct platform_device *pdev)
{
    struct device *dev = &pdev->dev;
    struct elm_state *s;
    u32 id;
    int ret = device_property_read_u32(dev, "edu,lab-id", &id);
    if (ret)
        return dev_err_probe(dev, ret, "missing or invalid edu,lab-id\n");
    if (id > 99)
        return dev_err_probe(dev, -EINVAL, "lab-id outside 0..99\n");
    s = devm_kzalloc(dev, sizeof(*s), GFP_KERNEL);
    if (!s)
        return -ENOMEM;
    s->id = id;
    platform_set_drvdata(pdev, s);
    dev_info(dev, "probe id=%u\n", id);
    return 0;
}
static void elm_remove(struct platform_device *pdev)
{
    struct elm_state *s = platform_get_drvdata(pdev);
    dev_info(&pdev->dev, "remove id=%u\n", s->id);
}
static const struct of_device_id elm_match[] = {
    { .compatible = "edu,elm-platform" },
    { }
};
MODULE_DEVICE_TABLE(of, elm_match);
static struct platform_driver elm_driver = {
    .probe = elm_probe,
    .remove = elm_remove,
    .driver = {
        .name = "elm-platform",
        .of_match_table = elm_match,
        .dev_groups = elm_groups,
    },
};
module_platform_driver(elm_driver);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("ELM platform driver learning fixture");
