// Bounded to this window. No project files, rendered scenes or source text are cached here.
export function remember(map,key,snapshot){
  if(!snapshot)return
  map.delete(key)
  map.set(key,snapshot)
  if(map.size>48)map.delete(map.keys().next().value)
}
export function captureView(iframe,controller,parts){
  const shell=iframe?.contentWindow?.__ev?.shell
  const camera=shell?.camera
  if(!controller||!camera?.getView||!iframe.clientWidth||!iframe.clientHeight)return null
  const doc=controller.api.getContext().currentDocument?.id
  const view=camera.getView()
  if(!doc||![view.scale,view.cx,view.cy].every(Number.isFinite))return null
  const selected=shell.selected
  const explicit=selected?.rec?.designator||selected?.rec?.ref||selected?.label
  const ref=parts?.find(v=>selected?.kind==='component'&&v.id===selected.id)?.ref||
    parts?.find(v=>v.ref===explicit)?.ref
  const selection=selected?{kind:selected.kind,id:selected.id}:null
  return {key:controller.key,doc,view,ref,selection,layers:controller.api.listLayers().map(({id,visible})=>({id,visible}))}
}
export function restoreView(iframe,controller,prior){
  const camera=iframe?.contentWindow?.__ev?.shell?.camera
  if(!camera?.setView||prior?.key!==controller.key||prior.doc!==controller.api.getContext().currentDocument?.id)return false
  const actual=new Map(controller.api.listLayers().map(v=>[v.id,v.visible]))
  for(const layer of prior.layers){
    if(actual.has(layer.id)&&actual.get(layer.id)!==layer.visible)controller.api.setLayerVisible(layer.id,layer.visible)
  }
  const shell=iframe.contentWindow.__ev.shell
  if(Object.hasOwn(prior,'selection')&&shell.select&&Array.isArray(shell.objects)){
    const sel=prior.selection
    const matches=sel?shell.objects.filter(v=>v.kind===sel.kind&&v.id===sel.id):[]
    const object=matches.length===1?matches[0]:null
    if((shell.selected||null)!==object)shell.select(object)
  }
  // A restored view is explicit even if the initial view was obtained with Fit.
  // Otherwise the viewer's own observer may immediately fit the entire board.
  if(typeof shell.userView==='boolean')shell.userView=true
  camera.setView(prior.view)
  return true
}
