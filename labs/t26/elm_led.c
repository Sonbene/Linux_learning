// SPDX-License-Identifier: GPL-2.0
/* Teaching driver for a disposable Linux guest with the T26 simulated GPIO. */
#include <linux/device.h>
#include <linux/gpio/consumer.h>
#include <linux/leds.h>
#include <linux/module.h>
#include <linux/of.h>
#include <linux/platform_device.h>
#include <linux/slab.h>

struct elm_led {
    struct led_classdev cdev;
    struct gpio_desc *gpio;
};

static int elm_set(struct led_classdev *cdev, enum led_brightness value)
{
    struct elm_led *led = container_of(cdev, struct elm_led, cdev);

    /* Logical value. The descriptor handles active-low exactly once. */
    gpiod_set_value_cansleep(led->gpio, value != LED_OFF);
    return 0; /* The setter is void: this does not prove electrical output. */
}

static void elm_off(void *data)
{
    struct elm_led *led = data;

    gpiod_set_value_cansleep(led->gpio, 0);
}

static int elm_probe(struct platform_device *pdev)
{
    struct device *dev = &pdev->dev;
    struct elm_led *led;
    int ret;

    led = devm_kzalloc(dev, sizeof(*led), GFP_KERNEL);
    if (!led)
        return -ENOMEM;

    led->gpio = devm_gpiod_get(dev, "status", GPIOD_OUT_LOW);
    if (IS_ERR(led->gpio))
        return dev_err_probe(dev, PTR_ERR(led->gpio),
                             "status GPIO unavailable\n");

    /* LIFO: unregister LED, request off, release GPIO, free state. */
    ret = devm_add_action_or_reset(dev, elm_off, led);
    if (ret)
        return ret;

    led->cdev.name = devm_kasprintf(dev, GFP_KERNEL, "%s:green:status",
                                  dev_name(dev));
    if (!led->cdev.name)
        return -ENOMEM;
    led->cdev.brightness = LED_OFF;
    led->cdev.max_brightness = 1;
    led->cdev.flags = LED_CORE_SUSPENDRESUME;
    led->cdev.brightness_set_blocking = elm_set;
    ret = devm_led_classdev_register(dev, &led->cdev);
    if (ret)
        return dev_err_probe(dev, ret, "cannot register LED\n");

    dev_info(dev, "T26 LED registered: %s\n", dev_name(led->cdev.dev));
    return 0;
}

static const struct of_device_id elm_match[] = {
    { .compatible = "edu,elm-led-t26" },
    { }
};
MODULE_DEVICE_TABLE(of, elm_match);

static struct platform_driver elm_driver = {
    .probe = elm_probe,
    .driver = {
        .name = "elm-led-t26",
        .of_match_table = elm_match,
    },
};
module_platform_driver(elm_driver);
MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("T26 LED class teaching driver (simulated GPIO lab)");
