## System calls are contracts across a privilege boundary

User applications cannot directly access arbitrary kernel memory or device resources. A system call requests a kernel service with defined arguments, results and errors. The kernel checks the request, accesses the calling task's resources and may block, perform work or return an error. A privilege transition does not necessarily switch to another task.

Treat positive byte counts, zero and negative/error results as different states. The documented user ABI is the contract; an implementation detail seen in a particular Linux version is explanatory, not generally a stable application interface.

## API, libc wrapper, syscall ABI and CPU privilege

An API such as read is presented as a C function by libc. Its wrapper arranges arguments according to the architecture's syscall ABI and enters the kernel via the designated instruction. Kernel code validates the operation and returns a result; libc typically converts a negative kernel errno into -1 and sets thread-local errno.

```flow
Application API | Supply fd, buffer and count.
libc wrapper | Marshal the arguments into the native syscall ABI.
CPU entry | Switch privilege and enter the kernel dispatch path.
Kernel service | Validate the descriptor, operation and user memory.
Return | Restore user execution state; wrapper exposes documented result.
```

Some library functions need no syscall, and one library operation may invoke several. Use strace to identify the actual boundary.

## Process, thread, descriptor and resources

A process groups resources such as virtual memory, descriptors, credentials and signals. Threads share selected process resources while retaining their own execution context, registers and stack. Linux represents schedulable tasks separately; sharing depends on creation flags.

Because threads share the descriptor table, closing an fd in one thread can affect another thread. Shared open descriptions can also have mutable offsets. Define ownership before passing handles across threads. Do not assume a process ID identifies a unique object forever.

## Task lifecycle: fork, exec and wait

fork creates a child process with a logically distinct address space; copy-on-write often avoids eager copying. Eligible descriptors inherited by the child refer to the same open file descriptions as the parent. execve replaces the program image while preserving descriptors not marked close-on-exec. wait/waitpid collects child termination status.

A child exiting is not the same as every inherited file reference being released elsewhere. An accidentally retained pipe write descriptor can prevent the reader from observing EOF. Close unused ends in both parent and child and inspect process/descriptor state.

## VFS: one read API, many different objects

The Virtual Filesystem provides common interfaces for different filesystem and file-like objects. A regular file may dispatch through page cache and filesystem operations; a pipe through kernel pipe buffers; a character device through driver operations; procfs generates data from kernel state.

The shared read signature does not imply identical semantics. Seek may work on a regular file and fail with ESPIPE on a pipe. A driver may implement blocking/nonblocking behavior. Read the relevant interface, not just read(2).

## VFS from pathname lookup to file operation (Linux 6.12)

```flow
Pathname | Resolve components and mounts within the calling namespace.
Dentry and inode | Locate the filesystem object and its operations.
Open | Create a struct file/open description; install a descriptor.
Read | Look up the file using fd in the calling context.
File operations | Dispatch using the supported read/read_iter path.
```

Linux 6.12's fs/read_write.c and related source explain the synchronous path through ksys_read and vfs_read; helper names and implementation can change across versions. The struct file represents one open instance, not the inode itself. Driver-specific operations implement the object's behavior after common checks.

## The open and close contract

open returns a nonnegative descriptor on success; a negative error must be checked before use. Supply a mode argument when creation flags require it. The descriptor holds a reference to the open description; close releases that reference and makes the integer available for reuse.

An independent open creates a new position/status state, while dup shares an existing description. A successful close is not a durability guarantee. Avoid blindly retrying close after error on Linux, since the fd number may already have been released and reused.

```c
#include <fcntl.h>
#include <unistd.h>
int fd = open("samples.bin",
              O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC,
              0600);
if (fd == -1) {
    /* inspect errno here */
} else {
    /* write and check results */
    if (close(fd) == -1) {
        /* report close error; don't retry blindly on Linux */
    }
}
```

## Open flags and lifecycle: classify rather than memorize

Flags serve different purposes. Access mode determines read/write permissions; creation flags affect lookup/creation; status flags affect later I/O through the description; descriptor flags affect one handle.

| Flag/category | Effect |
|---|---|
| O_RDONLY/O_WRONLY/O_RDWR | Requested access mode |
| O_CREAT/O_EXCL | Creation and exclusivity |
| O_TRUNC | Truncate where supported |
| O_APPEND | Append semantics on writes |
| O_NONBLOCK | Nonblocking operation where supported |
| O_CLOEXEC | Set per-descriptor close-on-exec at open atomically |

O_NONBLOCK is shared by duplicated handles because it is an open file status flag. FD_CLOEXEC is per descriptor. Use O_CLOEXEC when launching other programs should not inherit a private handle.

## The VFS read path: the returned byte count is authoritative

A synchronous read in Linux 6.12 may pass through a descriptor lookup, position handling, access checks and dispatch to read or read_iter. The object implements how data becomes available; the application receives a count or a failure according to the contract. The requested count is only an upper bound.

```flow
read(fd, buf, count) | Request at most count bytes.
fd lookup | Resolve an open description and hold the required reference.
VFS checks | Check access mode, range and applicable position.
Object operation | Obtain data from filesystem, pipe or driver.
Return | Transfer bytes or report error/EOF; update applicable position.
Application | Consume only the returned number of bytes.
```

A positive short read is useful data. Do not discard it simply because the application expected an entire frame.

```c
static int write_all(int fd, const unsigned char *p, size_t n)
{
    size_t off = 0;
    while (off < n) {
        ssize_t k = write(fd, p + off, n - off);
        if (k > 0) { off += (size_t)k; continue; }
        if (k < 0 && errno == EINTR) continue;
        if (k == 0) errno = EIO;
        return -1; /* partial write may have occurred */
    }
    return 0;
}
```

## read, write, errno and short I/O

When writing five bytes and receiving result two, the remaining byte count is three and the next source pointer advances by two bytes. Restarting with the original buffer duplicates data. Retry EINTR when appropriate; EAGAIN means the operation would block in the supported nonblocking mode. A nonzero positive result has already transferred bytes.

Use signed return types and inspect errno only on error. A complete-write loop needs a progress and failure policy, including zero returns where applicable. On reads use an accumulation state machine rather than assuming that every positive call fills the requested array.

```c
#include <errno.h>
#include <unistd.h>
#include <stddef.h>
/* blocking descriptor; report failure, no all-or-nothing guarantee */
int write_all(int fd, const unsigned char *p, size_t len) {
    while (len) {
        ssize_t n = write(fd, p, len);
        if (n > 0) {
            p += (size_t)n;
            len -= (size_t)n;
        } else if (n < 0 && errno == EINTR) {
            continue;
        } else {
            return -1;
        }
    }
    return 0;
}
```

```formula
Partial write :: remaining = 5 − 2 = 3 :: Requested five bytes; actual result is two.
Next write pointer :: next = p + 2 :: Advance by exactly the bytes already written; do not repeat the prefix.
```

## Complete offsets.c and the open-description table

The sample opens a file, duplicates one descriptor and independently opens the same file again. The duplicate shares its offset with the original; the independent open has its own offset. pread reads at a specified offset without altering the open description's sequential position.

| Handle | Description | Initial position |
|---|---|---|
| Original fd | A | 0 |
| dup(original) | A | Shared |
| Independent open | B | 0 |
| pread on A | A | Position unchanged by pread |

Predict each extracted byte and resulting offset before executing. Descriptor numbers may vary; the relationships and returned bytes are the invariant.

```c
#define _POSIX_C_SOURCE 200809L
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(void)
{
    int rc = 1, b = -1, c = -1;
    char name[] = "./vfs-XXXXXX";
    int a = mkstemp(name);
    if (a == -1) { perror("mkstemp"); return 1; }
    b = dup(a);
    c = open(name, O_RDONLY);
    if (unlink(name) < 0 || b < 0 || c < 0) goto done;
    if (write(a, "ABCD", 4) != 4 || lseek(a, 0, SEEK_SET) != 0) goto done;
    char w, x, y, z;
    if (read(a, &w, 1) != 1 || pread(b, &x, 1, 3) != 1 ||
        read(b, &y, 1) != 1 || read(c, &z, 1) != 1) goto done;
    off_t pa = lseek(a, 0, SEEK_CUR), pb = lseek(b, 0, SEEK_CUR);
    off_t pc = lseek(c, 0, SEEK_CUR);
    printf("bytes=%c%c%c%c offsets=%lld,%lld,%lld\n", w,x,y,z,
           (long long)pa,(long long)pb,(long long)pc);
    rc = !(w=='A' && x=='D' && y=='B' && z=='A' && pa==2 && pb==2 && pc==1);
done:
    if (close(a)<0) rc=1;
    if (b>=0 && close(b)<0) rc=1;
    if (c>=0 && close(c)<0) rc=1;
    return rc;
}
```

## Offsets, buffered I/O and durability

A regular file's position is state associated with the open description, not a property stored for each pathname. Buffered writes advance position when data is accepted, while persistence to storage is a separate operation. A file that has just been written may read zero at its end even though its contents exist.

lseek changes the open description's offset and can race with other users of the same description. pread/pwrite avoid a separate seek for positional operations where supported. Check API-specific append behavior and do not apply file offsets to nonseekable streams.

## Stdio buffering, page cache, sync and storage

The C library may buffer output before issuing write. fflush pushes user-space buffered data to the underlying stream; it does not guarantee physical persistence. Buffered file I/O may leave dirty kernel pages. fsync/fdatasync request synchronization under their documented contracts; file creation/rename can also require directory synchronization.

A physical device's volatile caches and power-loss protection matter to the final durability claim. Use separate tests for correct bytes, crash consistency and actual power failure; do not infer one from another.

## Blocking, nonblocking and multiplexing

A blocking read can wait until its object has data, EOF or a failure. With nonblocking mode an operation that cannot proceed may return EAGAIN/EWOULDBLOCK. Readiness notification is a hint that an operation can be attempted under the current conditions, not a promise to receive the requested count.

poll/select/epoll let a task observe events from many descriptors. Use nonblocking I/O with readiness-driven loops when other consumers or state changes can race. Edge-triggered epoll often requires draining until EAGAIN; consult the selected interface.

## Blocking, wait queues and readiness

A driver may maintain a state predicate such as data available or device removed. The read path checks that predicate, waits where sleeping is allowed, and checks again after wakeup. A wakeup is not ownership of a record. State updates and observations must be coordinated to prevent missed events.

```flow
Read request | Check whether data or a terminal condition exists.
Blocking decision | Nonblocking requests can return EAGAIN; blocking requests may wait.
Wait queue | Sleep until signaled or interrupted, with correct predicate discipline.
Wakeup | Recheck state; another consumer may already have taken data.
Transfer | Copy the available bytes and return the actual count.
```

poll registers relevant wait queues and reports readiness based on current state; actual I/O still needs error handling.

## Pipe, socket and IPC are different models

A pipe is a unidirectional byte stream; ordinary stream sockets also transport bytes, not application-message boundaries. Datagram and sequenced-packet transports have different message semantics. Shared memory exposes storage that applications must synchronize themselves.

Choose an IPC mechanism based on ordering, framing, process lifetime and access constraints. EOF on a pipe requires all writers to close and buffered bytes to be drained. An inherited write end can keep the pipe open even after the expected writer exits.

## IPC and signals: data versus events

Use pipes/sockets/shared-memory protocols for data transfer and signals for event notifications subject to their delivery semantics. Standard signals may coalesce; they are not a general reliable stream of messages. A signal handler has limited async-signal-safe operations; prepare normal-context handling if larger actions are needed.

Interrupted operations may return EINTR or be restarted according to the signal configuration and operation. Record which syscall was interrupted and avoid treating all interruptions as EOF.

## Complete stream.c: preserve partial frames

A byte stream may split a fixed-size frame across calls. Maintain used bytes across reads and request at most the remaining capacity. On positive count advance used; emit only when full. At EOF distinguish a clean frame boundary from an incomplete final frame. EINTR is handled according to policy, and EAGAIN means wait rather than erase partial data.

The complete source exercises different producer schedules. Compare reconstructed records, not read counts. The same framing code applies to UART-like byte streams when their transport semantics are respected.

```c
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

enum status { COMPLETE, WAIT, END, TRUNCATED, IO_ERROR };
static const char *const names[] = {"complete","wait","end","truncated","error"};

static enum status receive(int fd, char frame[4], size_t *used)
{
    while (*used < 4) {
        ssize_t n = read(fd, frame + *used, 4 - *used);
        if (n > 0) { *used += (size_t)n; continue; }
        if (n == 0) return *used ? TRUNCATED : END;
        if (errno == EINTR) continue;
        if (errno == EAGAIN || errno == EWOULDBLOCK) return WAIT;
        return IO_ERROR;
    }
    return COMPLETE;
}

/* The producer writes in two phases, with a read between them.
 * No assumption that a pipe preserves write boundaries.
 */
static int check(size_t first, size_t total)
{
    int p[2], rc = 1;
    size_t used = 0;
    char buf[4] = {0};
    if (pipe(p) != 0) return 1;
    int flags = fcntl(p[0], F_GETFL);
    if (flags < 0 || fcntl(p[0], F_SETFL, flags | O_NONBLOCK) < 0) goto done;
    if (lseek(p[0], 0, SEEK_CUR) != -1 || errno != ESPIPE) goto done;
    if (first && write(p[1], "ABCD", first) != (ssize_t)first) goto done;
    enum status s = receive(p[0], buf, &used);
    if (s != WAIT || used != first) goto done;
    if (total > first && write(p[1], "ABCD"+first, total-first) != (ssize_t)(total-first))
        goto done;
    int result = close(p[1]);
    p[1] = -1;
    if (result != 0) goto done;
    s = receive(p[0], buf, &used);
    printf("ESPIPE wait=%zu final=%s bytes=%zu\n", first, names[s], used);
    enum status expected = total == 4 ? COMPLETE : total ? TRUNCATED : END;
    rc = s != expected || used != total || memcmp(buf, "ABCD", total) != 0;
done:
    if (close(p[0]) != 0) rc=1;
    if (p[1]>=0 && close(p[1]) != 0) rc=1;
    return rc;
}

int main(void)
{
    return check(1,4) || check(2,4) || check(3,3) || check(0,0);
}
```

## Read documentation and trace kernel source

Start with the relevant man-pages for open, read, write, poll, pipe, dup and signal behavior. For Linux 6.12, inspect the VFS and file operations in the cited tagged source. Draw the path before memorizing any helper names; trace entry, descriptor reference, checks, dispatch and return.

Use strace filters to capture exact operations and return codes in the original experiment. Source comments describe constraints; do not elevate a version-specific implementation into a portable ABI guarantee.

```bash
man 2 read
man 2 open
man 7 pipe
man 2 poll
```

## Real poll exercise: POLLIN and POLLHUP together

If a pipe writer writes bytes then closes, the reader can observe buffered data and hangup simultaneously. POLLHUP indicates a peer-side condition; it does not mean there is no unread data. Handle readable data and drain until the read result establishes end-of-stream.

| Observation | Appropriate interpretation |
|---|---|
| POLLIN | Attempt a read |
| POLLIN + POLLHUP | Data may remain after writers close |
| POLLHUP alone | Check remaining data/EOF per contract |
| EAGAIN | Wait for the next relevant condition |
| read returns zero | EOF for positive-count pipe read |

Run the supplied real pipe test in Linux and compare actual event bits and reconstructed payload. Scheduling may change event timing; the no-loss invariant remains.

```c
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static int observe(int fd, short required, short forbidden, const char *label)
{
    struct pollfd p = { .fd = fd, .events = POLLIN };
    int n;
    do { n = poll(&p, 1, 0); } while (n < 0 && errno == EINTR);
    if (n < 0 || (required ? n != 1 : n != 0) ||
        (p.revents & required) != required || (p.revents & forbidden))
        return -1;
    printf("%s: readable=%d hup=%d\n", label,
           !!(p.revents & POLLIN), !!(p.revents & POLLHUP));
    return 0;
}
int main(void)
{
    int p[2], extra = -1, rc = 1;
    char buf[4] = {0};
    if (pipe2(p, O_NONBLOCK | O_CLOEXEC) != 0) return 1;
    extra = fcntl(p[1], F_DUPFD_CLOEXEC, 0);
    if (extra < 0) goto out;
    if (observe(p[0], 0, POLLIN | POLLHUP, "empty/open") ||
        write(p[1], "A", 1) != 1 ||
        observe(p[0], POLLIN, POLLHUP, "one byte") ||
        read(p[0], buf, 1) != 1 || buf[0] != 'A') goto out;
    int result = close(p[1]);
    p[1] = -1;
    if (result != 0 ||
        observe(p[0], 0, POLLIN | POLLHUP, "duplicate writer still open") ||
        read(p[0], buf + 1, 3) != -1 || errno != EAGAIN) goto out;
    if (write(extra, "BCD", 3) != 3) goto out;
    result = close(extra);
    extra = -1;
    if (result != 0 ||
        observe(p[0], POLLIN | POLLHUP, POLLERR | POLLNVAL, "data plus hangup") ||
        read(p[0], buf + 1, 3) != 3 || memcmp(buf, "ABCD", 4) ||
        observe(p[0], POLLHUP, POLLIN, "drained") ||
        read(p[0], buf, sizeof buf) != 0) goto out;
    puts("received ABCD, then EOF");
    rc = 0;
out:
    if (extra >= 0 && close(extra) != 0) rc = 1;
    if (p[1] >= 0 && close(p[1]) != 0) rc = 1;
    if (close(p[0]) != 0) rc = 1;
    return rc;
}
```

```bash
cd labs/t06
cc -std=c11 -Wall -Wextra -Werror events.c -o events
./events
```

```text
empty/open: readable=0 hup=0
one byte: readable=1 hup=0
duplicate writer still open: readable=0 hup=0
data plus hangup: readable=1 hup=1
drained: readable=0 hup=1
received ABCD, then EOF
```

## Are two descriptors two independent read pointers?

Not necessarily: two fd entries obtained through dup (or inheritance) can refer to one open file description. Two separate open operations typically start with independent positions. An inode alone does not contain the cursor for every reader.

Draw the mapping from three descriptors to two descriptions and one inode. Then predict the effect of reading from each handle and check with the program rather than inferring independence from different integer fd values.

## From a pathname to an open instance

Pathname lookup resolves dentry/inode through the visible filesystem tree. The successful open operation creates state for one open description and installs a descriptor into the caller's table. Subsequent read/write normally use that descriptor, not repeated pathname lookup.

Rename or unlink changes namespace entries without necessarily destroying the open object. Lifetime continues until references and filesystem-specific conditions permit reclamation. This separation is crucial for later driver private_data and teardown.

## Predict four byte extractions

Use the original offsets example to predict which position each fd sees. A read on the duplicate advances the position observed through the original; a separate open begins independently. A positional pread returns the requested data without changing sequential position.

Record the predicted byte and positions in a table, then run the sample. If the observed result differs, inspect the actual open/dup order and the return counts rather than blaming cache or scheduling.

```c
char w, x, y, z;
if (read(a, &w, 1) != 1 || pread(b, &x, 1, 3) != 1 ||
    read(b, &y, 1) != 1 || read(c, &z, 1) != 1)
    goto done;
```

## Cross the user/kernel boundary

The user pointer passed into a syscall denotes user virtual memory; kernel code must use the applicable user-access API and treat faults/partial copies according to its contract. User-space code should check returned ssize_t values and only access valid initialized bytes. Kernel internals operate in the caller's context but are not available as arbitrary user-space function calls.

Driver implementation in T11 will distinguish kernel buffer state, user memory transfer and returned counts, including partial progress.

## Observe selectively

Trace the sample's open, dup, read, pread, lseek and close operations. Associate actual descriptor values with your predicted description graph. A trace records syscall observations, not every internal kernel function or hardware event.

Keep the input and executable constant when comparing variants; tracing may alter scheduling. Record exact result counts and errors. Use a separate source or hardware-level experiment for claims beyond the syscall boundary.

```bash
cc -std=c11 -g -Wall -Wextra offsets.c -o offsets
./offsets
strace -f -yy -o offsets.log -e trace=openat,dup,read,pread64,lseek,write,close ./offsets
grep -E 'vfs-|pread64' offsets.log
```

## A pipe transports bytes; who reconstructs the frame?

The application protocol is responsible for framing. A writer may send a complete frame in one call while the reader receives several calls, or several writes may be observed in one read. Atomic write guarantees for small pipe writes do not establish reader-side frame boundaries.

Use an explicit parser state, bounded capacity and known frame format. Preserve partial bytes. Validate before publishing complete records. The supplied loop compares different chunk patterns and demonstrates why a fixed read count alone is insufficient.

```c
ssize_t n = read(fd, frame + *used, 4 - *used);
if (n > 0) { *used += (size_t)n; continue; }
if (n == 0) return *used ? TRUNCATED : END;
if (errno == EINTR) continue;
if (errno == EAGAIN || errno == EWOULDBLOCK) return WAIT;
return IO_ERROR;
```

## Investigate loss of the final record

A common bug exits the event loop immediately upon POLLHUP, ignoring POLLIN in the same result. The last queued bytes are discarded even though the writer finished correctly. Reproduce by preloading a pipe and closing its writer before the reader polls.

Compare the frame count and checksum/output oracle for the original and corrected loop. Keep handling until EOF or a defined fatal condition. Verify clean and truncated final frames separately.

## Debug a UART/pipe collector missing the end of a frame

Possible causes include wrong framing, discarding short reads, premature hangup handling, unclosed write descriptors, or parser length logic. Capture exact raw bytes, event bits, read return values and parser used state. Change producer chunking while preserving the stream bytes.

If the independently generated oracle agrees for every chunking schedule, the parser logic is stronger; it still does not prove real UART signal integrity. Hardware tests require actual baud, format, error counters and electrical evidence.

## Six study sessions and syscall verification

1. Draw syscall/API/ABI and process lifecycle; inspect a simple trace.
2. Predict descriptor relationships, run offsets.c and compare exact positions.
3. Explain VFS dispatch and flag categories.
4. Exercise short I/O, errors and stream framing.
5. Reproduce POLLIN plus POLLHUP and test drain behavior.
6. Write a regression note with syscall and parser evidence.

## Prepare for P1

T07 builds a collector that treats input as a binary stream, validates wire fields, stores complete records and produces verifiable output. Carry forward ownership, bounded buffers, explicit EOF semantics and monotonic timing. Be able to explain the syscall/driver boundary before introducing a real serial device.
