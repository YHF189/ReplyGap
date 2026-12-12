'use strict';
(()=>{
  const $=id=>document.getElementById(id), screen=$('screen'), ctx=screen.getContext('2d');
  const view=window.LabScreen,rg=window.ReplyGap;
  let s=view.state(),timer=0;
  const fixture='RG1 fixture plain 6000\n0 P17 1 SEND\n1000 P17 1 RECEIVE\n4000 P17 1 COMMIT\n6000 P17 1 ETIMEDOUT\n8000 P17 1 LATE_REPLY\n24000 P17 2 SEND\n25000 P17 2 RECEIVE\n26000 P17 2 COMMIT\n27000 P17 2 REPLY\n27000 P17 2 OK';
  const fields=['receive','work','ack','pulse'];
  const notes=[
    'Replay the log, then inspect run B. The labels represent counter increments in a bounded model.',
    'Switch policies or adjust one delay. A tie can change the result. Pick a tie order to inspect both paths.',
    'Select a policy, then a heatmap cell to find a failing order, if one exists. Columns show receive delay and rows show work.',
    'The sample is synthetic. Select a local RG1 file to inspect one instrumented run. The verdict covers the entire log.'
  ];
  function stop(){clearInterval(timer);timer=0;}
  function maxStep(){
    return [s.rows[0].twin?s.plan.retryAt+3:0,view.selected(s).path.events.length-1,
      0,s.trace?s.trace.events.length-1:0][s.page];
  }
  function options(id,count,v){
    const el=$(id);
    if(el.options.length!==count)el.replaceChildren(...Array.from({length:count},(_,i)=>new Option(String(i+1),String(i+1))));
    el.value=String(v);
  }
  function paint() {
    const last=maxStep(),player=last>0;
    s.at=Math.min(last,s.at);
    view.draw(ctx,s);
    for (const b of document.querySelectorAll('nav button'))b.setAttribute('aria-pressed',Number(b.dataset.page)===s.page);
    for(const id of ['play','back','next','time','step'])$(id).hidden=!player;
    $('time').max=last;$('time').value=s.at;$('back').disabled=s.at===0;$('next').disabled=s.at===last;
    $('step').textContent=s.page===0?'Tick '+s.at+' / '+last:'Event '+(s.at+1)+' / '+(last+1);
    $('play').textContent=timer?'Pause':s.at===last?'Replay':'Play';
    $('action').textContent=[s.rows[0].twin?'Inspect run B →':'Policy lab →','Compare grid →',s.selected?'Replay cell →':'Replay top left →','Twin logs →'][s.page];
    $('policy').hidden=s.page===0||s.page===3;$('policy').selectedIndex=s.index;
    $('context').textContent=s.page===0&&!s.rows[0].twin?'No conflicting pair in this grid. Try the Policy lab or reset to the initial model.':notes[s.page];
    $('sweep').hidden=s.page!==2;
    $('tune').hidden=s.page!==1;$('import').hidden=s.page!==3;
    for(const k of fields)options(k,s.plan[k],s.tuple[k]);
    options('branch',view.selected(s).count,s.branch+1);
    const summary=s.rows.map(z=>rg.names[z.policy]+': '+z.failed+'/'+z.tuples+
      ' unsafe, '+z.lateTuples+' late. Maximum overshoot '+z.overshoot+' ticks.').join('\n');
    const paths=s.page===0?(s.rows[0].twin||[]):s.page===1?[view.selected(s).path]:
      s.page===3&&s.trace?[s.trace]:[];
    $('results').textContent=summary+'\n'+paths.map(x=>'\n'+rg.names[x.policy]+' / '+x.prints+
      ' effect(s)'+(x.origin?' / '+x.origin+' (us)':' (ticks)')+'\n'+
      x.events.map(e=>[e.tick,e.attempt,e.event].join('\t')).join('\n')).join('\n');
  }
  function move(page,at=Infinity){
    stop();s.page=page;s.at=at;$('error').textContent='';paint();
  }
  function choose(i){s.index=i;s.branch=0;s.selected=null;move(s.page);}
  function load(plan){
    const trace=s.trace;
    s=view.state(plan);s.trace=trace;
    $('bars').replaceChildren(...rg.scan(plan).map(x=>{
      const b=document.createElement('button'),bar=document.createElement('i'),small=document.createElement('small');
      b.setAttribute('aria-pressed',x.deadline===plan.deadline);
      b.setAttribute('aria-label','Timer '+x.deadline+', '+x.plain+' unsafe of '+x.total);
      bar.style.width=100*x.plain/x.total+'%';small.textContent='t + '+x.deadline;
      b.append(small,bar,String(x.plain));
      b.onclick=()=>{const index=s.index;load({...plan,deadline:x.deadline});s.index=index;move(2);};
      return b;
    }));
    for(const [k,v] of Object.entries(plan))$('plan').elements[k].value=v;
    $('notice').textContent='';
  }
  function pickCell(i,j) {
    const q=s.plan, best={receive:i+1,work:j+1,ack:1,pulse:1};
    let pick=best, branch=0, score=-1;
    for(let ack=1;ack<=q.ack;ack++)for(let pulse=1;pulse<=q.pulse;pulse++){
      const tuple={...best,ack,pulse};
      rg.explore(rg.policies[s.index],q,tuple).forEach((x,b)=>{
        const weight=(x.prints>1?100:0)+x.late;
        if(weight>score){pick=tuple;branch=b;score=weight;}
      });
    }
    s.selected=[i,j];s.tuple=pick;s.branch=branch;paint();
  }
  function interact(e,click) {
    const rect=screen.getBoundingClientRect(),x=(e.clientX-rect.left)*1600/rect.width,
      y=(e.clientY-rect.top)*780/rect.height;
    let perform;
    if(s.page===1&&y>=221&&y<=282&&x>=48&&x<1552)perform=()=>choose(Math.floor((x-48)/379));
    if(s.page===2&&x>=60&&x<=856&&y>=289&&y<610)perform=()=>choose(Math.floor((y-289)/81));
    if(s.page===2&&x>=958&&x<1508&&y>=338&&y<638)perform=()=>pickCell(
      Math.floor((x-958)*s.plan.receive/550),Math.floor((y-338)*s.plan.work/300));
    screen.style.cursor=perform?'pointer':'default';
    if(click && perform)perform();
  }
  screen.addEventListener('click',e=>interact(e,true));
  screen.addEventListener('mousemove',e=>interact(e,false));
  for(const b of document.querySelectorAll('nav button'))b.onclick=()=>move(Number(b.dataset.page));
  $('action').onclick=()=>{
    if(s.page===0) {s.tuple=s.example.tuple;s.index=0;s.branch=Math.max(0,
      rg.explore('plain',s.plan,s.tuple).findIndex(x=>x.prints>1));s.selected=null;move(1);}
    else if(s.page===1)move(2);
    else if(s.page===2){if(!s.selected)pickCell(0,0);move(1);}
    else move(0);
  };
  $('play').onclick=()=>{
    if(timer){stop();paint();return;}
    if(s.at===maxStep())s.at=0;
    timer=setInterval(()=>{
      if(s.at<maxStep())s.at++;
      if(s.at>=maxStep())stop();paint();
    },s.page===0?270:760);paint();
  };
  $('back').onclick=()=>move(s.page,Math.max(0,s.at-1));
  $('next').onclick=()=>move(s.page,s.at+1);
  $('time').oninput=e=>move(s.page,Number(e.target.value));
  $('policy').onchange=e=>choose(e.target.selectedIndex);
  $('branch').onchange=e=>{s.branch=e.target.selectedIndex;move(1);};
  for(const k of fields)$(k).onchange=e=>{
    s.tuple={...s.tuple,[k]:Number(e.target.value)};s.branch=0;s.selected=null;move(1);
  };
  $('reset').onclick=()=>{load(rg.defaults);s.trace=null;$('trace').value='';move(0);};
  $('plan').onsubmit=e=>{
    e.preventDefault();
    try{
      const q=rg.config(Object.fromEntries(Array.from(new FormData(e.target),([k,v])=>[k,Number(v)])));
      load(q);move(2);$('settings').open=false;screen.scrollIntoView({block:'nearest'});
    }catch(err){$('error').textContent=err.message;}
  };
  $('sample').onclick=()=>{s.trace=rg.trace(fixture);$('trace').value='';move(3);};
  for(const id of ['trace','verify'])$(id).onchange=async e=>{
    const f=e.target.files?.[0];if(!f)return;
    try{
      if(f.size>1000000)throw Error('File exceeds 1 MB.');
      const raw=await f.text();
      if(id==='trace'){s.trace=rg.trace(raw);move(3);}
      else {
        const report=JSON.parse(raw);rg.verify(report);
        $('notice').textContent='Match. Recomputed '+report.results[0].tuples+' tuples per policy from the embedded plan.';
        $('error').textContent='';
      }
    }catch(err){
      if(id==='trace'){s.trace=null;move(3);}else $('notice').textContent='';
      $('error').textContent='Input rejected. '+err.message;
    }finally{e.target.value='';}
  };
  function download(name,data){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}));
    link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500);
  }
  $('save').onclick=()=>download('replygap-report.json',rg.certificate(s.plan));
  $('savePlan').onclick=()=>download('lab.json',s.plan);
  load(rg.defaults);move(0);
})();
