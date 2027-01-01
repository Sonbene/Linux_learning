#include <assert.h>
#include <pthread.h>
#include <stdio.h>

static pthread_mutex_t lock=PTHREAD_MUTEX_INITIALIZER;
static unsigned total;
static void *run(void *unused)
{
    (void)unused;
    for (unsigned i=0;i<1000;++i) {
        assert(pthread_mutex_lock(&lock)==0);
        ++total;
        assert(pthread_mutex_unlock(&lock)==0);
    }
    return NULL;
}
int main(void)
{
    pthread_t a,b;
    assert(pthread_create(&a,NULL,run,NULL)==0);
    assert(pthread_create(&b,NULL,run,NULL)==0);
    assert(pthread_join(a,NULL)==0);
    assert(pthread_join(b,NULL)==0);
    assert(total==2000);
    assert(pthread_mutex_destroy(&lock)==0);
    puts("PASS: synchronized 2000 increments");
}
