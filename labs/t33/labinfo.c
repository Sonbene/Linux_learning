/* U-Boot v2025.01 sandbox-only teaching command. Build in sandbox checkout. */
#include <command.h>
#include <stdio.h>
#include <linux/string.h>

static int do_labinfo(struct cmd_tbl *cmdtp, int flag, int argc, char *const argv[])
{
    unsigned int id;
    (void)cmdtp;
    (void)flag;
    if (argc != 2)
        return CMD_RET_USAGE;
    if (!strcmp(argv[1], "a"))
        id = 101;
    else if (!strcmp(argv[1], "b"))
        id = 202;
    else
        return CMD_RET_FAILURE;
    printf("bank=%s id=%u\n", argv[1], id);
    return CMD_RET_SUCCESS;
}
U_BOOT_CMD(labinfo, 2, 1, do_labinfo,
           "show fixed teaching-bank ID",
           "a|b - select one simulated bank");
