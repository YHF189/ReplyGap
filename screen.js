/* The same drawing functions power the lab and its deterministic film strip. */
(function(root,make){
  if(typeof module!=='undefined'&&module.exports)module.exports=make(require('./core.js'));
  else root.LabScreen=make(root.ReplyGap);
})(globalThis,function (rg) {
  'use strict';
  const W=1600,H=780;
  const ink='#122e36',teal='#006f65',light='#d9f1e7',orange='#d94624',amber='#ffc352',
        pale='#ffe2d7',muted='#4c686c',quiet='#879d9e',line='#ccdad5',paper='#f5f6f0',
        white='#ffffff',navy='#0e3037';
  const tabs=['Twin logs','Policy lab','Coverage','Trace check'];
  const facts={
    SEND:['MsgSend','Arm SEND + REPLY and send P17.'],
    RECEIVE:['MsgReceive','The sender is now REPLY-blocked.'],
    COMMIT:['Counter +1','This effect cannot be undone.'],
    EXPIRE_SEND:['SEND expires','The request never reached the server.'],
    EXPIRE_REPLY:['REPLY expires','The server already has the work.'],
    UNBLOCK:['_PULSE_CODE_UNBLOCK','The sender still waits for a response.'],
    CHECK:['MsgInfo','Check _NTO_MI_UNBLOCK_REQ.'],
    STALE:['Stale pulse','A normal reply already won. Ignore it.'],
    ERROR:['MsgError(rcvid, -1)','Return the stored timeout error.'],
    ETIMEDOUT:['ETIMEDOUT','The client schedules one retry.'],
    LATE_REPLY:['Late MsgReply','The original sender has left.'],
    REPLY:['MsgReply','Return the completed result.'],
    OK:['OK','The client sees success.'],
    CACHED:['Receipt hit','P17 exists. Return its receipt.']
  };
  const desc=[
    ['Automatic timeout','A return does not stop accepted work.'],
    ['Abort on every checked pulse','A completed effect can be reported as a timeout.'],
    ['Check the commit first','Cancel pending work. Acknowledge a finished job.'],
    ['Keep a receipt for P17','On retry, read the recorded result. Skip the effect.']
  ];
  function state(plan=rg.defaults) {
    const rows=rg.compare(plan);
    const fallback={receive:1,work:1,ack:1,pulse:1};
    const example=rows[0].twin?.[1] || rows[0].firstFailure || rg.explore('plain',plan,fallback)[0];
    return {page:0,rows,plan,example,index:0,tuple:example.tuple,branch:0,at:Infinity,trace:null,selected:null};
  }
  function selected(s) {
    const paths=rg.explore(rg.policies[s.index],s.plan,s.tuple);
    return {path:paths[Math.min(s.branch,paths.length-1)],count:paths.length};
  }
  function draw(c,s) {
    function box(x,y,w,h,fill,r=0,stroke=null) {
      c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();
      if(stroke){c.strokeStyle=stroke;c.lineWidth=1.6;c.stroke();}
    }
    function rule(x,y,x2,y2,color=line,width=2) {
      c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.strokeStyle=color;c.lineWidth=width;c.stroke();
    }
    function text(t,x,y,sz=24,color=ink,weight=400,align='left',max=1500,mono=false) {
      c.fillStyle=color;c.textBaseline='middle';c.textAlign=align;
      c.font=weight+' '+sz+'px '+(mono?'Consolas, monospace':'"Segoe UI", Arial, sans-serif');
      c.fillText(String(t),x,y,max);
    }
    function mono(t,x,y,sz=20,color=muted,align='left',max=1500) {
      text(t,x,y,sz,color,700,align,max,true);
    }
    function tag(t,x,y,w,bg,fg) {box(x,y,w,38,bg,8);mono(t,x+w/2,y+19,20,fg,'center',w-15);}
    function title(t,sub) {
      text(t,48,131,46,ink,700,'left',1400);
      text(sub,50,183,25,muted,400,'left',1495);
    }
    function receipt(x,y,n,job='P17') {
      if(n===0) {
        c.setLineDash([6,6]);box(x,y,168,126,paper,8,line);c.setLineDash([]);
        mono('EMPTY',x+84,y+63,19,muted,'center');return;
      }
      for(let i=0;i<n;i++){
        const dx=x+(i*30),dy=y-i*27;
        box(dx+4,dy+5,166,129,'#00000013',5);box(dx,dy,166,129,white,5,ink);
        box(dx,dy,166,32,i?orange:teal,4);
        mono('PARCEL '+job,dx+10,dy+17,17,white,'left',115);
        mono('#'+(i+1),dx+156,dy+17,16,white,'right');
        for(let k=0;k<38;k++)box(dx+12+k*3.8,dy+45,[1.3,3,1.5,2.8,2.2,1.2,1.1][k%7],38,ink);
        rule(dx+12,dy+95,dx+154,dy+95);
        mono('SORT   04 / 07',dx+12,dy+111,17,ink);
      }
    }
    function nav() {
      box(0,0,W,H,paper);box(0,0,W,83,navy);
      for(const [i,col] of [white,'#6ee3c7',amber].entries())box(48+i*13,24+(i===1?0:7),8,i===1?39:26,col,3);
      text('ReplyGap',100,41,35,white,700);rule(299,26,299,58,'#426068');
      mono('QNX 8.0  /  HOST TOOL',326,43,21,'#a6cbc6');
      tabs.forEach((t,i)=>{
        const x=706+211*i;
        text(t,x+103,41,24,i===s.page?white:'#abc7c5',i===s.page?700:400,'center');
        if(s.page===i)box(x+19,77,168,6,'#70e2c4',3);
      });
    }
    function twins(){
      const pair=s.rows[0].twin;
      if(!pair) {
        title('No conflicting pair in this grid.','Widen the timing bounds or reset to the parcel preset.');
        box(48,240,1504,462,white,16,line);
        text('No two runs share a client log with different print counts.',800,429,38,teal,700,'center');
        text('This result only covers the current grid.',800,493,27,muted,400,'center');
        return;
      }
      const end=pair[0].client.at(-1)[0],at=Math.min(end,s.at);
      title('One parcel. How many labels?','Two runs share the entire client log. The server histories tell different stories.');
      tag('MODEL  /  '+String(Math.floor(at)).padStart(2,'0')+' TICKS',1273,115,277,light,teal);
      box(48,224,1504,97,navy,16);
      mono('CLIENT',76,256,19,'#a5cbc5');text('P17',76,290,28,white,700);
      const xs=[273,610,980,1325];
      for (let k=0;k<3;k++)rule(xs[k]+26,272,xs[k+1]-24,272,'#527079',2);
      pair[0].client.forEach(([time,ev,att],i)=>{
        const x=xs[i],active=at>=time,clr=ev==='ETIMEDOUT'?amber:'#83eacd';
        box(x-20,239,205,69,navy);
        mono('t + '+time,x-4,254,19,active?'#b7d0cd':'#7d9798');
        text(ev==='SEND'?(att===1?'MsgSend':'Retry P17'):ev,x-4,286,26,active?clr:'#6a8788',700);
      });
      pair.forEach((path,i)=>{
        const x=48+764*i,evs=path.events.filter(e=>e.tick<=at),n=evs.filter(e=>e.event==='COMMIT').length;
        const risk=n===2, fg=risk?orange:teal;
        box(x,345,740,346,white,16,line);
        tag(i?'B':'A',x+27,369,48,i?pale:light,i?orange:teal);
        text('Timeout in '+path.stage,x+92,388,30,ink,700);
        rule(x+28,426,x+712,426);
        const actions=path.events.filter(e=>['RECEIVE','EXPIRE_SEND','EXPIRE_REPLY','COMMIT','LATE_REPLY'].includes(e.event));
        const labels={RECEIVE:'Server accepts',EXPIRE_SEND:'Never received',EXPIRE_REPLY:'Client leaves',COMMIT:'Print label',LATE_REPLY:'Reply too late'};
        let row=0;
        for(const e of actions) {
          if(e.attempt===2 && e.event==='RECEIVE')continue;
          const y=461+row++*45,ok=at>=e.tick;
          mono('t + '+String(e.tick).padStart(2,'0'),x+32,y,20,ok?muted:quiet);
          text(labels[e.event]+(e.attempt===2?' on retry':''),x+128,y,24,
              ok?(e.event==='COMMIT'?fg:ink):'#98aaa9',ok?600:400,'left',331);
        }
        receipt(x+488,489,n);
        text(n+' '+(n===1?'label':'labels'),x+583,654,28,fg,700,'center');
      });
      mono('SAME OBSERVATIONS',54,736,20,teal);
      text('The return code alone cannot tell you whether to print again.',293,734,26,ink,600);
    }
    function lab(){
      const {path:x,count}=selected(s),t=s.tuple,p=s.index;
      title('Replay the same job under a different policy.',desc[p][1]);
      for(let i=0;i<4;i++) {
        const left=48+i*379;
        box(left,221,366,61,i===p?navy:white,10,i===p?null:line);
        mono('0'+(i+1),left+24,252,20,i===p?'#75e2c8':muted);
        text(rg.names[rg.policies[i]],left+71,251,25,i===p?white:ink,600);
      }
      const at=Math.min(x.events.length-1,s.at);
      const event=x.events[at],shown=x.events.slice(0,at+1),n=shown.filter(e=>e.event==='COMMIT').length;
      box(48,304,922,410,white,16,line);
      mono('TICK',78,337);mono('TRY',180,337);mono('EVENT',254,337);mono('MEANING',550,337);
      rule(76,363,945,363);
      const start=Math.max(0,Math.min(at-3,x.events.length-7));
      x.events.slice(start,start+7).forEach((e,j)=>{
        const y=390+j*46,active=j+start===at,dim=j+start>at;
        const fg=dim?quiet:active?teal:ink;
        if(active)box(62,y-21,895,42,light,6);
        mono('+'+e.tick,78,y,21,fg);mono('0'+e.attempt,185,y,21,fg);
        mono(facts[e.event][0],254,y,22,fg,'left',278);
        text(facts[e.event][1],550,y,21,fg,active?600:400,'left',386);
      });
      box(992,304,560,410,navy,16);
      mono(desc[p][0].toUpperCase(),1020,343,22,'#81decb','left',498);
      const first=shown.find(e=>e.event==='OK'||e.event==='ETIMEDOUT');
      text(first?first.event:'Waiting',1020,401,42,white,700);
      text('First return   '+(first?'t + '+first.tick:'pending')+'     /     Timer   '+s.plan.deadline,1022,453,24,'#bdd5d2');
      rule(1020,487,1520,487,'#44626a');
      receipt(1020,544,n);
      text(n+' '+(n===1?'label':'labels'),1260,559,39,n===2?'#ff9778':'#80e6c7',700);
      mono(first?'OVER  +'+x.late+' TICKS':'TICK  '+event.tick,1261,617,22,amber);
      text('Event '+(at+1)+' / '+x.events.length,1261,660,22,white);
      mono('MODEL     R '+t.receive+'   W '+t.work+'   A '+t.ack+'   P '+t.pulse+
           '      /      TIMER '+s.plan.deadline+'      /      TIE ORDER '+(s.branch+1)+' OF '+count,53,749);
    }
    function grid(){
      const z=s.rows[s.index],q=s.plan;
      title('Which policies survive the timing grid?',z.tuples.toLocaleString('en-US')+
        ' input tuples per policy. A tuple fails if any legal event order in this model prints twice.');
      box(48,224,820,487,white,14,line);
      mono('POLICY',78,263);mono('UNSAFE',478,263,20,muted,'right');mono('LATE',637,263,20,muted,'right');
      mono('MAX OVER',833,263,20,muted,'right');
      s.rows.forEach((r,i)=>{
        const y=329+81*i,picked=i===s.index;
        if(picked)box(60,y-37,796,74,navy,9);
        const fg=picked?white:ink;
        text(rg.names[r.policy],79,y,26,fg,600);
        text(r.failed,477,y,32,r.failed?(picked?'#ff9877':orange):(picked?'#82e5cc':teal),700,'right');
        text(r.lateTuples,636,y,29,fg,600,'right');
        text('+'+r.overshoot+' ticks',833,y,27,fg,600,'right');
      });
      rule(75,622,838,622);text('Late counts first returns past the requested timer.',78,657,23,muted);
      mono(z.paths+' PATHS    /    '+z.mixed+' TIE-SENSITIVE TUPLES',78,689,18,teal);
      box(890,224,662,487,white,14,line);
      text('Duplicate labels',920,261,27,ink,700);
      mono('WORK  /  RECEIVE',1520,262,19,muted,'right');
      const cw=550/q.receive,ch=300/q.work;
      for(let k=0;k<q.receive;k++)mono(k+1,958+cw*(k+.5),314,20,muted,'center');
      z.heat.forEach((row,j)=>{
        mono(j+1,921,338+ch*(j+.5),20,muted);
        row.forEach((a,i)=>{
          const b=a.unsafe/a.total;
          const color=b===0?light:b<.35?'#ffe4cb':b<.7?'#ffaa75':'#d94724';
          box(958+cw*i,338+ch*j,cw-4,ch-4,color,5,
            (s.selected?.[0]===i && s.selected?.[1]===j)?navy:null);
          text(a.unsafe,957+cw*(i+.5),336+ch*(j+.5),Math.min(ch*.64,22),b>=.7?white:ink,600,'center');
        });
      });
      const sel=s.selected, cell=sel&&z.heat[sel[1]][sel[0]];
      text(cell?'R '+(sel[0]+1)+' / W '+(sel[1]+1)+'      '+cell.unsafe+' unsafe, '+cell.late+' late of '+cell.total:
        'Each cell counts unsafe combinations out of '+(q.pulse*q.ack)+'.',920,674,23,muted,400,'left',615);
      mono('BOUNDED MODEL',49,745,20,teal);
      text('Counts describe this grid only. They do not estimate field failure rates.',255,745,24,ink,500);
    }
    function inspect(){
      const x=s.trace;
      title('What does the instrumented log prove?',x?
        'One serialized job. The checker validates event order, terminal responses and the number of effects.':
        'Load an RG1 trace from the optional probe, or open the included synthetic fixture.');
      if(!x){box(48,236,1504,475,white,16,line);text('No trace loaded',800,468,36,ink,600,'center');return;}
      const at=Math.min(x.events.length-1,s.at),ev=x.events[at];
      const start=Math.max(0,Math.min(at-4,x.events.length-9));
      box(48,227,851,485,white,16,line);
      mono('TIME (us)',78,264);mono('JOB',261,264);mono('TRY',420,264);mono('EVENT',552,264);
      rule(76,290,867,290);
      x.events.slice(start,start+9).forEach((e,i)=>{
        const y=319+i*44,active=i+start===at;
        if(active)box(62,y-20,820,40,light,6);
        mono(e.tick,78,y,22,muted);mono(x.job,261,y,22,ink,'left',136);mono(e.attempt,420,y,22,muted);
        mono(e.event,552,y,23,e.event==='COMMIT'?orange:active?teal:ink);
      });
      box(920,227,632,485,navy,16);
      mono(x.origin==='fixture'?'SYNTHETIC FIXTURE':'PROBE LOG  /  USER SUPPLIED',952,269,21,amber);
      text(x.pass?'One effect':'Duplicate effect',952,330,43,x.pass?'#83ead4':'#ff9975',700);
      text(rg.names[x.policy],952,390,27,white,600);
      text(x.prints+' commits     /     '+x.events.length+' events',952,435,24,'#b5d1ce');
      rule(952,476,1518,476,'#507075');
      mono('FIRST CALL',953,520,20,'#83ead4');mono('OVER TIMER',1253,520,20,'#83ead4');
      text(x.firstUs+' us',952,567,32,white,700,'left',260);text('+'+x.overUs+' us',1253,567,32,white,700,'left',255);
      mono(ev.event,952,627,20,amber);
      text(facts[ev.event][1],952,666,23,white,400,'left',555);
      mono('LOCAL FILE   /   RG1',49,746,20,teal);
      text('A trace checks one run. Use the timing grid to explore other orders.',326,744,25,ink,500);
    }
    nav();[twins,lab,grid,inspect][s.page]();
  }
  return {draw,state,selected,tabs,W,H,facts};
});
