// Stable decimal presentation. The input label grammar excludes spreadsheet operators.
export function csv(report,kind){
  function number(x){
    return x==null?'':x.toFixed(6)
  }
  if(kind==='stations'){
    return ['station,height_mm,se_mm,proposed_se_mm',...report.stations.map(s=>
      [s.id,number(s.mm),number(s.se),number(s.afterSE)].join(','))].join('\n')+'\n'
  }
  if(kind==='route'){
    const c=report.choice
    return ['step,from,to,via_id,m,newly_checked',...(c?c.via.map((id,i)=>{
      const r=report.rows.find(x=>x.id===id)
      return [i+1,c.path[i],c.path[i+1],id,r.m,c.cover.includes(id)?1:0].join(',')
    }):[])].join('\n')+'\n'
  }
  if(kind!=='audit') throw Error('Unknown report')
  return ['id,from,to,mm,m,residual_mm,redundancy,omitted_gap_mm,z,affected_count,alias_group,proposed_check',
    ...report.rows.map(e=>[e.id,e.from,e.to,e.mm,e.m,number(e.residual),number(e.redundancy),
      number(e.deleted),number(e.z),e.affected.length,e.aliases?.join('|')??'',
      report.choice?.cover.includes(e.id)?1:0].join(','))].join('\n')+'\n'
}
