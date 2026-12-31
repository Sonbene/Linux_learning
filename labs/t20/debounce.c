#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define WINDOW UINT64_C(20000000)
struct state {
    uint64_t last_seq, last_time, since;
    unsigned stable, candidate;
    unsigned presses, releases;
    bool ended;
};
static bool number(char **p, uint64_t *out, char delimiter)
{
    if (**p < '0' || **p > '9') return false;
    errno=0;
    char *end;
    uintmax_t v=strtoumax(*p,&end,10);
    if (errno || v>UINT64_MAX || *end!=delimiter) return false;
    *out=(uint64_t)v;
    *p=delimiter ? end+1 : end;
    return true;
}
static void settle(struct state *s, uint64_t now, FILE *out)
{
    if (s->candidate!=s->stable && now-s->since>=WINDOW) {
        s->stable=s->candidate;
        fprintf(out,"%s,%" PRIu64 "\n",s->stable?"press":"release",s->since+WINDOW);
        if (s->stable) ++s->presses; else ++s->releases;
    }
}
static bool feed(struct state *s,char *line,FILE *out)
{
    uint64_t seq,t,level;
    if (s->ended) return false;
    if (!strncmp(line,"end,",4)) {
        line+=4;
        if (!number(&line,&t,0) || t<s->last_time) return false;
        settle(s,t,out);
        s->ended=true;
        return true;
    }
    if (!number(&line,&seq,',') || !number(&line,&t,',') ||
        !number(&line,&level,0) || level>1 ||
        s->last_seq==UINT64_MAX || seq!=s->last_seq+1 ||
        t<s->last_time || level==s->candidate) return false;
    settle(s,t,out);
    s->last_seq=seq; s->last_time=t; s->since=t;
    s->candidate=(unsigned)level;
    return true;
}
int main(void)
{
    struct state s={0};
    char *line=NULL;
    size_t cap=0;
    ssize_t n;
    FILE *pending=tmpfile();
    if (!pending) { perror("tmpfile"); return 2; }
    unsigned long row=0;
    while ((n=getline(&line,&cap,stdin))>=0) {
        ++row;
        if (n && line[n-1]=='\n') line[--n]=0;
        if (memchr(line,0,(size_t)n) || !feed(&s,line,pending)) {
            fprintf(stderr,"invalid trace at row %lu\n",row);
            free(line); fclose(pending); return 1;
        }
    }
    free(line);
    if (ferror(stdin) || !s.ended || ferror(pending) || fflush(pending) ||
        fseek(pending,0,SEEK_SET)) {
        fputs("incomplete trace or I/O error\n",stderr);
        fclose(pending); return 1;
    }
    int c;
    while ((c=fgetc(pending))!=EOF)
        if (putchar(c)==EOF) { fclose(pending); return 2; }
    if (ferror(pending) || fclose(pending) || fflush(stdout)) return 2;
    fprintf(stderr,"press=%u release=%u\n",s.presses,s.releases);
}
