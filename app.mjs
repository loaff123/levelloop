import {parse} from './network.mjs'
import {analyze,adjust} from './adjust.mjs'
import {csv} from './export.mjs'

const $=id=>document.getElementById(id)
const put=(id,t)=>$(id).textContent=t
const translate=[...document.querySelectorAll('[data-zh]')].map(x=>[x,x.textContent])
const cache=new Map()
let zh=false,edges,report,selected,version=0,fileName='',simulated=false
const t=(en,cn)=>zh?cn:en
const mm=x=>x===null?'—':x.toFixed(3)
const station=id=>report.stations.find(s=>s.id===id)
const observation=id=>report.rows.find(e=>e.id===id)
function fail(error=''){
  report=null
  $('work').hidden=true
  $('error').hidden=!error
  put('error',error)
}
async function open(file){
  const v=++version
  fail()
  edges=null
  selected=null
  simulated=false
  $('filter').value='all'
  $('search').value=''
  if(file) $('sample').value='custom'
  const key=$('sample').value
  fileName=file?.name??(key==='river'?'NGS L18355 · Kentucky 1960':'NGS L24718/51 · Florida 1982')
  try{
    let data
    if(file){
      if(file.size>120000) throw Error('CSV > 120 kB')
      data=await file.arrayBuffer()
    }else{
      $('budget').value=key==='river'?6000:1000
      if(!cache.has(key)){
        const response=await fetch('examples/'+key+'.csv')
        if(!response.ok) throw Error('CSV '+response.status)
        cache.set(key,await response.arrayBuffer())
      }
      data=cache.get(key)
    }
    if(v!==version) return
    edges=parse(new TextDecoder('utf-8',{fatal:true}).decode(data))
    refresh()
  }catch(e){if(v===version) fail(e.message)}
}
function refresh(){
  if(!edges) return
  const b=$('budget')
  $('work').hidden=false
  put('dataset',fileName)
  if(!b.validity.valid||!Number.isInteger(b.valueAsNumber)){
    $('error').hidden=false
    put('error',t('Enter a whole number from 0 to 20,000,000 metres.','请输入 0 至 20,000,000 的整数米数。'))
    report=null
    for(const id of ['route','audit','stations']) $(id).disabled=true
    for(const el of document.querySelectorAll('.plot,.lower,.layout:nth-last-of-type(1),.impact,#limit,#checkSize,.guide')) el.hidden=true
    return
  }
  try{
    report=analyze(edges,b.valueAsNumber)
    $('error').hidden=true
    $('work').hidden=false
    for(const el of document.querySelectorAll('.plot,.lower,.layout:nth-last-of-type(1),.impact,#limit,#checkSize,.guide')) el.hidden=false
    $('audit').disabled=$('stations').disabled=false
    const {rows,blind,stations,reference,pairs,choice:c}=report
    const gain=c?.gain??0
    for(const button of document.querySelectorAll('[data-m]')) button.setAttribute('aria-pressed',String(Number(button.dataset.m)===report.budget))
    put('dataset',($('sample').value==='custom'?fileName:fileName.replace('Kentucky',t('Kentucky','肯塔基')).replace('Florida',t('Florida','佛罗里达')))+'   /   '+stations.length+t(' stations',' 站')+'   ·   '+rows.length+t(' observations',' 条观测')+'   ·   '+t('Datum ','零点 ')+reference)
    put('gain',blind?gain+' / '+blind:t('None blind','无盲段'))
    put('unseen',t((blind-gain)+' blind spots would remain.','补测后仍有 '+(blind-gain)+' 条盲段。'))
    $('bar').innerHTML=Array.from({length:Math.min(50,blind)},(_,i)=>'<span class="'+(i<Math.round(Math.min(50,blind)*gain/blind)?'gained':'')+'"></span>').join('')
    put('limit',pairs+t(' endpoint pairs fit. Counting checks only. A new loop can reveal disagreement without pinpointing a bad reading.',
      ' 对端点在预算内。按新增可复核记录数优化。闭合差能暴露矛盾，但未必能定位哪条观测有错。'))
    put('checkSize',c?t('Expected rise ','预计高差 ')+mm(c.expectedRiseMm)+
      t(' mm. New run minus prediction has a modelled standard error of ',' mm。补测值减去预测值的模型标准误为 ')+mm(c.gapSE)+' mm.':'')
    $('route').disabled=!c
    put('ends',c?c.from+' → '+c.to:t('No new checks','无法新增复核'))
    put('length',c?(c.m/1000).toFixed(3)+' km':'')
    put('plotNote',c?t('Adjusted height profile · vertical scale exaggerated','平差后的高程剖面 · 纵向放大'):
      blind?t('Increase the budget to reach a blind section.','提高预算以覆盖盲段。'):t('Every row already has an alternate path.','所有测段已有其他路径可复核。'))
    $('chart').hidden=$('path').hidden=$('chart').nextElementSibling.hidden=!c
    $('path').replaceChildren()
    if(c){
      put('scale',t('Height · m','相对高程 · m'))
      const end=station(c.to)
      put('precision',t('Modelled standard error at ','模拟补测后，终点 ')+end.id+t(' if remeasured · ',' 的高程标准误 · ')+mm(end.se)+' → '+mm(end.afterSE)+' mm')
      for(const id of c.via){
        const el=document.createElement('button')
        el.textContent=id
        el.dataset.id=id
        el.onclick=()=>{
          $('filter').value='all'
          $('search').value=''
          selected=id
          simulated=false
          showRows()
          const row=document.querySelector('.entry[aria-pressed=true]')
          row.focus({preventScroll:true})
          row.scrollIntoView({block:'center'})
        }
        $('path').append(el)
      }
    }else put('precision','')
    if(!selected) selected=c?.cover[0]??rows[0].id
    showRows()
  }catch(e){fail(e.message)}
}

function draw(){
  const c=report?.choice,chart=$('chart')
  if(!c||!chart.clientWidth) return
  const w=chart.clientWidth,h=chart.clientHeight,left=58,right=w-15
  const levels=c.path.map(id=>station(id).mm/1000)
  const high=Math.max(...levels),low=Math.min(...levels),span=high-low||1
  const relative=high!==low && (span<0.1||span<Math.max(Math.abs(high),Math.abs(low))*0.001)
  const mult=span<1?1000:1
  const axis=v=>relative?Number(((v-low)*mult).toPrecision(4)):Number(v.toPrecision(5))
  put('scale',relative?(mult===1?'m':'mm')+t(' above ',' 高于 ')+low.toFixed(6)+' m':t('Height · m','相对高程 · m'))
  const y=a=>high===low?h/2:32+(high-a)/span*(h-85)
  const x=d=>left+(right-left)*d/c.m
  const line=(x1,y1,x2,y2,color,width=1)=>'<path d="M'+x1+' '+y1+' L'+x2+' '+y2+'" stroke="'+color+'" stroke-width="'+width+'"/>'
  const label=(a,b,str,align='middle',color='#d1e4db')=>'<text x="'+a+'" y="'+b+'" text-anchor="'+align+'" fill="'+color+'">'+str+'</text>'
  const grid='#3b635e'
  let d=0,last=-Infinity,labels='',svg='<svg aria-hidden="true" font-size="11" font-family="monospace" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#a5e97e" stop-opacity=".3"/><stop offset="1" stop-color="#a5e97e" stop-opacity="0"/></linearGradient></defs>'
  for(let i=0;i<5;i++){
    if(high===low&&i) break
    const level=low+span*i/4
    svg+=line(left,y(level),right,y(level),grid)
    svg+=label(left-7,y(level)+4,axis(level),'end')
  }
  const coords=levels.map((a,i)=>{
    if(i) d+=observation(c.via[i-1]).m
    return [x(d),y(a),d]
  })
  svg+='<polygon fill="url(#shade)" points="'+[[left,h-28],...coords,[right,h-28]].map(p=>p.slice(0,2).join(',')).join(' ')+'"/>'
  coords.forEach(([a,b,dist],i)=>{
    const id=c.via[i]
    if(id){
      const [u,v]=coords[i+1]
      svg+=line(a,b,u,v,selected===id?'#ffcc75':'#d9fb94',selected===id?5:3)
    }
    if(a-last>62&&(right-a>62||!i)||i===coords.length-1){
      const align=i===coords.length-1?'end':!i?'start':'middle'
      svg+=line(a,b+5,a,h-23,'#5d8279')
      svg+=label(a,h-5,Number((dist/1000).toFixed(3)),align)
      if(c.path[i].length<=7){
        labels+='<g stroke="#123e3b" stroke-width="4" paint-order="stroke">'+label(a,b-12,c.path[i],align,'#fff')+'</g>'
      }
      last=a
    }
    svg+='<circle cx="'+a+'" cy="'+b+'" r="4" fill="#123e3b" stroke="white" stroke-width="2"/>'
  })
  chart.innerHTML=svg+labels+'</svg>'
  chart.setAttribute('aria-label',t('Height profile in metres. ','高程剖面，单位米。')+c.path.map((id,i)=>id+' '+levels[i].toFixed(3)).join(', '))
}

function showRows(){
  if(!report) return
  const query=$('search').value.trim().toLowerCase(),filter=$('filter').value
  const rows=report.rows.filter(r=>{
    if(![r.id,r.from,r.to].some(x=>x.toLowerCase().includes(query))) return false
    if(filter==='covered') return report.choice?.cover.includes(r.id)
    if(filter==='blind') return !r.aliases
    if(filter==='single') return r.aliases?.length===1
    if(filter==='shared') return r.aliases?.length>1
    return true
  })
  if(!rows.some(r=>r.id===selected)){selected=rows[0]?.id;simulated=false}
  $('rows').replaceChildren()
  for(const r of rows){
    const b=document.createElement('button')
    b.className='entry'
    b.dataset.id=r.id
    b.innerHTML='<span>'+r.id+'</span><span>'+r.from+' → '+r.to+'</span><span>'+mm(r.residual)+'</span>'+
      (r.aliases?'<span>'+mm(r.deleted)+'</span>':'<span class="warn">'+t('Blind','盲段')+'</span>')
    b.onclick=()=>{selected=r.id;simulated=false;inspect()}
    $('rows').append(b)
  }
  if(!rows.length) put('rows',t('No matches','无匹配记录'))
  inspect()
  const current=document.querySelector('.entry[aria-pressed=true]')
  if(current) $('rows').scrollTop=current.offsetTop-$('rows').offsetTop-58
}
function inspect(){
  if(!report) return
  for(const b of document.querySelectorAll('[data-id]')){
    b.setAttribute('aria-pressed',String(b.dataset.id===selected))
    if(b.classList.contains('entry')) b.tabIndex=b.dataset.id===selected?0:-1
  }
  draw()
  const r=observation(selected)
  $('simulate').disabled=!r||r.mm>999975
  $('simulate').setAttribute('aria-pressed',String(simulated))
  put('simulate',simulated?t('Undo simulation','撤销模拟'):t('Simulate +25 mm','模拟增加 25 mm'))
  put('result','')
  $('affected').replaceChildren()
  if(!r){
    put('record','—');put('state','');put('detail','')
    return
  }
  put('record',r.id)
  put('state',!r.aliases?t('Blind spot','盲段'):r.aliases.length>1?t('Ambiguous','多解'):t('Distinct','可区分'))
  const message=!r.aliases?t('No alternate path. An error shifts '+r.affected.length+' station heights without changing any residual.',
    '没有替代路径。一处错误会使 '+r.affected.length+' 个站点的高程偏移，残差却不会改变。'):
    r.aliases.length>1?t('These rows can produce the same single-error signal. ','下列记录的单一错误可能产生相同信号。')+r.aliases.join(', '):
    t('This single-error pattern is distinct. Multiple faults can still overlap.','单个错误有可区分的信号。多个错误仍可能相互掩盖。')
  $('detail').innerHTML='<b>'+r.from+' → '+r.to+' · '+r.m+' m</b><p>'+t('Rise ','高差 ')+mm(r.mm)+' mm</p><p>'+
    t('Residual ','残差 ')+mm(r.residual)+' mm · z '+mm(r.z)+'</p><p>'+message+'</p>'+
    (r.deleted===null?'':'<p>'+t('Predicted without this row ','删行后预测 ')+mm(r.mm-r.deleted)+' mm</p>')
  if(r.affected.length){
    const detail=document.createElement('details')
    const summary=document.createElement('summary')
    summary.textContent=t('Affected stations','受影响站点')
    detail.append(summary,document.createTextNode(r.affected.join(', ')))
    $('affected').append(detail)
  }
  if(simulated){
    const other=adjust(edges.map(e=>e.id===selected?{...e,mm:e.mm+25}:e))
    const shift=Math.max(...other.stations.map((s,i)=>Math.abs(s.mm-report.stations[i].mm)))
    const residual=other.rows.find(e=>e.id===selected).residual
    put('result',t('After +25 mm · residual ','模拟 +25 mm 后，残差 ')+mm(residual)+' mm'+
      t(', largest station shift ','，最大站点偏移 ')+mm(shift)+' mm'+
      (report.choice?.cover.includes(selected)?
        t('. If the new run were unbiased, the expected gap would shift by ','。若补测无偏，预计闭合差将变化 ')+
        (25/report.choice.gapSE).toFixed(2)+t(' standard errors.',' 个标准误。'):''))
  }
}
$('lang').onclick=()=>{
  zh=!zh
  document.documentElement.lang=t('en','zh-CN')
  document.title=t('LevelLoop · Survey loop planner','LevelLoop · 水准测量复核规划')
  $('lang').lang=t('zh-CN','en')
  put('lang',t('简体中文','English'))
  for(const [el,original] of translate) el.textContent=t(original,el.dataset.zh)
  $('search').placeholder=t('Station or row','站点或观测编号')
  refresh()
}
$('sample').onchange=()=>open()
$('import').onclick=()=>$('file').click()
$('file').onchange=()=>{
  const file=$('file').files[0]
  $('file').value=''
  if(file) open(file)
}
$('budget').oninput=refresh
for(const b of document.querySelectorAll('[data-m]')) b.onclick=()=>{$('budget').value=b.dataset.m;refresh()}
$('filter').onchange=showRows
$('rows').onkeydown=e=>{
  const list=$('rows')
  if(!list.firstElementChild) return
  const current=e.target
  const next=({ArrowUp:current.previousElementSibling,ArrowDown:current.nextElementSibling,
    Home:list.firstElementChild,End:list.lastElementChild})[e.key]
  if(current.classList.contains('entry')&&next){
    e.preventDefault()
    next.click()
    next.focus()
  }
}
$('search').oninput=showRows
$('simulate').onclick=()=>{simulated=!simulated;inspect()}
for(const key of ['audit','stations','route']) $(key).onclick=()=>{
  if(!report) return
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([csv(report,key)],{type:'text/csv'}))
  a.download=key+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),20000)
}
new ResizeObserver(draw).observe($('chart'))
open()
