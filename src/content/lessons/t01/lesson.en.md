## What is Linux? The layers of an embedded Linux system

Imagine a temperature monitor: a sensor produces measurements, a peripheral transfers bytes, a C program interprets them, and a service publishes them. Linux organizes the shared CPU, memory, storage and devices. The kernel is not the entire operating system. A Linux distribution supplies the kernel together with user-space libraries, utilities, an init system, configuration and a package policy. A board image may be assembled with Buildroot or Yocto rather than a desktop distribution.

An application normally communicates with the kernel through system calls; the kernel's drivers coordinate with hardware controllers. A Device Tree describes hardware topology on many ARM boards. A bootloader prepares the machine and transfers control to the kernel. Neither Device Tree nor a bootloader is a normal Linux process. Start by drawing these boundaries and identify which component owns each responsibility. A failure before the kernel starts needs different evidence from a service failing after login.

## From power-on to an interactive shell

At reset the CPU starts from an architecture-specific location. Boot ROM and an optional early boot stage initialize enough resources to load the next stage; the bootloader prepares memory and passes a hardware description and boot arguments according to the boot protocol. The kernel initializes architecture support, memory, scheduling and drivers, obtains a root filesystem, and starts the first user-space process (PID 1). PID 1 starts services according to its configuration. A shell may then run as one of those services.

```flow
Reset / Boot ROM | Start from the platform-defined reset state.
Bootloader | Initialize essential memory and load the kernel and hardware description.
Kernel | Initialize subsystems and discover necessary devices.
Root filesystem | Mount a storage filesystem or unpack an initramfs.
PID 1 | Launch user-space services.
Shell | Interpret commands using facilities provided by the running system.
```

The boot chain varies by target; QEMU direct kernel loading can bypass physical ROM and a board bootloader. Do not interpret a successful shell command as proof that every hardware feature is configured. Compare the kernel banner, boot arguments, PID 1 and the mounted root with the expected image.

```bash
cat /proc/cmdline
ps -p 1 -o pid,comm,args
ls -l /proc/1/exe
findmnt -T /
```

## Why an operating system manages resources

Bare-metal firmware can poll a register and directly drive a peripheral. Once many independent programs need to share resources, direct access becomes unsafe and difficult to coordinate. Linux gives each process a virtual address space, schedules threads on available CPUs and mediates device access. System calls cross a privilege boundary; a system call does not necessarily cause a process context switch.

The kernel exposes abstractions such as files, sockets and process IDs while preserving differences in object behavior. A file descriptor is a handle, not permission to dereference kernel memory. A driver may sleep while waiting for hardware or return an error; a scheduler can run another task. A useful mental model is a resource manager with explicitly defined contracts, not an omniscient service that guarantees every request succeeds.

## Set up the laboratory and identify your environment

Use Ubuntu on a physical Linux computer, WSL2, or a Linux VM for the first user-space exercises. The website terminal is a simulation: it does not execute GCC, access a real kernel or read real hardware. For kernel module work use a disposable guest in later lessons. Keep experiments in a private working directory and run them without root unless a specific guest-only instruction requires privilege.

Identify the running kernel with uname, the user-space distribution with os-release, and your effective user and current directory separately. These observations answer different questions. On WSL2, the Linux kernel and user-space distribution may come from different providers. Record the compiler version, architecture and environment with each lab result. Do not assume that a command copied from another machine has the same paths or available tools.

```bash
sudo apt update
sudo apt install build-essential binutils man-db manpages-dev strace
```

```bash
uname -r
uname -m
cat /etc/os-release
id
printf '%s\n' "$SHELL"
command -v cc
cc --version
getconf LONG_BIT
```

## Host, VM, container, and target: three kinds of compatibility

Host is the development system; target is the environment on which the product will execute. A container normally shares the host kernel but isolates namespaces and resources. A VM boots its own guest kernel and emulates or virtualizes hardware. An x86-64 host can cross-compile for ARM, but that executable needs the right instruction set, ABI and runtime libraries.

```flow
Host source | C source is independent of a particular built artifact.
Cross toolchain | Generate instructions and ABI for the chosen target.
ELF binary | Inspect machine, class and interpreter.
Target kernel / loader | Accept the executable and map its dependencies.
Target application | Verify with actual runtime observations, not just successful compilation.
```

Use uname for the running kernel, file/readelf for an executable, and the compiler target triple for the toolchain. They are not interchangeable.

## How the shell parses a command line

In the command `echo "a b" > result.txt`, quoting keeps a b as one argument. The shell performs expansion and prepares redirections before invoking echo. It opens or creates result.txt, connects file descriptor 1 to that file, and then executes the command. If opening the file fails, the command may not run at all.

```flow
Input line | Recognize tokens, operators and quotes.
Expansion | Expand variables, glob patterns and substitutions according to shell rules.
Redirection | Open targets and arrange descriptor mappings in order.
Execution | Execute a builtin or locate and launch a program.
Status | Obtain an exit status and continue interpreting the script.
```

Quote paths and variables containing spaces. Unquoted expansions can create several arguments or unintended glob matches. A pipeline passes bytes, not the semantic objects imagined by the programmer. Test redirection in the supplied temporary directory.

```bash
root=$(mktemp -d)
cd "$root" || exit 1
mkdir 'sensor logs'
touch 'sensor logs/note.txt'
printf '<%s>\n' "sensor logs/note.txt"
printf '<%s>\n' sensor logs/note.txt
pwd
sh -c 'cd "sensor logs" && pwd'
pwd
sh -c 'exit 7'
printf 'status=%s\n' "$?"
```

```bash
sh -c 'exit 7' | cat
printf 'pipeline status=%s\n' "$?"
```

## Shell, terminal and process execution

A terminal supplies character input and output; the shell interprets commands. A terminal emulator is a graphical program, not the shell itself. Builtins such as cd alter the current shell, so running cd in an isolated child process cannot change its parent's working directory. External programs are located through PATH unless the command contains a path.

Linux commonly creates a child and then replaces its program image with execve, although shell implementations may optimize this pattern. The new executable receives argv, environment variables and inherited descriptors that were not marked close-on-exec. Its exit status is reported to the parent. Inspect both command resolution and the status immediately after execution; a printed message alone is not success evidence.

```bash
mkdir -p "$HOME/elm-intro"
cd "$HOME/elm-intro"
pwd
name='sensor 1'
printf '<%s>\n' "$name"
printf '<%s>\n' $name
command -v ls
```

## Directory tree, mount points and pathname lookup

Linux presents mounted filesystems in one directory hierarchy. The root visible to a process is not necessarily the same as the root visible to another namespace. A mount attaches a filesystem to a location in that hierarchy; it does not move all underlying files. Existing entries at a mount point may be hidden while the mount is active.

Absolute paths begin at the process's root; relative paths begin at its working directory or the supplied directory descriptor for an at-family syscall. A pathname may traverse symlinks and mounts. /proc and /sys expose kernel-managed objects, not ordinary on-disk files; /dev contains device nodes or other entries that userspace uses to open devices. Resolve each step rather than assuming every path points to a disk.

```bash
cd "$HOME/elm-intro"
mkdir -p logs
printf 'OK boot\nWARN uart timeout\n' > logs/boot.log
ln logs/boot.log logs/alias.log
ln -s boot.log logs/current.log
ls -li logs
stat logs/boot.log
find logs -type f
grep -n WARN logs/boot.log
df -T .
```

## Mount, inode, directory entry and dentry

A directory maps names to underlying objects. On an inode-based filesystem, inode numbers identify objects within that filesystem; compare device and inode together when identifying a file. The VFS dentry is a cached lookup object associating a name and parent with an inode, or with a negative lookup. It is not identical to an on-disk directory record.

```flow
Path components | Start at the process root or current directory.
Dentry lookup | Resolve each component, including cached negative results.
Mount traversal | Cross a mount into another filesystem when required.
Inode | Obtain the object's metadata and filesystem operations.
Open instance | Create an open file description with its own state.
```

A hard link provides another name for the same inode; unlink removes one name. A symlink is a separate object containing a pathname. Opening a symlink normally follows it; lstat can inspect the link itself. An object with no directory links can remain alive while references such as an open descriptor exist. Inspect using stat and the supplied names experiment.

```bash
cd "$root" || exit 1
printf 'A\n' > original
ln original alias
ln -s original shortcut
ls -li original alias shortcut
stat original alias
mv original renamed
ls -l shortcut
cat alias
cat shortcut
```

## File permissions, owner and group

Ordinary Unix permission bits apply to owner, group and others. For regular files, read permits reading data and write permits modifying contents subject to additional checks; execute permits execution when other conditions allow it. Directory permissions have different semantics: read lists entry names, execute searches/traverses, and write permits changes to entries when search and other policy permit.

Deleting an entry primarily depends on the parent directory, not whether the file itself is writable; sticky directories and other rules add restrictions. Interpret chmod octal values as three groups of r=4, w=2, x=1. Avoid chmod 777 as a debugging reflex. Inspect the actual effective identity and every path component.

```bash
cd "$HOME/elm-intro"
touch logs/accounting.txt
chmod 640 logs/accounting.txt
ls -l logs/accounting.txt
umask
id
```

## Evaluate path permissions, not just the final mode

Mode bits are only one layer. Linux may also apply supplementary groups, ACLs, capability checks, mount restrictions and an LSM such as SELinux or AppArmor. To reach a file, a process needs permission to search each directory on the path; readable content at the end does not repair an inaccessible parent directory.

A umask removes permissions requested at creation; it does not grant permissions or change an existing file. For a requested regular-file mode 0666 and mask 0027, the ordinary result is 0640. For a directory requested at 0777 the result is 0750, assuming no overriding default ACL. Calculate these values before running the lab, and inspect results with stat. Do not test by changing system directories.

```formula
Owner permissions :: 6 = 4 + 2 :: Read and write, not execute.
Group and others :: 4 = 4 + 0; 0 = 0 :: Group can read; others have no permission.
New regular file :: 0666 AND NOT 0027 = 0640 :: In C: 0666 & ~0027; ordinary mode bits, assuming no default ACL.
New directory :: 0777 AND NOT 0027 = 0750 :: Ordinary permission bits only.
```

```bash
(
  umask 027
  touch newfile
  mkdir newdir
  stat -c '%a %n' newfile newdir
)
```

## Processes, standard streams and pipes

An executable file is a description of a program; a process is a running instance with address space, credentials, descriptor table and scheduling state. A process may contain multiple threads. Scheduler decisions are separate from the application's logic. By convention fd 0 is standard input, fd 1 standard output, and fd 2 standard error; these numbers can be closed or redirected.

A pipe provides a kernel-buffered byte stream between readers and writers. The shell connects commands by passing pipe-end descriptors. The reader may wait when no bytes are available but writers still exist. A zero result from a positive-count read on a pipe means EOF when buffered data is exhausted and all write ends are closed. Each command in a pipeline has its own result and failure modes.

```bash
cd "$HOME/elm-intro"
grep WARN logs/boot.log > warnings.txt
grep WARN missing.txt 2> errors.txt
cat warnings.txt
cat errors.txt
cat logs/boot.log | grep WARN
printf 'OK again\n' >> logs/boot.log
ps -p "$$" -o pid,ppid,comm
ls -l "/proc/$$/fd"
```

## Descriptor redirection changes a data path, not the whole process

Descriptor mappings form part of process state. Redirection can replace an existing fd without changing the executable, PID, current directory or address space. When descriptors are duplicated they may refer to the same open file description.

```flow
Shell | Open or create the redirection target.
Descriptor mapping | Assign the opened description to fd 1 or fd 2.
Child execution | Inherit eligible descriptors into the program.
Application | Write to a descriptor without needing the target pathname.
```

Order matters: `cmd >out 2>&1` first redirects stdout and then duplicates it onto stderr; `cmd 2>&1 >out` duplicates the old stdout first, so stderr may still go to the terminal. Inspect both output files and the exit status. Do not confuse a descriptor duplication with copying file bytes.

```bash
sh -c 'printf "value=42\n"; printf "warn\n" >&2' > out.txt 2> err.txt
cat out.txt
cat err.txt
sh -c 'printf "value=42\n"; printf "warn\n" >&2' > merged.txt 2>&1
cat merged.txt
```

## /proc as an observation of a running system

PID values identify processes within a PID namespace and can be reused after exit. /proc/PID exposes a changing view of kernel-maintained process state. /proc/PID/fd contains special symbolic links representing descriptor targets; a deleted pathname may still appear with a deleted marker. /proc/self refers to the process that accesses it, so self inside a separate command may not refer to your shell.

Use the supplied commands to inspect the shell PID, status, file descriptors and their open information. These files are observations at different instants, not a single immutable snapshot. Processes can disappear between list and read. Avoid dumping private process environments or logs into shared reports.

```bash
ps -p "$$" -o pid,ppid,comm,args
ls -l "/proc/$$/fd"
cat "/proc/$$/status" | head -20
```

## Read manual pages as contracts

Man page sections distinguish commands (1), system calls (2), library functions (3), file formats (5), and system descriptions (7). Search using the API name and the correct section; man 2 open documents the C interface, flags, return values and errors, not shell redirection syntax.

Read the prototype first: parameter types, ownership, valid ranges and whether output is defined on error. Then identify success, partial results, blocking and errno conditions. Check notes about implementation, version and portability. Write a prediction and the smallest test case that could disprove it. Kernel source can explain implementation, but the documented user ABI is your contract.

```bash
man 2 open
man 2 read
man 2 write
man 2 lseek
man 3 fopen
man 7 path_resolution
```

## File descriptors and the state of an open instance

An fd is a small nonnegative integer used to look up an open entry in the calling process. A successful open normally creates a new open file description with its own file offset and file status flags. dup creates another fd referencing the same description; reading through either changes the shared offset for seekable files. Independently opening the same pathname normally creates a separate description.

A descriptor can be reused immediately after close, so its integer alone is not a lifetime guarantee. Never continue to use a saved integer after another component may close or reuse it. File descriptor flags, such as FD_CLOEXEC, are per descriptor; open file status flags belong to the description. The inode represents the underlying object.

## Separate fd, open file description and inode

These three levels are crucial for character drivers later. A descriptor table entry refers to an open file description (represented by struct file in Linux). Several descriptions may refer to one inode. dup and inherited descriptors after fork can share a description and its mutable offset; separate open calls usually do not.

| Operation | Descriptor entry | Open file description | Inode |
|---|---|---|---|
| open existing file | New entry | New description | Existing object |
| dup(fd) | New entry | Shared | Same |
| separate open | New entry | Independent offset | Same if path resolves to same object |
| close(fd) | Removes entry | Reference released | May remain |
| unlink(name) | Unchanged | Unchanged | Link count decreases |

```flow
fd table | fd 3 and fd 4 may both reference one description.
struct file | Holds shared file position and status flags.
Inode | Holds the filesystem object's metadata.
Storage / device | Supplies bytes or object-specific operations.
```

Use offset experiments to prove the relationship rather than relying on the integer values assigned by the kernel.

## Interpret read, write and errno correctly

read and write request a maximum size using size_t and return ssize_t. A positive value is the number of bytes actually transferred; a short positive result is not automatically an error. On error the libc wrapper returns -1 and sets errno. A zero read for a positive count has object-specific meaning, commonly EOF for a regular file. Zero-count requests have separate semantics.

Check the signed result before converting it to size_t or using it as an index. Do not consult errno after successful calls unless the API explicitly says to do so. A byte buffer is not a C string. Add a NUL only if there is spare capacity and converting to text is actually intended. Retrying EINTR or advancing after a short transfer must follow the contract of the operation.

```c
char buf[8];
ssize_t n = read(fd, buf, sizeof buf);
if (n < 0) {
    perror("read");
    /* xử lý hoặc trả lỗi, không convert n sang size_t */
} else if (n == 0) {
    /* EOF cho regular file với count > 0 */
} else {
    /* chỉ n byte đầu là dữ liệu mới, dùng fwrite nếu binary */
    fwrite(buf, 1, (size_t)n, stdout);
}
```

## Read, write, seek and return values

A seekable file maintains a byte offset within its open description. Suppose a freshly opened read/write file receives ABCD. A complete write moves its offset from zero to four. A read requesting four bytes at offset four returns zero because the offset is at end-of-file; the data has not disappeared.

Use lseek(fd, 0, SEEK_SET) to move back to the beginning if the object supports seeking. Pipes are not seekable and normally return ESPIPE. pread reads at a specified offset without changing the shared file position; it is useful when independent readers must not race on a shared offset. Always check lseek's off_t result and the returned byte count.

```c
char buf[5] = {0};
ssize_t w = write(fd, "ABCD", 4);
ssize_t n = read(fd, buf, 4);
```

## Complete C example: observe shared file position

The following self-contained program creates a temporary file with mkstemp, unlinks its name while it is open, writes four bytes and reads at the current offset. Predict the result before running it. The important invariant is that a successful write advances the offset; the first subsequent read at EOF returns zero, and reading after seeking to zero retrieves the expected bytes.

The program cleans up through close; no persistent system file is needed. Inspect it with a compiler and strace if available. Compare the actual fd, counts and return codes rather than treating the example's output as a measurement of disk hardware. The same approach applies when a real app accidentally reads from a file position left by an earlier operation.

```c
#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <string.h>

int main(void) {
    char path[] = "./intro-XXXXXX";
    int fd = mkstemp(path);
    if (fd == -1) {
        perror("mkstemp");
        return 1;
    }
    int rc = 1;
    if (unlink(path) == -1) {
        perror("unlink");
        goto done;
    }
    if (write(fd, "ABCD", 4) != 4) {
        fputs("write failed or short\n", stderr);
        goto done;
    }

    char buf[4];
    ssize_t n = read(fd, buf, sizeof buf);
    if (n != 0) goto done;
    printf("at end: %zd\n", n);

    if (lseek(fd, 0, SEEK_SET) != 0) goto done;
    n = read(fd, buf, sizeof buf);
    if (n != 4 || memcmp(buf, "ABCD", 4) != 0)
        goto done;
    printf("from start: %zd, %.*s\n", n, (int)n, buf);
    rc = 0;
done:
    if (close(fd) == -1) rc = 1;
    return rc;
}
```

```bash
cc -std=c11 -Wall -Wextra -Werror intro_io.c -o intro_io
./intro_io
echo "$?"
```

```bash
make
./offset
make observe
```

## Complete source: names change while the open descriptor remains valid

The names.c experiment opens a private temporary directory and uses openat, linkat, symlinkat, renameat and unlinkat relative to its directory descriptor. This makes the lookup context explicit. A hard link retains the same object identity, whereas a symbolic link has its own metadata and follows another pathname. Rename updates the directory namespace; it does not revoke an existing open file description.

Before running, predict which names can be looked up, the inode/link-count relationship, and whether reading the open fd remains possible after unlink. Check the program's assertions. Its cleanup removes only its own temporary entries. A successful result verifies Linux filesystem semantics in this environment, not the behavior of every network or special filesystem.

```c
#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

int main(void)
{
    char dir[] = "./names-XXXXXX";
    int root = -1, a = -1, b = -1, rc = 1;
    struct stat sa, sb, sl;
    char buf[3] = {0};

    if (!mkdtemp(dir)) { perror("mkdtemp"); return 1; }
    root = open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (root < 0) goto out;
    a = openat(root, "original", O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
    if (a < 0 || write(a, "OK", 2) != 2) goto out;
    if (linkat(root, "original", root, "alias", 0) < 0 ||
        symlinkat("original", root, "shortcut") < 0) goto out;
    b = openat(root, "alias", O_RDONLY | O_CLOEXEC);
    if (b < 0 || fstat(a, &sa) < 0 || fstat(b, &sb) < 0 ||
        fstatat(root, "shortcut", &sl, AT_SYMLINK_NOFOLLOW) < 0) goto out;
    int same = sa.st_dev == sb.st_dev && sa.st_ino == sb.st_ino;
    printf("same inode=%d links=%lu symlink=%d\n", same,
           (unsigned long)sa.st_nlink, !!S_ISLNK(sl.st_mode));
    if (!same || sa.st_nlink != 2 || !S_ISLNK(sl.st_mode)) goto out;

    if (renameat(root, "original", root, "renamed") < 0 ||
        unlinkat(root, "renamed", 0) < 0 ||
        unlinkat(root, "alias", 0) < 0 ||
        fstat(a, &sa) < 0 || read(b, buf, 2) != 2) goto out;
    printf("links after unlink=%lu data=%s\n", (unsigned long)sa.st_nlink, buf);
    rc = !(sa.st_nlink == 0 && memcmp(buf, "OK", 2) == 0);
out:
    if (b >= 0 && close(b) < 0) rc = 1;
    if (a >= 0 && close(a) < 0) rc = 1;
    if (root >= 0) {
        /* Only names in our own private temporary directory. */
        (void)unlinkat(root, "shortcut", 0);
        (void)unlinkat(root, "original", 0);
        (void)unlinkat(root, "renamed", 0);
        (void)unlinkat(root, "alias", 0);
        if (close(root) < 0) rc = 1;
    }
    if (rmdir(dir) < 0) rc = 1;
    return rc;
}
```

```bash
cd labs/t01
cc -std=c11 -Wall -Wextra -Werror names.c -o names
./names
```

```text
same inode=1 links=2 symlink=1
links after unlink=0 data=OK
```

## From a file to a controller: cache and durability

For an ordinary buffered file on a block filesystem, the VFS dispatches to the filesystem, which may satisfy reads from page cache. Writes can dirty cached pages; writeback later produces block I/O through the device and controller. These stages are not a one-to-one mapping between system calls and transactions. tmpfs and procfs have different behavior.

A successful write does not by itself prove persistence across power loss. fsync requests synchronization of file state and data according to the filesystem/device contract; an application may also need to synchronize the containing directory after creating or renaming a file. Controller caches, power-loss protection and device behavior matter. Measure each layer separately.

## Three buffering layers and persistence through power loss

printf/fwrite may first buffer bytes in libc. fflush transfers buffered user-space bytes through system calls but does not necessarily persist them to storage. A successful buffered write can leave dirty pages in the kernel. fsync requests completion for the file; filesystem metadata, directory entries and device volatile caches require careful consideration.

```flow
Application buffer | stdio may hold formatted bytes before a syscall.
write / page cache | The kernel accepts bytes and may mark pages dirty.
Filesystem / block layer | Writeback maps data and metadata to block requests.
Controller / medium | Hardware performs writes with its own ordering and cache contract.
Verification | Check return values and test the intended durability failure model.
```

Do not claim that adding sleep or fflush repairs EOF. The correct test separates file offset, byte count and persistence. A crash-consistency test on an ordinary host is not the same as a controlled power-loss lab.

## Common faults and engineering scenarios

A service may run correctly from the terminal yet fail at boot because its working directory, environment, permissions or mount readiness differ. Compare observed cwd, argv, identity and file paths instead of copying shell assumptions. A configuration path should be absolute or interpreted relative to an explicit directory.

A log can appear empty because a process redirected stdout, buffered stdio, read at EOF, ignored a short write or exited with an error. An apparently wrong permission may actually be an inaccessible parent directory or a missing mount. A dangling symlink is distinct from a nonexistent symlink. Design a small test for one hypothesis, capture actual outputs and avoid broad permission changes.

## Debug case: an empty log even though the command succeeds

A program writes ABCD and immediately reads zero bytes from the same fd. The first hypothesis is the shared offset, not a lost write. Record the positive write return, inspect the offset and file size, and seek to zero. Compare with a separate open or pread; if that reads ABCD, the data existed before the proposed fsync/sleep fix.

Distinguish a missing read result from formatting. For binary data containing NUL, a C string print can truncate the display. Compare exact bytes using a byte dump or memcmp, and store the test input, output and return values. The root-cause report should identify the first violated assumption and a regression case, not simply describe a symptom.

## Six study sessions: verify instead of memorizing

1. Draw the boot chain and the kernel/user-space boundary; identify your environment.
2. Execute quoting, redirection, pipeline and exit-status examples in a private directory.
3. Predict and observe hard links, symlinks, inode identity and directory permissions.
4. Inspect /proc and record descriptor, open description and offset relationships.
5. Run the C file-I/O experiments; record exact counts and compare predicted results.
6. Investigate the empty-log scenario, then write a concise RCA and repeat without hints.

Keep a record of the exact environment and command outputs. An engineer should be able to explain why each observable supports or contradicts a hypothesis.

## Summary and prerequisites for system C

Explain the layers of an embedded Linux device, the boot path to PID 1, the shell's execution and redirection behavior, directory lookup and permissions, and the distinction between process, fd, open description and inode. Understand that read/write are byte-count contracts, that shared offsets survive dup, and that buffering and durable storage are different properties.

Your next checkpoint is T02: C objects, integer types, pointer bounds, binary data and memory ownership. Carry forward the habit of predicting before running and documenting assumptions instead of using the Linux command reference as a list to memorize.
