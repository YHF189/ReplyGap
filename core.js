/* ReplyGap. Shared by the offline lab and the command line. */
(function (root, make) {
  const api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ReplyGap = api;
})(globalThis, function () {
  'use strict';
  const defaults = Object.freeze({deadline:6, receive:8, work:6, ack:5, pulse:3, retryAt:24});
  const names = {plain:'Plain channel', blind:'Blind abort', phase:'Commit-aware', ledger:'Receipt ledger'};
  const policies = Object.keys(names);
  function must(ok, why) { if (!ok) throw new Error(why); }
  function config(input=defaults) {
    must(input && typeof input==='object' && !Array.isArray(input),'Expected a JSON plan');
    for (const key of Object.keys(input)) must(Object.hasOwn(defaults,key),'Unknown field: '+key);
    const q={...defaults,...input};
    for (const [key,x] of Object.entries(q)) {
      const lo=key==='deadline'?4:1, hi=key==='retryAt'?100:key==='pulse'?6:12;
      must(Number.isInteger(x) && x>=lo && x<=hi, key+' must be an integer in '+lo+'..'+hi);
    }
    must(q.retryAt>Math.max(q.receive+q.work+q.ack,q.deadline+q.pulse),
      'retryAt must be past both the latest first reply and the latest pulse service');
    return q;
  }

  // One serialized owner. At equal ticks, every pending event gets a turn
  // as the first event. A detached worker can still perform the effect.
  function explore(policy, plan, tuple) {
    const q=config(plan);
    must(policies.includes(policy),'Unknown policy');
    for (const k of ['receive','work','ack','pulse'])
      must(Number.isInteger(tuple[k]) && tuple[k]>0 && tuple[k]<=q[k],'Outside plan: '+k);
    const {receive:r,work:w,ack:a,pulse:p}=tuple;
    const managed=policy==='blind'||policy==='phase';
    const out=[], d=q.deadline, retry=q.retryAt;
    const start={tick:0,event:'SEND',attempt:1};
    function finish(s) {
      const events=s.events.slice();
      let prints=s.done ? 1 : 0;
      if (s.result==='ETIMEDOUT') {
        const hit=s.done && policy==='ledger';
        for (const [delta,event] of [[0,'SEND'],[1,'RECEIVE'],[2,hit?'CACHED':'COMMIT'],[3,'REPLY'],[3,'OK']])
          events.push({tick:retry+delta,event,attempt:2});
        if (!hit) prints++;
      }
      const client=events.filter(e=>['SEND','ETIMEDOUT','OK'].includes(e.event))
                         .map(e=>[e.tick,e.event,e.attempt]);
      const log=JSON.stringify(client);
      out.push({policy,tuple:{...tuple},prints,client,log,events,first:s.ret,
        late:Math.max(0,s.ret-d),result:s.result,stage:s.expired||null});
    }
    function advance(s) {
      if (!s.pending.length) {finish(s);return;}
      const t=Math.min(...s.pending.map(x=>x.t));
      for (const item of s.pending) {
        if (item.t!==t) continue;
        const n={...s,events:s.events.slice(),pending:s.pending.filter(x=>x!==item)};
        const emit=event=>n.events.push({tick:t,event,attempt:1});
        const add=(t,kind)=>n.pending.push({t,kind});
        function release(status) {
          must(!n.result,'Double terminal response');
          emit(status); n.result=status;n.ret=t;
        }
        switch(item.kind) {
          case 'receive':
            emit('RECEIVE'); n.accepted=true; add(t+w,'commit'); break;
          case 'commit':
            emit('COMMIT');n.done=true;add(t+a,'reply');break;
          case 'reply':
            if (n.result) emit('LATE_REPLY');
            else {emit('REPLY');release('OK');}
            n.pending=n.pending.filter(x=>x.kind==='pulse');break;
          case 'timeout':
            n.expired=n.accepted?'REPLY':'SEND';
            emit('EXPIRE_'+n.expired);
            if (!n.accepted) {
              n.pending=[]; release('ETIMEDOUT');
            } else if (!managed) release('ETIMEDOUT');
            else {emit('UNBLOCK');add(t+p,'pulse');}
            break;
          case 'pulse':
            if (n.result) {emit('STALE');break;}
            emit('CHECK');
            // The owner serializes the pending-bit check with commit and reply.
            if (n.done && policy==='phase') {emit('REPLY');release('OK');}
            else {emit('ERROR');release('ETIMEDOUT');}
            n.pending=[];break;
        }
        advance(n);
      }
    }
    advance({pending:[{t:r,kind:'receive'},{t:d,kind:'timeout'}],events:[start]});
    return out;
  }

  function* grid(q) {
    for(let receive=1; receive<=q.receive; ++receive)
      for(let work=1; work<=q.work; ++work)
        for(let ack=1; ack<=q.ack; ++ack)
          for(let pulse=1; pulse<=q.pulse; ++pulse) yield {receive,work,ack,pulse};
  }
  function sweep(policy,plan=defaults) {
    const q=config(plan), buckets=new Map();
    const z={policy,plan:q,tuples:0,paths:0,failed:0,overshoot:0,lateTuples:0,retryTuples:0,
      mixed:0,firstFailure:null,twin:null,ambiguousLogs:0,heat:[]};
    for(let i=0;i<q.work;i++)
      z.heat.push(Array.from({length:q.receive},()=>({total:0,unsafe:0,late:0})));
    let best=Infinity;
    for (const tuple of grid(q)) {
      const paths=explore(policy,q,tuple);
      const cell=z.heat[tuple.work-1][tuple.receive-1];
      const fail=paths.some(x=>x.prints!==1),late=paths.some(x=>x.late>0);
      z.tuples++;z.paths+=paths.length;z.failed+=+fail;z.lateTuples+=+late;
      z.retryTuples+=+paths.some(x=>x.result==='ETIMEDOUT');
      z.mixed+=+(fail && paths.some(x=>x.prints===1));
      cell.total++;cell.unsafe+=+fail;cell.late+=+late;
      for(const path of paths) {
        z.overshoot=Math.max(z.overshoot,path.late);
        if(path.prints!==1 && !z.firstFailure)z.firstFailure=path;
        const b=buckets.get(path.log)||{};
        // Prefer an interior, pre-timeout commit and a well-separated reply.
        const edge=Math.abs(q.deadline-tuple.receive);
        const before=q.deadline-tuple.receive-tuple.work;
        const score=path.prints===1 ? (path.stage==='SEND' ? Math.abs(edge-1) : 10)
          : Math.abs(before-2)+Math.abs(tuple.ack-before-2)+(before<=0?10:0);
        if(!b[path.prints] || b[path.prints].score>score)
          b[path.prints]={score,path};
        buckets.set(path.log,b);
      }
    }
    for(const b of buckets.values()) if(b[1] && b[2]) {
      z.ambiguousLogs++;
      if(b[1].score+b[2].score<best) {
        z.twin=[b[1].path,b[2].path]; best=b[1].score+b[2].score;
      }
    }
    return z;
  }
  function compare(plan=defaults) {return policies.map(p=>sweep(p,plan));}
  // Collapse the event tree to interval intersections for the timer sweep.
  // A single endpoint is enough when an equal-tick order exposes a duplicate.
  function scan(plan=defaults) {
    const q=config(plan), rows=[];
    for(let d=4;d<=12;d++){
      if(d+q.pulse>=q.retryAt)continue;
      let plain=0,blind=0,total=0;
      for(const {receive:r,work:w,ack:a,pulse:p} of grid(q)){
        total++;
        if(r<=d && d<=r+w+a)plain++;
        if(r<=d && r+w<=d+p && d+p<=r+w+a)blind++;
      }
      rows.push({deadline:d,plain,blind,total});
    }
    return rows;
  }
  function certificate(plan=defaults) {
    const q=config(plan), rows=compare(q);
    return {format:'replygap/1',source:'bounded model',plan:q,
      results:rows.map(({heat,...data})=>data)};
  }
  function verify(cert) {
    must(cert && cert.format==='replygap/1','Unknown certificate version');
    must(JSON.stringify(cert)===JSON.stringify(certificate(cert.plan)),
      'Recomputed certificate differs. Use the unmodified canonical field order.');
    return true;
  }

  // Probe contract: a serialized event log, in monotonic microseconds.
  // A trace uses one stable job key across attempts. This is a conformance
  // check of the instrumentation contract, not an inference about lost events.
  function trace(text) {
    must(typeof text==='string' && text.length<=1000000,'Expected at most 1 MB of trace text');
    const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    const header=lines.shift().split(/\s+/);
    const [version,origin,policy,limit]=header,deadline=Number(limit);
    must(header.length===4 && version==='RG1' && ['fixture','probe'].includes(origin)
      && policies.includes(policy) && Number.isSafeInteger(deadline) && deadline>0,'Bad RG1 header');
    const managed=policy==='phase'||policy==='blind', events=[];
    let prev=-1,key,prints=0,first,second,stale=false;
    for (const [i,line] of lines.entries()) {
      const fail=reason=>{throw new Error('Line '+(i+2)+': '+reason);};
      const parts=line.split(/\s+/),[ts,job,attempt,event]=parts,t=Number(ts);
      if(parts.length!==4 || !/^\d+$/.test(ts) || !Number.isSafeInteger(t) || t<prev)
        fail('Expected monotonic integer microseconds and four columns');
      if(!/^[a-zA-Z0-9_.-]{1,32}$/.test(job) || (key && job!==key))fail('Job key changed');
      if(!['1','2'].includes(attempt))fail('Expected attempt 1 or 2');
      key=job;prev=t;
      if(event==='SEND') {
        if(attempt==='1') {
          if(first)fail('Repeated send');
          first={sent:t};
        } else {
          if(!first || first.status!=='ETIMEDOUT' || second)fail('Retry requires one timed-out attempt');
          second={sent:t};
        }
      }
      const s=attempt==='1'?first:second;
      if(!s)fail('Event before SEND');
      if(s.status && !(s.status==='ETIMEDOUT' && !managed && s.received &&
         ['COMMIT','CACHED','LATE_REPLY'].includes(event)))fail('Event after terminal status');
      if(s.closed && !['OK','ETIMEDOUT'].includes(event))fail('Server already closed request');
      switch(event) {
        case 'SEND': break;
        case 'RECEIVE':
          if(s.received || (attempt==='2' && first.received && !first.closed))fail('Bad serialized receive');
          s.received=true; break;
        case 'COMMIT':case 'CACHED':
          if(!s.received || s.effect || s.checked)fail('Effect outside live request');
          if(event==='CACHED' && (policy!=='ledger'||!prints))fail('No stored receipt');
          s.effect=event;if(event==='COMMIT') prints++;break;
        case 'UNBLOCK':
          if(!managed || !s.received || s.unblock)fail('Unexpected unblock pulse');
          if(t-s.sent<deadline)fail('Pulse before armed timeout');
          s.unblock=true;break;
        case 'CHECK':
          if(!s.unblock || s.checked)fail('Expected one pending-bit check after UNBLOCK');
          s.checked=true;break;
        case 'ERROR':
          if(!s.checked || (policy==='phase' && s.effect))fail('Invalid cancellation');
          s.closed=event;break;
        case 'REPLY':
          if(!s.effect || (s.checked && policy==='blind'))fail('Invalid success reply');
          s.closed=event;break;
        case 'LATE_REPLY':
          if(managed || !s.effect || s.status!=='ETIMEDOUT')fail('Invalid late reply');
          s.closed=event;break;
        case 'OK':
          if(s.closed!=='REPLY')fail('Missing MsgReply');
          s.status=event;s.end=t;break;
        case 'ETIMEDOUT':
          if(t-s.sent<deadline)fail('Return before armed timeout');
          if((managed && s.received && s.closed!=='ERROR') || s.closed==='REPLY')
            fail('Received request cannot time out this way');
          s.status=event;s.end=t;break;
        default:fail('Unknown event '+event);
      }
      if(event==='LATE_REPLY')stale=true;
      events.push({tick:t,event,attempt:Number(attempt)});
    }
    must(first?.status && (!first.received||first.closed) &&
      (first.status==='OK'||second?.status==='OK'),'Incomplete trace or missing successful retry');
    return {origin,policy,job:key,prints,pass:prints===1,stale,deadline,events,
      firstUs:first.end-first.sent,overUs:Math.max(0,first.end-first.sent-deadline)};
  }
  return {defaults,names,policies,config,grid,explore,sweep,compare,scan,certificate,verify,trace};
});
