/*
 * Optional QNX SDP 8.0 experiment for ReplyGap. One process, private channel.
 * The only "printer" is a counter. Emit a trace only on a complete experiment.
 * qcc -Vgcc_ntox86_64 -Wall -Wextra -O2 probe.c -o probe
 */
#include <sys/neutrino.h>
#include <sys/netmgr.h>
#include <errno.h>
#include <inttypes.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

enum { JOB = 17, LIMIT_US = 100000 };
static int coid, chid, ledger, managed, phase, before_commit;
static int has_receipt, prints;
struct request { int job, attempt; };
struct client { int attempt, error; };
struct record { uint64_t us; int attempt; const char *event; };
static struct record logbuf[32];
static size_t used;
static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;

static void fail(const char *why) {
    fprintf(stderr,"Incomplete experiment: %s\n",why);
    exit(2);
}
static void stamp(int a, const char *e) {
    struct timespec ts;
    if (pthread_mutex_lock(&gate)) fail("lock");
    if (clock_gettime(CLOCK_MONOTONIC,&ts)<0 || used>=32) fail("trace");
    logbuf[used].us=(uint64_t)ts.tv_sec*1000000u+(uint64_t)ts.tv_nsec/1000u;
    logbuf[used].attempt=a;
    logbuf[used++].event=e;
    if (pthread_mutex_unlock(&gate)) fail("unlock");
}
static void *client_main(void *arg) {
    struct client *c=arg;
    struct request req={JOB,c->attempt};
    uint64_t ns=(uint64_t)LIMIT_US*1000u;
    stamp(c->attempt,"SEND");
    if (TimerTimeout(CLOCK_MONOTONIC,_NTO_TIMEOUT_SEND|_NTO_TIMEOUT_REPLY,
                     NULL,&ns,NULL)<0) fail("client TimerTimeout");
    int status=MsgSend(coid,&req,sizeof(req),NULL,0);
    c->error=(status==-1)?errno:0;
    if (c->error && c->error!=ETIMEDOUT) fail("unexpected MsgSend failure");
    stamp(c->attempt,c->error?"ETIMEDOUT":"OK");
    return NULL;
}
static void guard_receive(void) {
    uint64_t ns=UINT64_C(3000000000);
    if (TimerTimeout(CLOCK_MONOTONIC,_NTO_TIMEOUT_RECEIVE,NULL,&ns,NULL)<0)
        fail("receive TimerTimeout");
}
static void commit(int attempt) {
    if (ledger && has_receipt) {stamp(attempt,"CACHED");return;}
    ++prints;
    has_receipt=1;
    stamp(attempt,"COMMIT");
}
static void reply(rcvid_t id, int a) {
    stamp(a,"REPLY");
    if (MsgReply(id,0,NULL,0)<0) fail("MsgReply");
}
static int attempt(int a) {
    struct client c={a,0};
    pthread_t sender;
    union {struct request req; struct _pulse pulse;} msg;
    if (pthread_create(&sender,NULL,client_main,&c)) fail("create");
    guard_receive();
    rcvid_t id=MsgReceive(chid,&msg,sizeof(msg),NULL);
    if (id<=0 || msg.req.job!=JOB || msg.req.attempt!=a) fail("receive request");
    stamp(a,"RECEIVE");
    int committed=(a==2 || !before_commit);
    if (committed) commit(a);
    if (a==2) {
        reply(id,a);
    } else if (managed) {
        struct _pulse p;
        struct _msg_info info;
        guard_receive();
        if (MsgReceivePulse(chid,&p,sizeof(p),NULL)<0 ||
            p.code!=_PULSE_CODE_UNBLOCK || (rcvid_t)p.value.sival_long!=id)
            fail("expected matching unblock pulse");
        stamp(a,"UNBLOCK");
        if (MsgInfo(id,&info)<0 || !(info.flags & _NTO_MI_UNBLOCK_REQ))
            fail("unblock no longer pending");
        stamp(a,"CHECK");
        if (phase && committed) reply(id,a);
        else {
            stamp(a,"ERROR");
            if (MsgError(id,-1)<0) fail("MsgError");
        }
    } else {
        /* The unflagged sender can time out without a response. Ensure
           the old request is drained before a fresh sender can exist. */
        if (pthread_join(sender,NULL) || c.error!=ETIMEDOUT) fail("expected timeout");
        if (MsgReply(id,0,NULL,0)!=-1 || errno!=ESRCH) fail("expected stale rcvid");
        stamp(a,"LATE_REPLY");
        return c.error;
    }
    if (pthread_join(sender,NULL)) fail("join");
    if (c.error != ((a==1 && !(phase && committed)) ? ETIMEDOUT : 0))
        fail("unexpected return or second timeout");
    return c.error;
}
int main(int argc,char **argv) {
    if (argc<2 || argc>3) fail("usage: probe plain|blind|phase|ledger [before]");
    ledger=!strcmp(argv[1],"ledger");
    phase=!strcmp(argv[1],"phase");
    managed=phase || !strcmp(argv[1],"blind");
    if (!ledger && !managed && strcmp(argv[1],"plain")) fail("unknown policy");
    before_commit=argc==3;
    if (before_commit && (!managed || strcmp(argv[2],"before"))) fail("use before only with blind or phase");
    chid=ChannelCreate(_NTO_CHF_PRIVATE | (managed?_NTO_CHF_UNBLOCK:0));
    if (chid<0) fail("ChannelCreate");
    coid=ConnectAttach(ND_LOCAL_NODE,0,chid,_NTO_SIDE_CHANNEL,0);
    if (coid<0) fail("ConnectAttach");
    if (attempt(1)==ETIMEDOUT) (void)attempt(2);
    if (ConnectDetach(coid)<0 || ChannelDestroy(chid)<0) fail("teardown");
    printf("RG1\tprobe\t%s\t%d\n",argv[1],LIMIT_US);
    for (size_t i=0;i<used;++i)
        printf("%" PRIu64 "\tP17\t%d\t%s\n",logbuf[i].us-logbuf[0].us,
               logbuf[i].attempt,logbuf[i].event);
    fprintf(stderr,"counter = %d\n",prints);
    return 0;
}

