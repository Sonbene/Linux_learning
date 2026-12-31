#include <assert.h>
#include <stdio.h>
#include <string.h>
/* Synthetic inventory: not gpiolib or real voltage. */
struct line { const char *chip, *label, *name; unsigned offset; };
static int locate(const struct line *ls, unsigned n, const char *label,
                  const char *name, const struct line **out)
{
    *out=NULL;
    for (unsigned i=0;i<n;++i) {
        if (strcmp(ls[i].label,label) || strcmp(ls[i].name,name)) continue;
        if (*out) { *out=NULL; return -2; }
        *out=&ls[i];
    }
    return *out ? 0 : -1;
}
static unsigned logical(unsigned raw, unsigned active_low)
{
    assert(raw<=1 && active_low<=1);
    return raw ^ active_low;
}
int main(void)
{
    const struct line a[]={{"gpiochip0","panel","button",2},
                           {"gpiochip1","aux","button",0}};
    const struct line b[]={{"gpiochip0","aux","button",0},
                           {"gpiochip1","panel","button",2}};
    const struct line duplicate[]={{"gpiochip3","panel","button",2},
                                   {"gpiochip4","panel","button",1}};
    const struct line *m;
    assert(locate(a,2,"panel","button",&m)==0 &&
           m->offset==2 && !strcmp(m->chip,"gpiochip0"));
    assert(locate(b,2,"panel","button",&m)==0 &&
           m->offset==2 && !strcmp(m->chip,"gpiochip1"));
    assert(locate(b,2,"missing","button",&m)==-1 && !m);
    assert(locate(duplicate,2,"panel","button",&m)==-2 && !m);
    for(unsigned r=0;r<2;++r)
        for(unsigned p=0;p<2;++p)
            printf("raw=%u active_low=%u logical=%u\n",r,p,logical(r,p));
    assert(logical(0,1)==1 && logical(1,1)==0);
    puts("PASS: mapping reorder, absent/ambiguous and polarity model");
}
