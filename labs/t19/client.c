#define _POSIX_C_SOURCE 200809L
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
static const char *path="/sys/kernel/elm_threshold/threshold";
static void write_case(const char *s, size_t n, int err)
{
    int fd=open(path,O_WRONLY);
    assert(fd>=0);
    ssize_t r=write(fd,s,n);
    int e=errno;
    assert(close(fd)==0);
    assert(err ? (r==-1 && e==err) : r==(ssize_t)n);
}
static void read_expect(const char *s)
{
    char b[32];
    int fd=open(path,O_RDONLY);
    assert(fd>=0);
    ssize_t n=read(fd,b,sizeof b);
    assert(n==(ssize_t)strlen(s) && !memcmp(b,s,(size_t)n));
    assert(read(fd,b,sizeof b)==0);
    assert(close(fd)==0);
}
int main(void)
{
    write_case("42\n",3,0); read_expect("42\n");
    write_case("101",3,ERANGE); read_expect("42\n");
    write_case("-1",2,EINVAL); read_expect("42\n");
    write_case("1\0x",3,EINVAL); read_expect("42\n");
    write_case("1\n2",3,EINVAL); read_expect("42\n");
    write_case("0",1,0); read_expect("0\n");
    write_case("100\n",4,0); read_expect("100\n");
    write_case("07",2,0); read_expect("7\n");
    puts("PASS: sysfs valid/invalid writes and readback");
}
