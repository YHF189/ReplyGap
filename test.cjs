'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const rg=require('./core.js'), q=rg.defaults;
const fixture=fs.readFileSync(path.join(__dirname,'sample.tsv'),'utf8');
function run(...args) {
  return spawnSync(process.execPath,['replygap.cjs',...args],{cwd:__dirname,encoding:'utf8'});
}
test('plan file and built-in defaults agree',()=>{
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname,'lab.json'))),q);
});
test('independent interval oracle over nine deadlines, including boundary orders',()=>{
  for(let deadline=4;deadline<=12;deadline++){
    const plan={...q,deadline};
    for(const {receive:r,work:w,ack:a,pulse:p} of rg.grid(plan)){
      const tuple={receive:r,work:w,ack:a,pulse:p},commit=r+w,reply=r+w+a;
      const expected={plain:r<=deadline && deadline<=reply,
        blind:r<=deadline && commit<=deadline+p && deadline+p<=reply,phase:false,ledger:false};
      for (const policy of rg.policies) {
        const paths=rg.explore(policy,plan,tuple);
        assert.equal(paths.some(x=>x.prints>1),expected[policy]);
        for(const x of paths) {
          assert.ok(x.prints===1 || x.prints===2);
          assert.equal(x.prints,x.events.filter(e=>e.event==='COMMIT').length);
          assert.equal(x.client.at(-1)[1],'OK');
          assert.ok(x.late<=p);
          assert.ok(x.events.every((e,i,es)=>i===0||e.tick>=es[i-1].tick));
          if(['plain','ledger'].includes(policy))assert.equal(x.late,0);
        }
      }
    }
  }
});
test('identical client observations with conflicting effects',()=>{
  const [one,two]=rg.sweep('plain').twin;
  assert.equal(one.log,two.log);
  assert.deepEqual([one.prints,two.prints,one.stage,two.stage],[1,2,'SEND','REPLY']);
});
test('timer scan matches the event engine at every valid point',()=>{
  for(const plan of [q,{...q,work:2,receive:3,ack:3,retryAt:10}]) {
    for(const row of rg.scan(plan)){
      const p={...plan,deadline:row.deadline};
      assert.equal(row.plain,rg.sweep('plain',p).failed);
      assert.equal(row.blind,rg.sweep('blind',p).failed);
    }
  }
  assert.deepEqual(rg.scan().map(r=>r.plain),[357,438,510,570,615,555,483,402,318]);
});
test('a timeout can precede an unflagged server commit',()=>{
  const x=rg.explore('plain',q,{receive:4,work:4,ack:2,pulse:1})[0];
  assert.equal(x.prints,2);
  assert.ok(x.events.findIndex(e=>e.event==='COMMIT')>x.events.findIndex(e=>e.event==='ETIMEDOUT'));
});
test('three boundary cases fork both ways',()=>{
  for (const [policy,r,w,a,p] of [['plain',6,1,1,1],['plain',1,2,3,1],['blind',4,3,1,1]]) {
    const paths=rg.explore(policy,q,{receive:r,work:w,ack:a,pulse:p});
    assert.deepEqual([...new Set(paths.map(x=>x.prints))].sort(),[1,2]);
  }
});
test('a pending pulse may be stale when a normal reply wins',()=>{
  const runs=rg.explore('phase',q,{receive:2,work:2,ack:3,pulse:3});
  assert.equal(runs[0].events.at(-1).event,'STALE');
  assert.equal(runs[0].result,'OK');
});
test('counterexample counts are per tuple, not per interleaving',()=>{
  const all=rg.compare();
  assert.deepEqual(all.map(x=>[x.tuples,x.failed,x.overshoot,x.ambiguousLogs]),
    [[720,510,0,1],[720,275,3,3],[720,0,3,0],[720,0,0,0]]);
  for(const x of all)assert.equal(x.heat.flat().reduce((n,c)=>n+c.unsafe,0),x.failed);
});
test('non-default model and invalid bounds',()=>{
  assert.equal(rg.sweep('plain',{deadline:12,receive:1,work:1,ack:1,pulse:1}).failed,0);
  for (const bad of [{work:0},{pulse:2.2},{ack:1000},{retryAt:19},{delay:4},null,[]])
    assert.throws(()=>rg.config(bad));
  assert.throws(()=>rg.sweep('typo'));
});
test('canonical export is reproducible and detects altered findings',()=>{
  const cert=JSON.parse(run('export').stdout);
  assert.ok(rg.verify(cert));cert.results[1].failed=0;assert.throws(()=>rg.verify(cert));
});
test('bounded runs project into the observation checker',()=>{
  for(const policy of rg.policies)
    for(const t of rg.grid(q))
      for(const x of rg.explore(policy,q,t)) {
        const text='RG1 fixture '+policy+' 6\n'+x.events
          .filter(e=>!['STALE','EXPIRE_SEND','EXPIRE_REPLY'].includes(e.event))
          .map(e=>[e.tick,'P17',e.attempt,e.event].join(' ')).join('\n');
        const actual=rg.trace(text);
        assert.equal(actual.prints,x.prints);
        assert.equal(actual.overUs,x.late);
      }
});
test('the supplied trace is explicitly synthetic, with a stale reply',()=>{
  let x=rg.trace(fixture); assert.equal(x.origin,'fixture'); assert.equal(x.stale,true);
  assert.equal(x.pass,false); assert.equal(x.prints,2);
  assert.equal(rg.trace(fixture.replace('plain','ledger').replace('2\tCOMMIT','2\tCACHED')).pass,true);
});
test('incomplete, contradictory and malformed observations fail closed',()=>{
  for(const bad of [fixture.replace('8000','700'),fixture.replace('6000','6100'),fixture.replace('plain','phase'),fixture.replace('P17','P18'),
    fixture.replace('OK','ERROR'),fixture.replace('OK',''),fixture.replace('LATE_REPLY','REPLY'),
    fixture.replace('COMMIT','CACHED'),fixture.replace('COMMIT','UNBLOCK'),fixture.replace('RECEIVE','SEND'),
    fixture.replace('OK','<tag>'),fixture.replace('fixture','unknown'),fixture.slice(0,56)])
    assert.throws(()=>rg.trace(bad));
});
test('CI exits 0 for pass, 1 for violation, 2 for malformed input',()=>{
  assert.equal(run('check','ledger').status,0);
  assert.equal(run('check','plain').status,1);
  assert.equal(run('trace','sample.tsv').status,1);
  assert.equal(run('trace','lab.json').status,2);
  assert.equal(run('check','unknown').status,2);
});

