import {useLayoutEffect} from 'react'

// Keep only pointers and view settings. The draft itself remains in the thread database.
export function useContinuation(app,store,inspection,reader,composer){
  const desk=app.desk.current
  const {group,ui}=store
  useLayoutEffect(()=>{
    desk.checkpoint=async(projectChange=false)=>{
      const el=reader.current,field=composer.current
      if(!group||!el||!field||app.busy&&!projectChange||app.tools&&!projectChange)return null
      const rect=el.getBoundingClientRect()
      const first=[...el.querySelectorAll('[data-turn],[data-request]')].find(t=>t.getBoundingClientRect().bottom>rect.top)
      const peek=inspection.entry
      const article=peek?.trigger?.closest('[data-turn],[data-request]')
      const pointer=peek?.value&&peek.value.kind!=='participant'&&article?{
        turn:article.dataset.turn,request:article.dataset.request,
        link:[...article.querySelectorAll('.ixLink')].indexOf(peek.trigger),
        label:peek.trigger.textContent,items:peek.items,index:peek.index
      }:null
      const point={top:el.scrollTop,anchor:first?.dataset.turn||first?.dataset.request,
        offset:first?first.getBoundingClientRect().top-rect.top:0,stamp:group.stamp,source:group.source,
        start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,
        view:peek?inspection.original():inspection.capture.current?.(),pointer}
      if(desk.finishAnnotations&&!await desk.finishAnnotations())throw Error('图纸批注尚未保存，已暂停更新。')
      const state=await store.saveForSwitch()
      if(!state||state.thread!==group.thread.id||state.draft!==field.value||desk.current?.id!==state.thread)return null
      return {...state,point}
    }
    return ()=>{delete desk.checkpoint}
  })
  useLayoutEffect(()=>{
    const data=desk.continuation||group?.savedPoint
    if(!group||!ui||!data)return
    delete desk.continuation
    if(data.project!==app.p.id||data.thread!==group.thread.id||data.version!==group.thread.version)return
    const {point}=data
    const el=reader.current,field=composer.current
    if(!el||!field)return
    const safe=point.stamp===group.stamp&&point.source===group.source
    if(safe&&point.view)inspection.restore.current=point.view
    if(Number.isSafeInteger(point.start)&&Number.isSafeInteger(point.end))
      field.setSelectionRange(point.start,point.end,point.direction)
    const find=id=>[...el.querySelectorAll('[data-turn],[data-request]')].find(n=>id&&[n.dataset.turn,n.dataset.request].includes(id))
    const anchor=find(point.anchor)
    el.scrollTop=anchor?el.scrollTop+anchor.getBoundingClientRect().top-el.getBoundingClientRect().top-point.offset:point.top
    if(!safe||!point.pointer)return
    const {turn,request,items,index,label,link}=point.pointer
    const root=el.closest('.studio')||document.body
    let stopped=false,timer
    const restore=()=>{
      if(stopped||!el.isConnected)return
      const button=find(turn||request)?.querySelectorAll('.ixLink')[link]
      if(!button||button.textContent!==label)return
      if(point.view&&root.querySelector('.dDrawing:not(.dOff) .dOverlay'))return
      stop()
      inspection.inspect(button,items,index)
    }
    const observer=new MutationObserver(restore)
    function stop(){
      stopped=true;clearTimeout(timer);observer.disconnect()
      document.removeEventListener('pointerdown',stop,true)
      document.removeEventListener('keydown',stop,true)
    }
    document.addEventListener('pointerdown',stop,true)
    document.addEventListener('keydown',stop,true)
    observer.observe(root,{childList:true,subtree:true,attributes:true})
    timer=setTimeout(stop,6500)
    requestAnimationFrame(restore)
    return stop
  },[group?.thread.id])
  useLayoutEffect(()=>{
    if(!group?.draftTicket)return
    const field=composer.current,el=reader.current
    let pending
    const persist=()=>{
      const saved=store.savedPosition()
      if(!field||!el||!saved||saved.thread!==group.thread.id||desk.switching)return
      const point={start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,
        stamp:group.stamp,source:group.source,top:el.scrollTop,
        view:inspection.entry?inspection.original():inspection.capture.current?.()}
      app.api('rememberPosition',app.p.id,app.p.seq,{...saved,point}).catch(()=>{})
    }
    const later=()=>{clearTimeout(pending);pending=setTimeout(persist,520)}
    desk.rememberView=later
    window.addEventListener('pagehide',persist)
    field?.addEventListener('select',later)
    field?.addEventListener('keyup',later)
    field?.addEventListener('pointerup',later)
    el?.addEventListener('scroll',later)
    return ()=>{
      clearTimeout(pending)
      delete desk.rememberView
      window.removeEventListener('pagehide',persist)
      field?.removeEventListener('select',later)
      field?.removeEventListener('keyup',later)
      field?.removeEventListener('pointerup',later)
      el?.removeEventListener('scroll',later)
    }
  },[group?.thread.id,group?.stamp,group?.source,inspection.entry?.token])
}
