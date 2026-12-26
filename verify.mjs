import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parse,graph} from './network.mjs'
import {analyze} from './adjust.mjs'
import {csv} from './export.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
const read=path=>readFileSync(path,'utf8')
const edge=(id,from,to,mm=0,m=1000)=>({id,from,to,mm,m})
const near=(actual,expected,tol=1e-7)=>{
  assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=tol,
    'Expected '+expected+' ± '+tol+', got '+actual)
}
const header='id,from,to,mm,m\n'
const example=name=>parse(read(join(root,'examples',name+'.csv')))

test('CSV preserves direction, leading zeros, millimetres and metres',()=>{
  const text='\uFEFFid,from,to,mm,m\r\nQ-1,002,01,-0.025,14\r\n'
  assert.deepEqual(parse(text),[edge('Q-1','002','01',-0.025,14)])
  assert.equal(parse(header+'R,A,B,0,1')[0].m,1)
})

test('reject damaged rows, untrusted labels, missing units and impossible links',()=>{
  for(const row of [
    'R,A,B,1','R,A,B,1,10,','R,A,B,1.0023,10','R,A,B,1e2,10',
    'R,A,B,1000000.001,1','R,A,B,1,0','R,A,B,1,1.2','R,A,B,0,100001',
    'R,A,A,0,5','R,A,,1,1','=1,A,B,0,1','R,+A,B,1,14','R,A,<b>,1,1',
    'R,A,B,1,10\nR,A,B,-1,10','R,A,B,0,12\n\nR2,B,C,0,12'
  ]) assert.throws(()=>parse(header+row),Error,row)
  assert.throws(()=>parse('id,from,to,m,km\nR,A,B,0,1'))
  assert.throws(()=>parse(header))
  assert.throws(()=>parse('a'.repeat(120001)))
  for(const v of [NaN,Infinity,-Infinity,'0',null]) assert.throws(()=>graph([edge('R','A','B',v)]))
})

test('disconnected components, excessive counts and invalid budgets fail closed',()=>{
  assert.throws(()=>analyze([edge('E','A','B'),edge('F','C','D')]),/Disconnected/)
  assert.throws(()=>graph(Array.from({length:200},(_,i)=>edge('E'+i,'A','B'+i))))
  assert.throws(()=>graph(Array.from({length:601},(_,i)=>edge('E'+i,'A','B'))))
  for(const b of [-1,0.1,Infinity,NaN,20000001,'500'])
    assert.throws(()=>analyze([edge('E','A','B')],b))
})

test('bridge with 25 mm error moves only the cut subtree, all residuals unchanged',()=>{
  const edges=[edge('R','B','A',15),edge('S','B','C',2),edge('T','C','B',-1),edge('U','A','D')]
  const original=analyze(edges,0)
  assert.equal(original.reference,'A')
  assert.equal(original.blind,2)
  assert.deepEqual(original.rows[0].affected,['B','C'])
  assert.equal(original.rows[0].deleted,null)
  assert.equal(original.rows[0].z,null)
  assert.equal(original.rows[0].aliases,null)
  assert.equal(original.pairs,0)
  assert.equal(original.choice,null)
  const changed=analyze([{...edges[0],mm:40},...edges.slice(1)],0)
  for(const [i,s] of changed.stations.entries())
    near(s.mm-original.stations[i].mm,['B','C'].includes(s.id)?-25:0)
  changed.rows.forEach((e,i)=>near(e.residual,original.rows[i].residual))
})

test('unequal reverse observations give the analytic weighted fit and omitted gaps',()=>{
  const edges=[edge('R','A','B',10,1000),edge('S','B','A',-14,3000)]
  const r=analyze(edges)
  assert.equal(r.blind,0)
  assert.equal(r.choice,null)
  assert.equal(r.dof,1)
  near(r.stations[1].mm,11)
  near(r.stations[1].se,Math.sqrt(.75))
  near(r.rows[0].residual,-1)
  near(r.rows[1].residual,-3)
  for(const e of r.rows){
    near(e.deleted,-4)
    near(e.z,-2)
    assert.deepEqual(e.aliases,['R','S'])
  }
  const flip=analyze([edges[0],edge('S','A','B',14,3000)])
  near(flip.stations[1].mm,11)
  near(flip.rows[1].deleted,4)
  near(flip.rows[1].z,2)
})

test('square with diagonal distinguishes the shared chord from ambiguous side pairs',()=>{
  const edges=['AB','BC','CD','DA','AC'].map(id=>edge(id,id[0],id[1]))
  const r=analyze(edges)
  assert.equal(r.dof,2)
  assert.deepEqual(r.rows.map(e=>e.aliases),[
    ['AB','BC'],['AB','BC'],['CD','DA'],['CD','DA'],['AC']])
  const three=analyze(['X','Y','Z'].map(id=>edge(id,'A','B')))
  for(const e of three.rows) assert.deepEqual(e.aliases,[e.id])
})

test('best closure uses the cheaper parallel link and never counts it as a gain',()=>{
  const edges=[edge('AB','A','B',0,30),edge('BC','B','C',0,70),
    edge('CB','C','B',0,40),edge('DC','D','C',0,10)]
  const low=analyze(edges,79)
  assert.equal(low.choice.gain,1)
  assert.equal(low.choice.m,10)
  const r=analyze(edges,80)
  assert.equal(r.pairs,6)
  assert.equal(r.choice.gain,2)
  assert.deepEqual(r.choice.path,['A','B','C','D'])
  assert.deepEqual(r.choice.via,['AB','CB','DC'])
  assert.deepEqual(r.choice.cover,['AB','DC'])
  assert.equal(r.choice.m,80)
  assert.equal(analyze([...edges,edge('AD','A','D',0,80)]).blind,0)
  const v=.03+1/(1/.07+1/.04)+.01
  near(r.stations[3].afterSE,Math.sqrt(1/(1/v+1/.08)))
  const route=csv(r,'route').trim().split('\n')
  assert.equal(route[2],'2,B,C,CB,40,0')
})

test('equal-gain equal-length proposals break ties by station IDs, independent of row order',()=>{
  const edges=['C','B','D'].map(id=>edge(id,'A',id))
  for(const seq of [edges,edges.toReversed()]){
    const r=analyze(seq,2000)
    assert.deepEqual(r.choice.path,['B','A','C'])
    assert.equal(r.choice.gain,2)
    assert.equal(analyze(seq,999).choice,null)
  }
})

test('near-limit 200-station loop with 100000:1 length contrast preserves a 25 mm closure',()=>{
  const edges=Array.from({length:200},(_,i)=>
    edge('R'+i,'S'+i,'S'+((i+1)%200),i===0?25:0,i%2?1:100000))
  const r=analyze(edges,0)
  assert.equal(r.dof,1)
  for(const e of r.rows){
    near(e.deleted,25,1e-4)
    near(e.residual,25*e.m/10000100,1e-5)
    assert.equal(e.aliases.length,200)
  }
})

test('allowed extrema and largest exact route budget',()=>{
  const edges=Array.from({length:199},(_,i)=>
    edge('R'+i,'S'+i,'S'+(i+1),i%2?1e6:-1e6,100000))
  const r=analyze(edges,20000000)
  assert.equal(r.choice.gain,199)
  assert.equal(r.choice.m,19900000)
  assert.equal(r.pairs,19900)
  near(r.stations.find(s=>s.id==='S199').mm,-1e6)
  near(r.stations.find(s=>s.id==='S199').se,Math.sqrt(19900))
  near(r.stations.find(s=>s.id==='S199').afterSE,Math.sqrt(9950))
})

test('public traces agree on deficits and the additional run under each default budget',()=>{
  for(const [name,budget,n,blind,from,to,m,gain] of [
    ['river',6000,73,32,'0044','0053',5760,5],['keys',1000,41,1,'2188','2435',1000,1]
  ]){
    const r=analyze(example(name),budget)
    assert.equal(r.rows.length,n)
    assert.equal(r.blind,blind)
    assert.deepEqual([r.choice.from,r.choice.to,r.choice.m,r.choice.gain],[from,to,m,gain])
    assert.ok(r.stations.every(s=>s.afterSE<=s.se+1e-7))
    assert.equal(csv(r,'audit').trim().split('\n').length,n+1)
  }
})

test('CLI recomputation rejects wrong budget, corrupted exports, bad encoding and overwrites',t=>{
  const dir=mkdtempSync(join(tmpdir(),'levelloop-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const run=(code,...args)=>{
    const p=spawnSync(process.execPath,['cli.mjs',...args],{cwd:root,encoding:'utf8',timeout:10000})
    assert.equal(p.status,code,p.stderr)
    if(!code) return JSON.parse(p.stdout)
  }
  const dest=join(dir,'demo')
  const check=['check','examples/river.csv','6000',dest]
  const demo=run(0,'demo',dest)
  assert.equal(demo.choice.m,5760)
  run(2,'demo',dest)
  run(2,'check','examples/river.csv','5999',dest)
  assert.equal(run(0,...check).verified,true)
  for(const name of ['audit.csv','stations.csv','route.csv','plan.json']){
    const file=join(dest,name),original=read(file)
    const damaged=original.replace(/\d/,n=>n==='0'?'1':'0')
    assert.notEqual(damaged,original)
    writeFileSync(file,damaged)
    run(2,...check)
    writeFileSync(file,'\uFEFF'+original)
    run(2,...check)
    writeFileSync(file,original)
  }
  const bad=join(dir,'bad.csv')
  writeFileSync(bad,Buffer.from([255,254,0]))
  run(2,'plan',bad,'6000')
  run(2,'plan','examples/keys.csv','0.5')
  assert.equal(run(0,'plan','examples/keys.csv','0').choice,null)
  assert.equal(run(0,...check).verified,true)
})

test('all 624 connected four-station multigraphs with up to two edges per pair',()=>{
  let networks=0,checks=0
  const ids=['A','B','C','D']
  for(let code=1;code<3**6;code++){
    let digits=code
    const edges=[]
    for(let a=0;a<4;a++) for(let b=a+1;b<4;b++){
      const multiplicity=digits%3
      digits=Math.floor(digits/3)
      for(let k=0;k<multiplicity;k++) edges.push(edge('R'+edges.length,ids[a],ids[b],5*k,1+a+b+k))
    }
    function connected(skip1,skip2){
      const seen=new Set(['A'])
      for(let pass=0;pass<3;pass++) for(const {id,from,to} of edges){
        if(id===skip1||id===skip2) continue
        if(seen.has(from)||seen.has(to)){seen.add(from);seen.add(to)}
      }
      return seen.size===4
    }
    if(!connected()) continue
    networks++
    const usable=edges.filter(e=>connected(e.id))
    for(const r of analyze(edges,8).rows){
      const group=!connected(r.id)?null:usable
        .filter(e=>r.id===e.id||!connected(r.id,e.id)).map(e=>e.id)
      assert.deepEqual(r.aliases,group)
      checks++
    }
  }
  assert.equal(networks,624)
  assert.equal(checks,4032)
})

test('preserve 200 million mm closure under alternating 100000:1 length ratio',()=>{
  const edges=Array.from({length:200},(_,i)=>({from:'S'+i,to:'S'+((i+1)%200),mm:1e6,m:i%2?1:100000,id:'R'+i}))
  const r=analyze(edges)
  assert.ok(Math.max(...r.rows.map(x=>Math.abs(x.deleted-2e8)))<1e-4)
})
