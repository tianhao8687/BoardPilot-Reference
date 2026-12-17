// Independent of track distance tests. Integrate copper intervals along vertical strips.
// Deliberately bounded. An unknown cache format or excessive work returns "unknown", never zero.
import{check}from'../../core/sources.mjs'
const mm=.254, gap=.00001, step=.001
const finite=x=>Number.isFinite(x)&&Math.abs(x)<10000
const validate=b=>check(b,'无法识别专业版铺铜缓存的路径、单位或版图范围')
const round=x=>Number(x.toFixed(6))
function decode(path,counter){
 validate(Array.isArray(path)&&path.length>=5&&finite(path[0])&&finite(path[1]))
 const xy=[[path[0]*mm,path[1]*mm]]
 let cmd
 for(let i=2;i<path.length;){
    if(typeof path[i]==='string')cmd=path[i++]
    if(cmd==='L'){
       validate(finite(path[i])&&finite(path[i+1]))
       xy.push([path[i++]*mm,path[i++]*mm]);counter.inc(1)
       continue
    }
    validate(cmd==='ARC')
    validate(finite(path[i])&&finite(path[i+1])&&finite(path[i+2]))
    const a=path[i++],x=path[i++]*mm,y=path[i++]*mm
    validate(finite(a)&&Math.abs(a)<360&&a!==0&&finite(x)&&finite(y))
    const [u,v]=xy.at(-1),angle=a*Math.PI/180
    const t=.5/Math.tan(angle/2),cx=(u+x)/2-(y-v)*t,cy=(v+y)/2+(x-u)*t
    const radius=Math.hypot(u-cx,v-cy)
    const count=Math.max(2,Math.ceil(Math.abs(angle)*Math.sqrt(radius/(8*gap))))
    counter.inc(count)
    for(let j=1;j<count;j++){
       const theta=j*angle/count,c=Math.cos(theta),s=Math.sin(theta)
       xy.push([cx+(u-cx)*c-(v-cy)*s,cy+(u-cx)*s+(v-cy)*c])
    }
    xy.push([x,y])
 }
 return xy
}
function roundLine(points,r,counter){
 validate(points.length===2&&r>0)
 const [[x,y],[u,v]]=points,angle=Math.atan2(v-y,u-x),loop=[]
 const n=Math.max(8,Math.ceil(Math.PI*Math.sqrt(r/(8*gap))))
 counter.inc(n*2+2)
 for(const [a,b,start]of [[u,v,angle-Math.PI/2],[x,y,angle+Math.PI/2]]){
    for(let i=0;i<=n;i++){
       const t=start+Math.PI*i/n
       loop.push([a+Math.cos(t)*r,b+Math.sin(t)*r])
    }
 }
 return loop
}
function contours(idx,plane,counter,outline){
 const id=JSON.stringify(['POURED',plane.id])
 const cache=idx.rows.find(v=>v.type==='POURED'&&v.id===id)?.value.pourFill
 validate(Array.isArray(cache)&&cache.length&&cache.length<=2000)
 const list=[]
 for(const t of cache){
    validate(Array.isArray(t.path)&&t.path.length<=2000)
    const paths=t.path.map(p=>decode(p,counter))
    let rings
    if(t.fill===true&&t.strokeWidth===0){
       validate(paths.length>0&&paths.every(p=>p.length>=3&&Math.hypot(p.at(-1)[0]-p[0][0],p.at(-1)[1]-p[0][1])<.00001))
       rings=paths
    }else{
       validate(t.fill===false&&paths.length===1&&Number.isFinite(t.strokeWidth)&&t.strokeWidth>0)
       rings=[roundLine(paths[0],t.strokeWidth*mm/2,counter)]
    }
    for(const ring of rings)validate(ring.every(([x,y])=>x>=0&&y>=0&&x<=outline.width&&y<=outline.height))
    list.push(rings)
 }
 return list
}
function integrate(pair,regions){
 // 1 μm midpoint quadrature. Rings within one solid toggle parity, solids are unioned.
 const bins=new Map(),ctx=[]
 let first=Infinity,last=-Infinity,work=0
 for(const [side,set] of pair.entries())for(const rings of set){
    const id=ctx.length
    ctx.push({side,odd:false})
    for(const loop of rings){
       let [x,y]=loop.at(-1)
       for(const [u,v]of loop){
          if(x!==u){
            const start=Math.ceil(Math.min(x,u)/step-.5),end=Math.ceil(Math.max(x,u)/step-.5)
            if(start<end){
               work+=end-start
               check(work<=5000000,'铺铜面积积分超过上限')
               const m=(v-y)/(u-x)
               if(!bins.has(start))bins.set(start,[])
               bins.get(start).push({id,x,y,m,end})
               first=Math.min(first,start);last=Math.max(last,end)
            }
          }
          x=u;y=v
       }
    }
 }
 validate(Number.isFinite(first)&&last-first<400000)
 const events=[],active=[]
 let changed=0,outside=0
 const count=[0,0]
 for(let k=first;k<last;k++){
    const x=(k+.5)*step
    for(const edge of bins.get(k)||[])active.push(edge)
    const boxes=regions.filter(b=>b[0]<=x&&b[2]>=x)
    let j=0
    for(const edge of active)if(edge.end>k){
       active[j]=edge
       const event=events[j]||(events[j]={})
       event.id=edge.id;event.y=edge.y+(x-edge.x)*edge.m
       j++
    }
    active.length=events.length=j
    events.sort((a,b)=>a.y-b.y)
    let prior=0
    for(const e of events){
       if((count[0]>0)!==(count[1]>0)){
          const h=e.y-prior
          changed+=h
          let at=prior
          for(const b of boxes){
             if(b[3]<=at||b[1]>=e.y)continue
             outside+=Math.max(0,b[1]-at)
             at=Math.max(at,b[3])
          }
          outside+=Math.max(0,e.y-at)
       }
       const group=ctx[e.id]
       count[group.side]+=group.odd?-1:1
       group.odd=!group.odd
       prior=e.y
    }
    validate(count[0]===0&&count[1]===0)
 }
 return {estimatedMM2:round(changed*step),outsideMM2:round(outside*step)}
}
export function inspectFills(before,after,plan){
 const report=[]
 const cap={n:0,inc(n){this.n+=n;check(this.n<=450000,'铺铜弧线过多，需人工复查')}}
 const bounds=plan.route.shell.rect
 check(plan.copper.regions.length<=80,'铜区过多，需人工复查')
 const budget=Date.now()+2600
 for(const plane of plan.copper.regions){
    const regions=plan.route.groups.filter(g=>g.layer===plane.layer).map(g=>g.region).sort((a,b)=>a[1]-b[1])
    const base={id:plane.id,net:plane.net,layer:plane.layer}
    try{
       check(Date.now()<budget,'积分时间超限')
       const pair=[before,after].map(d=>contours(d,plane,cap,bounds))
       report.push({...base,known:true,...integrate(pair,regions)})
    }catch(e){
       report.push({...base,known:false,reason:e.message.slice(0,100)})
    }
 }
 return {algorithm:'vertical-strips.1',stepUM:step*1000,arcChordUM:gap*1000,manualReview:true,report}
}
