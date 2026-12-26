// Input units are millimetres of rise and metres of run.
const token=/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/
export function parse(text){
  if(typeof text!=='string'||text.length>120000) throw Error('CSV > 120 kB')
  const lines=text.replace(/^\uFEFF/,'').replaceAll('\r\n','\n').split('\n')
  if(lines.at(-1)==='') lines.pop()
  if(lines.shift()!=='id,from,to,mm,m') throw Error('Header / 表头 id,from,to,mm,m')
  const edges=lines.map((s,i)=>{
    const [id,from,to,mm,m,...rest]=s.split(',')
    if(rest.length||! /^-?(0|[1-9]\d*)(\.\d{1,3})?$/.test(mm)||! /^[1-9]\d*$/.test(m))
      throw Error('Invalid fields / 字段错误 #'+(i+1))
    return {id,from,to,mm:Number(mm),m:Number(m)}
  })
  graph(edges)
  return edges
}
export function graph(edges){
  if(!Array.isArray(edges)||edges.length<1||edges.length>600) throw Error('1–600 rows / 观测条数')
  const names=new Set(),used=new Set()
  for(const [i,e] of edges.entries()){
    if(!e||![e.id,e.from,e.to].every(x=>typeof x==='string'&&token.test(x))||
        used.has(e.id)||e.from===e.to||!Number.isFinite(e.mm)||Math.abs(e.mm)>1e6||
        !Number.isInteger(e.m)||e.m<1||e.m>100000) throw Error('Invalid row / 观测错误 #'+(i+1))
    used.add(e.id)
    names.add(e.from)
    names.add(e.to)
  }
  const ids=[...names].sort(),n=ids.length
  if(n>200) throw Error('Max 200 stations / 最多 200 站')
  const adj=ids.map(()=>[])
  const links=edges.map(({from,to,m,mm},i)=>{
    const a=ids.indexOf(from),b=ids.indexOf(to)
    adj[a].push({v:b,i,m,dh:mm})
    adj[b].push({v:a,i,m,dh:-mm})
    return {a,b}
  })
  // An edge is blind precisely if omitting its own row splits the network.
  // Keep the component away from the reference as a fault impact witness.
  function reach(skip){
    const order=[0],base=Array(n).fill(null)
    base[0]=0
    for(const u of order) for(const {i,v,dh} of adj[u]){
      if(i===skip||base[v]!==null) continue
      base[v]=base[u]+dh
      order.push(v)
    }
    return base
  }
  const base=reach(-1)
  if(base.includes(null)) throw Error('Disconnected network / 测量网不连通')
  const cuts=[]
  const blind=links.map((_,i)=>{
    const side=reach(i).map(x=>x===null)
    if(!side.includes(true)) return null
    cuts.push({i,side})
    return ids.filter((_,k)=>side[k])
  })
  return {ids,n,adj,links,base,cuts,blind}
}

// Distances are integer lengths. Every path between two stations crosses
// the same set of bridges. A shortest path thus dominates all longer paths.
export function design(g,edges,budget){
  if(!Number.isInteger(budget)||budget<0||budget>20000000) throw Error('Budget / 预算 0–20000000 m')
  const {n,ids,adj,cuts}=g
  let choice=null,pairs=0
  for(let s=0;s<n;s++){
    const dist=Array(n).fill(Infinity),done=Array(n).fill(false),prev=[]
    dist[s]=0
    for(let k=0;k<n;k++){
      let u=-1
      for(let i=0;i<n;i++) if(!done[i]&&(u<0||dist[i]<dist[u])) u=i
      if(u<0||dist[u]>budget) break
      done[u]=true
      for(const {v,m,i} of adj[u]){
        if(dist[u]+m<dist[v]) {
          dist[v]=dist[u]+m
          prev[v]={u,i}
        }
      }
    }
    for(let t=s+1;t<n;t++){
      const m=dist[t]
      if(m>budget) continue
      pairs++
      const cover=cuts.filter(c=>c.side[s]!==c.side[t]).map(c=>edges[c.i].id)
      const gain=cover.length
      if(!gain||choice&&(gain<choice.gain||gain===choice.gain&&m>=choice.m)) continue
      const path=[ids[t]],via=[]
      for(let v=t;v!==s;v=prev[v].u){
        via.unshift(edges[prev[v].i].id)
        path.unshift(ids[prev[v].u])
      }
      choice={from:ids[s],to:ids[t],m,gain,cover,path,via}
    }
  }
  return {choice,pairs}
}
