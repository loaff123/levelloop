import {readFileSync,statSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {parse} from './network.mjs'
import {analyze} from './adjust.mjs'
import {csv} from './export.mjs'

function read(f,limit){
  const st=statSync(f)
  if(!st.isFile()||st.size>limit) throw Error('Invalid file or size')
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(f))
}
function main([op,...args]){
  const demo=op==='demo',check=op==='check'
  const file=demo?new URL('examples/river.csv',import.meta.url):args.shift()
  const budget=demo?'6000':args.shift(),out=args.shift()
  if(!['demo','plan','check'].includes(op)||args.length||!file||!/^\d+$/.test(budget)||check&&!out)
    throw Error('demo [NEW_DIR] | plan CSV METRES [NEW_DIR] | check CSV METRES DIR')
  const r=analyze(parse(read(file,120000)),Number(budget))
  if(out){
    if(!check) mkdirSync(out)
    for(const name of ['audit','route','stations','plan']){
      const plan=name==='plan'
      const path=join(out,name+(plan?'.json':'.csv'))
      const body=plan?JSON.stringify(r,null,2)+'\n':csv(r,name)
      if(!check) writeFileSync(path,body,{flag:'wx'})
      else if(read(path,8000000)!==body) throw Error('Mismatch in '+name)
    }
  }
  const unique=r.rows.filter(x=>x.aliases?.length===1).length
  const top=r.rows.filter(x=>x.z!==null).sort((a,b)=>Math.abs(b.z)-Math.abs(a.z))[0]
  console.log(JSON.stringify({...(check?{verified:true}:{}),reference:r.reference,stations:r.stations.length,
    observations:r.rows.length,dof:r.dof,blind:r.blind,unique,
    ambiguous:r.rows.length-r.blind-unique,highestAbsoluteZ:top?Math.abs(top.z):null,
    tiedRows:top?r.rows.filter(x=>x.z!==null&&Math.abs(Math.abs(x.z)-Math.abs(top.z))<1e-7).map(x=>x.id):[],
    budget:r.budget,pairs:r.pairs,choice:r.choice,remainingBlind:r.blind-(r.choice?.gain??0)},null,2))
}
try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=2}
