import {groups} from './groups.mjs'
import {graph,design} from './network.mjs'

const matrix=n=>Array.from({length:n},()=>new Float64Array(n))

function dot(x,y){
  let d=0
  for(let i=1;i<x.length;i++) d+=x[i]*y[i]
  return d
}

// Use normalized rises on a minimum-length spanning tree as unknowns.
// Each tree row gives a unit vector. Every other edge is at least as
// long as each edge on its tree path, keeping coefficients bounded by 1.
function system(g,edges){
  const {n,links,adj}=g,paths=matrix(n),base=new Float64Array(n)
  const tree=new Set(),used=new Set([0])
  while(used.size<n){
    let best=Infinity,p,q,delta,row
    for(const u of used) for(const {v,i,m,dh} of adj[u]){
      if(!used.has(v)&&m<best){best=m;p=u;q=v;delta=dh;row=i}
    }
    used.add(q)
    tree.add(row)
    base[q]=base[p]+delta
    paths[q].set(paths[p])
    paths[q][q]=Math.sqrt(best/1000)
  }
  const L=matrix(n),rhs=new Float64Array(n)
  const observations=edges.map(({mm,m},i)=>{
    const {a,b}=links[i],sigma=Math.sqrt(m/1000)
    const v=tree.has(i)?0:(mm-(base[b]-base[a]))/sigma
    const x=paths[b].map((t,j)=>(t-paths[a][j])/sigma)
    for(let j=1;j<n;j++) if(x[j]){
      rhs[j]+=x[j]*v
      for(let k=1;k<=j;k++) L[j][k]+=x[j]*x[k]
    }
    return {sigma,v,x}
  })
  // Column zero is fixed and excluded throughout.
  for(let i=1;i<n;i++) for(let j=1;j<=i;j++){
    let v=L[i][j]
    for(let k=1;k<j;k++) v-=L[i][k]*L[j][k]
    if(i===j&&!(v>0)) throw Error('Singular / 数值奇异')
    L[i][j]=i===j?Math.sqrt(v):v/L[j][j]
  }
  function forward(v){
    const x=new Float64Array(n)
    for(let i=1;i<n;i++){
      let y=v[i]
      for(let k=1;k<i;k++) y-=L[i][k]*x[k]
      x[i]=y/L[i][i]
    }
    return x
  }
  function backward(x){
    for(let i=n-1;i>=1;i--){
      let y=x[i]
      for(let k=i+1;k<n;k++) y-=L[k][i]*x[k]
      x[i]=y/L[i][i]
    }
    return x
  }
  const correction=backward(forward(rhs))
  const projected=paths.map(forward),cov=matrix(n)
  for(let i=1;i<n;i++) for(let j=1;j<=i;j++)
    cov[j][i]=cov[i][j]=dot(projected[i],projected[j])
  const heights=paths.map((x,i)=>base[i]+dot(x,correction))
  return {cov,heights,correction,observations,hat:observations.map(r=>forward(r.x))}
}

export function adjust(edges,g=graph(edges)){
  const {ids,n,blind}=g
  const {cov,heights,correction,observations,hat}=system(g,edges)
  const stations=ids.map((id,i)=>({id,mm:heights[i],se:Math.sqrt(cov[i][i])}))
  const rows=edges.map((e,i)=>{
    if(blind[i]) return {...e,residual:0,redundancy:0,deleted:null,z:null,affected:blind[i]}
    const {sigma,v,x}=observations[i]
    const residual=(v-dot(x,correction))*sigma
    let r=1-dot(hat[i],hat[i])
    // I-H is an orthogonal projector. Use its squared column norm to
    // avoid catastrophic cancellation when leverage is close to one.
    if(r<0.01){
      r=0
      for(let j=0;j<hat.length;j++) r+=((i===j?1:0)-dot(hat[i],hat[j]))**2
    }
    const deleted=residual/r
    if(!(r>0&&r<=1+1e-9)||!Number.isFinite(deleted)) throw Error('Unstable result / 数值不稳定')
    return {...e,residual,redundancy:r,deleted,z:deleted*Math.sqrt(r)/sigma,affected:[]}
  })
  const dof=edges.length+1-n
  if(Math.abs(rows.reduce((s,e)=>s+e.redundancy,0)-dof)>1e-5) throw Error('Redundancy sum / 冗余校验')
  return {stations,rows,dof,cov}
}

export function analyze(edges,budget=6000){
  const g=graph(edges)
  const {stations,rows,dof,cov}=adjust(edges,g)
  const {choice,pairs}=design(g,edges,budget)
  const families=groups(g)
  for(const [i,f] of families.entries()) rows[i].aliases=f?.map(k=>edges[k].id)??null
  // Conditional precision if a new, independent run has variance m/1000.
  if(choice){
    const a=g.ids.indexOf(choice.from),b=g.ids.indexOf(choice.to)
    const denom=choice.m/1000+cov[a][a]+cov[b][b]-cov[a][b]-cov[b][a]
    choice.expectedRiseMm=stations[b].mm-stations[a].mm
    choice.gapSE=Math.sqrt(denom)
    for(const [j,s] of stations.entries())
      s.afterSE=Math.sqrt(Math.max(0,cov[j][j]-(cov[b][j]-cov[a][j])**2/denom))
  }
  return {budget,reference:g.ids[0],dof,blind:g.cuts.length,pairs,choice,stations,rows}
}
