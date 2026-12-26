// Two non-bridge rows have indistinguishable single-fault signatures iff
// their removal disconnects the graph. Tarjan's DFS skips edge IDs (not
// parents), so a reverse or parallel observation counts as an alternate path.
export function groups(g){
  const {n,adj,blind}=g
  return blind.map((cut,i)=>{
    if(cut) return null
    const found=[i],time=new Int32Array(n),low=new Int32Array(n)
    let clock=0
    function dfs(u,parent){
      time[u]=low[u]=++clock
      for(const {v,i:j} of adj[u]){
        if(j===parent||j===i) continue
        if(time[v]) low[u]=Math.min(low[u],time[v])
        else{
          dfs(v,j)
          low[u]=Math.min(low[u],low[v])
          if(low[v]>time[u]&&!blind[j]) found.push(j)
        }
      }
    }
    dfs(0,-1)
    return found.sort((a,b)=>a-b)
  })
}
