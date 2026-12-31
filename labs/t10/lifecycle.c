#include <linux/errno.h>
#include <linux/init.h>
#include <linux/module.h>
#include <linux/slab.h>

static unsigned int fail_step;
module_param(fail_step, uint, 0444);
MODULE_PARM_DESC(fail_step, "Inject init failure after resource 1 or 2");

static u8 *a;
static u8 *b;

static void release_a(void)
{
    kfree(a);
    a = NULL;
    pr_info("lifecycle: release A\n");
}
static void release_b(void)
{
    kfree(b);
    b = NULL;
    pr_info("lifecycle: release B\n");
}
static int __init lifecycle_init(void)
{
    int ret = -ENOMEM;
    if (fail_step > 2)
        return -EINVAL;
    pr_info("lifecycle: init teaching-v1\n");
    a = kzalloc(32, GFP_KERNEL);
    if (!a)
        return -ENOMEM;
    pr_info("lifecycle: acquire A\n");
    if (fail_step == 1)
        goto err_a;
    b = kmalloc(64, GFP_KERNEL);
    if (!b)
        goto err_a;
    pr_info("lifecycle: acquire B\n");
    if (fail_step == 2)
        goto err_b;
    b[0] = a[0];
    pr_info("lifecycle: live\n");
    return 0;
err_b:
    release_b();
err_a:
    release_a();
    pr_info("lifecycle: rollback %d\n", ret);
    return ret;
}
static void __exit lifecycle_exit(void)
{
    release_b();
    release_a();
    pr_info("lifecycle: exit\n");
}
module_init(lifecycle_init);
module_exit(lifecycle_exit);
MODULE_LICENSE("GPL");
MODULE_AUTHOR("Embedded Linux Mastery");
MODULE_DESCRIPTION("Teaching module: acquisition and reverse-order unwind");
MODULE_VERSION("1.0");
