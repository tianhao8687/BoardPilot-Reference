import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {LineReader,checkInit,checkControl,invalidation} from './claude-stream.mjs'

// Only counters survive. Ignore cache notifications, never use help or a
// control acknowledgement as proof of the actual tools of a session.
export class Handshake{
  constructor(config,request){
    this.config=config
    this.request=request
    this.stats={notices:0,control:false,init:false,commands:null,agents:null,permission:null,actualTools:null,projectFrames:0}
  }
  accept(frame){
    const m=this.stats
    if(invalidation(frame,this.config.session)){m.notices++;return}
    if(frame.type==='control_response'&&!m.control&&!m.init){
      const r=frame.response,metadata=r?.response
      if(frame.session_id!==undefined&&frame.session_id!==this.config.session||
        r?.request_id!==this.request||r.subtype!=='success'||!metadata)throw Error('protocol')
      m.control=true
      for(const key of ['commands','agents']){
        if(Array.isArray(metadata[key]))m[key]=metadata[key].length
      }
      if(metadata.current_permission_mode==='dontAsk')m.permission='dontAsk'
      checkControl(r,this.request,this.config)
    }else if(frame.type==='system'&&frame.subtype==='init'&&m.control&&!m.init){
      checkInit(frame,this.config)
      m.actualTools=frame.tools.length
      m.init=true
    }else throw Error('protocol')
  }
  finish(error){
    const status=error?error.message?.startsWith('SCOPE_DENIED')?'restrictions':'protocol':
      this.stats.init?'compatible':'manifest'
    return {status,...this.stats}
  }
}

// This function has no message, project, transcript, bridge or account argument.
// Even if a client asks for a user turn, there is no code path that sends one.
export function controlOnly(file,spec,config){
  const request=randomUUID(),trial=new Handshake(config,request)
  const env={...spec.options.env,ANTHROPIC_BASE_URL:'http://127.0.0.1:0'}
  if(Object.keys(env).some(k=>/TOKEN|KEY|SECRET|CREDENTIAL|AUTH|PROXY/i.test(k)))throw Error('environment')
  return new Promise(resolve=>{
    const child=spawn(file,spec.args,{...spec.options,env})
    const reader=new LineReader(frame=>trial.accept(frame))
    let closing=false,result,kill
    const timer=setTimeout(()=>stop(),5500)
    function stop(error){
      if(closing)return
      closing=true
      result=trial.finish(error)
      clearTimeout(timer)
      child.stdin.end()
      kill=setTimeout(()=>child.kill(),500)
    }
    child.on('error',stop)
    child.stdin.on('error',stop)
    child.stdout.on('error',stop)
    child.stderr.on('error',stop)
    child.stderr.resume()
    child.stdout.on('data',part=>{
      if(closing)return
      try{
        reader.push(part)
        if(trial.stats.init&&!closing){reader.finish();stop()}
      }catch(error){stop(error)}
    })
    child.once('close',code=>{
      clearTimeout(timer)
      clearTimeout(kill)
      if(!closing){
        try{reader.finish()}catch(error){result=trial.finish(error)}
      }
      if(code!==0&&!result)result=trial.finish(Error('protocol'))
      resolve(result||trial.finish())
    })
    child.stdin.write(JSON.stringify({type:'control_request',request_id:request,
      request:{subtype:'initialize',hooks:{}}})+'\n')
  })
}
