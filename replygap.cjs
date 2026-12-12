#!/usr/bin/env node
'use strict';
const fs=require('node:fs'), rg=require('./core.js');
const [action='compare',key,file,...rest]=process.argv.slice(2);
function read(f){return fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'');}
const json=f=>JSON.parse(read(f));
const emit=data=>process.stdout.write(JSON.stringify(data,null,2)+'\n');
const usage='node replygap.cjs compare [plan.json] | scan [plan.json] | check POLICY [plan.json] | trace FILE | export [plan.json] | verify FILE';
try {
  if (rest.length || (file && action!=='check'))throw Error(usage);
  switch(action) {
    case 'scan': console.table(rg.scan(key?json(key):rg.defaults));break;
    case 'compare': {
      const rows=rg.compare(key?json(key):rg.defaults);
      console.log('ReplyGap  /  QNX 8.0  /  bounded model      '+rows[0].tuples+' timing tuples per policy');
      console.table(rows.map(x=>({policy:x.policy,paths:x.paths,unsafe:x.failed,
        late:x.lateTuples,maxLateTicks:x.overshoot,ambiguousLogs:x.ambiguousLogs})));
      if(rows[0].twin) {
        console.log('Identical timed client observations, different effects:');
        for (const t of rows[0].twin) console.log(t.log,'=>',t.prints,'print(s) / expiry in '+t.stage);
      }
      break;
    }
    case 'check': {
      if(!rg.policies.includes(key))throw Error('Choose '+rg.policies.join(' | '));
      const x=rg.sweep(key,file?json(file):rg.defaults);
      emit({policy:key,invariant:'one commit per job',pass:!x.failed,tuples:x.tuples,
        failed:x.failed,overshoot:x.overshoot,example:x.firstFailure});
      if(x.failed)process.exitCode=1;
      break;
    }
    case 'export':emit(rg.certificate(key?json(key):rg.defaults));break;
    case 'verify':rg.verify(json(key));console.log('MATCH  /  deterministic model replay');break;
    case 'trace': {
      const t=rg.trace(read(key)); emit(t);
      if(!t.pass)process.exitCode=1;
      break;
    }
    default:throw Error(usage);
  }
} catch(err){console.error('Input error: '+err.message);process.exitCode=2;}

