import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {parse,graph,design} from './network.mjs'
import {adjust,analyze} from './adjust.mjs'

function policies(g,rows,budget){
  const allowed=rows.filter(x=>x.m<=budget)
  const first=f=>allowed.toSorted((a,b)=>f(b)-f(a))[0]
  const summarize=r=>r?{id:r.id,m:r.m,gain:Number(r.deleted===null)}:{gain:0}
  // Give the distance baseline the same all-pairs candidate set.
  const d=g.ids.map((_,a)=>g.ids.map((_,b)=>a===b?0:Infinity))
  for(const [i,{a,b}] of g.links.entries()) d[a][b]=d[b][a]=Math.min(d[a][b],rows[i].m)
  for(const k of d.keys()) for(const a of d.keys()) for(const b of d.keys())
    d[a][b]=Math.min(d[a][b],d[a][k]+d[k][b])
  let far={gain:0,m:0}
  for(let a=0;a<g.n;a++) for(let b=a+1;b<g.n;b++)
    if(d[a][b]<=budget&&d[a][b]>far.m)
      far={from:g.ids[a],to:g.ids[b],m:d[a][b],gain:g.cuts.filter(c=>c.side[a]!==c.side[b]).length}
  return {residual:summarize(first(x=>Math.abs(x.residual))),longest:summarize(first(x=>x.m)),far}
}
function experiment(name){
  const edges=parse(readFileSync('examples/'+name+'.csv','utf8'))
  const g=graph(edges),r=analyze(edges)
  const injections=[],signatures=[]
  for(const [i,x] of r.rows.entries()){
    const edited=edges.map((e,j)=>i===j?{...e,mm:e.mm+25}:e)
    const altered=adjust(edited)
    // Recompute from station heights, including bridges, independently
    // of the software's explicit zero residual for a bridge.
    const sig=altered.rows.map((_,k)=>{
      const {a,b}=g.links[k]
      return edited[k].mm-(altered.stations[b].mm-altered.stations[a].mm)-r.rows[k].residual
    })
    signatures.push(sig)
    const movement=Math.max(...r.stations.map((s,k)=>Math.abs(s.mm-altered.stations[k].mm)))
    const raw=sig[i]+x.residual
    const blind=x.deleted===null
    assert.equal(sig.every(y=>Math.abs(y)<1e-6),blind)
    if(blind) assert.ok(Math.abs(movement-25)<1e-6)
    injections.push({id:x.id,blind,passUnder1:Math.abs(raw)<1,maxShiftMm:+movement.toFixed(5),
      changedResidualMm:+raw.toFixed(5)})
  }
  // Same uncertainty about a single fault if two observation perturbations
  // generate identical or opposite signed changes to the whole residual vector.
  signatures.forEach((s,i)=>{
    if(!r.rows[i].aliases) return
    const partners=signatures.flatMap((t,k)=>[1,-1].some(sign=>s.every((x,j)=>Math.abs(x-sign*t[j])<1e-6))?[edges[k].id]:[])
    assert.deepEqual(partners,r.rows[i].aliases)
  })
  const budgets=[]
  for(const budget of [0,1000,3000,6000,12000]){
    const base=policies(g,r.rows,budget)
    const {choice,pairs}=analyze(edges,budget)
    const gain=choice?.gain??0
    assert.ok(Object.values(base).every(a=>a.gain<=gain))
    if(choice){
      const {from,to,m}=choice
      const newRun={id:'Extra',from,to,m,mm:choice.expectedRiseMm+25}
      const after=analyze([...edges,newRun],0)
      const added=after.rows.at(-1)
      assert.ok(Math.abs(added.deleted-25)<1e-6)
      assert.ok(Math.abs(added.z-25/choice.gapSE)<1e-6)
      assert.equal(r.blind-after.blind,gain)
      for(const id of choice.cover) assert.ok(after.rows.find(e=>e.id===id).aliases.includes('Extra'))
    }
    budgets.push({budget,pairs,...base,gain,choice})
  }
  return {name,blind:r.blind,ambiguous:r.rows.filter(x=>x.aliases?.length>1).length,
    under1:injections.filter(x=>x.passUnder1).length,budgets,injections}
}
function stress(){
  const edges=[]
  let seed=932705
  const draw=n=>(seed=(Math.imul(1664525,seed)+1013904223)>>>0)%n
  for(let i=0;i<500;i++){
    const x=i<179?i:draw(135),y=i<179?i+1:(x+1+draw(134))%135
    edges.push({id:'R'+i,from:'S'+x,to:'S'+y,mm:draw(50000)/10-2500,m:1+draw(5000)})
  }
  const g=graph(edges),r=analyze(edges,6000)
  const funcs={baselines:()=>policies(g,r.rows,6000),design:()=>design(g,edges,6000),
    full:()=>analyze(edges,6000)}
  const trials={baselines:[],design:[],full:[]}
  for(let i=0;i<5;i++) for(let j=0;j<3;j++){
    const key=Object.keys(trials)[(i+j)%3],t=performance.now()
    funcs[key]()
    trials[key].push(+(performance.now()-t).toFixed(4))
  }
  const medianMs=Object.fromEntries(Object.entries(trials).map(([k,v])=>[k,[...v].sort((a,b)=>a-b)[2]]))
  const peakKiB=process.resourceUsage().maxRSS
  const report={seed:932705,node:process.version,os:process.platform,arch:process.arch,stations:g.n,
    observations:edges.length,blind:r.blind,trials,medianMs,peakKiB}
  console.log(JSON.stringify(report,null,2))
  assert.ok(medianMs.full<2000&&peakKiB<262144)
}
if(process.argv[2]==='--stress') stress()
else {
  const results=['river','keys'].map(experiment)
  assert.ok(results.some(r=>r.budgets.some(b=>b.gain>Math.max(b.longest.gain,b.far.gain,b.residual.gain))))
  console.log(JSON.stringify(results,null,2))
}
