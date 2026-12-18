import React,{useLayoutEffect,useRef} from 'react'
import './padMarker.css'

const near=(x,y,eps=.02)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=eps

// The renderer has its own component instances. Never search for a pad by number alone.
export function renderedPad(frame,controller,drawing,focus){
  const pad=focus?.pad,api=controller?.api
  const ctx=api?.getContext(),shell=frame?.contentWindow?.__ev?.shell
  if(!pad||!drawing||!shell?.camera?.setView||!Array.isArray(shell.objects)||
     pad.source!==controller.key||pad.source!==drawing.key||pad.geometry!==drawing.pcbHash||
     drawing.projectId!==ctx.projectId||drawing.revision!==ctx.revision||pad.doc!==drawing.docId||
     ctx.currentDocument?.id!=='pcb:'+pad.doc||focus.id!==pad.component||
     focus.pin!==pad.number||focus.line!==pad.linkLine)return null
  const id=pad.component+'::pad:'+pad.id
  const objects=shell.objects.filter(v=>v.kind==='pad'&&v.id===id)
  if(objects.length!==1)return null
  const object=objects[0],record=object.rec,data=record?.data,box=object.bbox
  if(!box||!object.node?.getBounds||record?.type!=='PAD'||record.id!==pad.id||record.lineNo!==pad.padLine||
     data?.netName!==pad.net||String(data.num)!==pad.number||data.layerId!==pad.layer||
     String(object.layerKey)!==String(pad.layer)||data.defaultPad?.padType!==pad.shape||
     !near((box.minX+box.maxX)/2,pad.x)||!near((box.minY+box.maxY)/2,-pad.y))return null
  return {object,shell,pad,scene:shell.currentRoot,objects:shell.objects}
}

export function centerPad({shell,pad},previous){
  const c=shell.camera,w=c.el.clientWidth,h=c.el.clientHeight
  if(!w||!h)return
  // A programmatic camera.setView does not set this flag. Without it the viewer's
  // ResizeObserver can fit the whole board after the code panel finishes laying out.
  if(typeof shell.userView==='boolean')shell.userView=true
  if(previous){
    const {cx,cy,scale}=previous
    // Keep the exact user view between adjacent targets, including manual zoom and pan.
    if(Math.abs(pad.x-cx)*scale<w/2-6&&Math.abs(-pad.y-cy)*scale<h/2-6){
      c.setView(previous)
      return
    }
  }
  const wide=Math.max(pad.width,pad.height)
  const scale=Math.min(w/(wide*2.9),h/(wide*2),5)
  c.setView({scale,cx:pad.x,cy:-pad.y})
}

// A transparent, non-interactive overlay, separate from the viewer annotation scene.
// Use the painted shape's own bounds. Check its center independently against the
// original PCB coordinates and camera every time the viewer transform changes.
export function PadMarker({target,focus,token,onState}){
  const node=useRef()
  useLayoutEffect(()=>{
    const {object,shell,pad,scene,objects}=target,c=shell.camera,mark=node.current
    let frame=0,prior=null,last=''
    const show=state=>{
      mark.hidden=state!=='ready'
      if(last!==state){last=state;onState({token,state})}
    }
    function update(){
      frame=requestAnimationFrame(update)
      if(!mark.isConnected)return
      const layer=String(pad.layer)
      if(shell.camera!==c||shell.currentRoot!==scene||shell.objects!==objects||!object.node?.parent||
        object.rec?.data?.netName!==pad.net||object.rec?.id!==pad.id||object.rec?.lineNo!==pad.padLine||
        String(object.rec?.data?.num)!==pad.number){
        prior=null
        return show('unconfirmed')
      }
      if(shell.layerVisible?.get(layer)===false||shell.primVisible?.get('pad')===false||!object.node.visible){
        prior=null
        return show('hidden')
      }
      const {tx,ty,scale}=c,host=c.el.getBoundingClientRect()
      const state=[tx,ty,scale,host.left,host.top,host.width,host.height]
      if(prior&&state.every((v,i)=>v===prior[i]))return
      // Camera uses CSS pixels and native Y down. Do not double-apply devicePixelRatio.
      const b=object.node.getBounds('box','world'),x=b.x+b.width/2,y=b.y+b.height/2
      if(!near(x,tx+pad.x*scale,.6)||!near(y,ty-pad.y*scale,.6)||
        !near(b.width,pad.width*scale,.6)||!near(b.height,pad.height*scale,.6)){
        prior=null
        return show('unconfirmed')
      }
      prior=state
      if(x<0||y<0||x>=host.width||y>=host.height)return show('outside')
      const small=Math.min(b.width,b.height)<5
      const dx=Math.min(3,Math.min(b.width,b.height)*.1)
      mark.style.width=(b.width+2*dx)+'px'
      mark.style.height=(b.height+2*dx)+'px'
      mark.style.transform='translate3d('+(host.left+b.x-dx)+'px,'+(host.top+b.y-dx)+'px,0)'
      mark.dataset.edge=x+b.width/2+125<host.width?'right':x-b.width/2>125?'left':'none'
      mark.dataset.small=String(small)
      show('ready')
    }
    update()
    return()=>cancelAnimationFrame(frame)
  },[target,token,onState])
  return <div className="bpPadOverlay" aria-hidden="true">
    <div hidden ref={node} className="bpPadMark" data-pad={target.pad.id} data-pin={focus.pin} data-shape={target.pad.shape}>
      <i className="bpPadCenter"/>
      <span>{focus.ref}.{focus.pin} · {target.pad.net}</span>
    </div>
  </div>
}
