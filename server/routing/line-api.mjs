// Fixed function sent to the selected CLI session. No arbitrary keys or code cross this boundary.
export async function moveTrack(){
 const {uuid,board,doc,id,layer,net,at,to,width}=__CLI__.args
 const api=eda.pcb_PrimitiveLine
 const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)*25.4<=1
 const fields=['startX','startY','endX','endY']
 async function verify(){
   const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
   const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
   const project=await eda.dmt_Project.getCurrentProjectInfo()
   const list=await eda.dmt_Board.getAllBoardsInfo()
   if(active?.uuid!==doc||active.parentProjectUuid!==uuid||pcb?.uuid!==doc||pcb.parentProjectUuid!==uuid||project?.uuid!==uuid||list?.filter(t=>t.uuid===board&&t.pcb?.uuid===doc).length!==1)throw Error('WRONG_DOCUMENT')
 }
 async function read(position,phase){
    let t=await api.get(id)
    if(!t&&phase==='after'){
       for(let i=0;i<10&&!t;i++){
          await new Promise(r=>setTimeout(r,120))
          await verify()
          t=await api.get(id)
       }
       if(!t){
          const all=await api.getAll()
          const v=all.filter(s=>s.getState_Net()===net&&s.getState_Layer()===layer&&
             (near(s.getState_StartX(),to.startX)&&near(s.getState_StartY(),to.startY)||
              near(s.getState_EndX(),to.endX)&&near(s.getState_EndY(),to.endY)))
          const result=v.map(s=>[s.getState_PrimitiveId(),s.getState_StartX(),s.getState_StartY(),s.getState_EndX(),s.getState_EndY()])
          throw Error('VERIFY_FAILED · after missing '+id+' count '+all.length+' connected '+JSON.stringify(result.slice(0,4)))
       }
    }
    if(!t||t.getState_PrimitiveId()!==id||t.getState_Layer()!==layer||t.getState_PrimitiveLock()!==false||t.getState_Net()!==net||Math.abs(t.getState_LineWidth()-width)>.000001)throw Error((phase==='before'?'STALE_BASE':'VERIFY_FAILED')+' · '+phase+' 线段标识、网络、线宽、锁定或图层不匹配 '+id+' '+JSON.stringify(t?[t.getState_PrimitiveId(),t.getState_Net(),t.getState_Layer(),t.getState_LineWidth(),t.getState_PrimitiveLock()]:null))
    const xy={startX:t.getState_StartX(),startY:t.getState_StartY(),endX:t.getState_EndX(),endY:t.getState_EndY()}
    if(!fields.every(k=>near(xy[k],position[k])))throw Error('VERIFY_FAILED · 线段端点与本次签收不同 '+id)
    return xy
 }
 await verify()
 const before=await read(at,'before')
 const changes={}
 for(const k of fields)if(at[k]!==to[k])changes[k]=to[k]
 if(!Object.keys(changes).length||!Object.values(changes).every(Number.isFinite))throw Error('SCOPE_DENIED · 无效路径')
 await verify()
 const result=await api.modify(id,changes)
 if(!result||result.getState_PrimitiveId()!==id)throw Error('VERIFY_FAILED · 原生修改未返回原 ID')
 const after=await read(to,'after')
 await verify()
 return {id,layer,net,before,after}
}
