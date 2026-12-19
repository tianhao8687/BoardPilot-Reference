// One print-mode process, one explicitly assigned session, one logical turn.
// Only bounded complete JSON records can change the state of this receiver.
import {check} from '../../core/sources.mjs'
import {jsonHash} from './facts.mjs'

const invalid='VERIFY_FAILED · Claude Code 回执不完整或不能归入本轮。'
const denied='SCOPE_DENIED · Claude Code 的实际工具或运行设置与本轮授权不同。'
const identity=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,160}$/.test(v)
const empty=value=>Array.isArray(value)&&!value.length
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const count=v=>Number.isSafeInteger(v)&&v>=0
// Advisory cache noise in 2.1.353. Never use it to open the send gate.
export function invalidation(frame,session){
  if(frame.type!=='system'||frame.subtype!=='ui_invalidate')return false
  check(frame.session_id===session&&identity(frame.uuid)&&
    Object.keys(frame).every(k=>['type','subtype','event','uuid','session_id','written_at'].includes(k)),invalid)
  return true
}
export function checkControl(r,request,config){
  check(r?.subtype==='success'&&r.request_id===request&&object(r.response),invalid)
  const m=r.response
  check((!('claude_code_version' in m)||m.claude_code_version===config.version)&&
    (!('current_permission_mode' in m)||m.current_permission_mode==='dontAsk')&&
    (!('session_id' in m)||m.session_id===config.session)&&
    ['commands','agents'].every(k=>empty(m[k]))&&
    ['plugins','skills','tools','hooks','mcp_servers','slash_commands'].every(k=>!(k in m)||empty(m[k])),denied)
}
export class LineReader{
  decoder=new TextDecoder('utf-8',{fatal:true})
  tail=''
  bytes=0
  frames=0
  constructor(consume){this.consume=consume}
  push(data){
    this.bytes+=data.byteLength
    check(this.bytes<=8*1024*1024,invalid)
    this.tail+=this.decoder.decode(data,{stream:true})
    let end
    while((end=this.tail.indexOf('\n'))>=0){
      const line=this.tail.slice(0,end).trim()
      this.tail=this.tail.slice(end+1)
      if(line)this.record(line)
    }
    check(this.tail.length<=524288,invalid)
  }
  record(line){
    check(++this.frames<=12000&&line.length<=524288,invalid)
    let row
    try{row=JSON.parse(line)}catch{throw Error(invalid)}
    check(object(row),invalid)
    this.consume(row)
  }
  finish(){
    this.tail+=this.decoder.decode()
    if(this.tail.trim())this.record(this.tail.trim())
    this.tail=''
  }
}
export function checkInit(frame,config){
  const {model,session,tools,version,workspace}=config
  check(frame.type==='system'&&frame.subtype==='init'&&frame.session_id===session&&frame.model===model&&
    frame.claude_code_version===version&&frame.cwd===workspace&&frame.apiKeySource==='ANTHROPIC_API_KEY'&&
    frame.permissionMode==='dontAsk'&&!frame.parent_tool_use_id,denied)
  const actual=frame.tools
  check(Array.isArray(actual)&&actual.length===tools.length&&actual.every(x=>tools.includes(x))&&
    new Set(actual).size===actual.length&&empty(frame.plugins)&&empty(frame.skills)&&
    ['agents','plugin_errors','hooks','slash_commands'].every(k=>!(k in frame)||empty(frame[k])),denied)
  const hosts=frame.mcp_servers
  check(Array.isArray(hosts)&&(tools.length?hosts.length===1&&hosts[0]?.name==='boardpilot'&&hosts[0].status==='connected':!hosts.length),denied)
}
export class ClaudeStream{
  seen=new Map()
  ids=new Map()
  tools=new Map()
  result=null
  started=false
  progress=0
  sequence=0
  constructor(config,notify=(_type,_payload)=>{}){
    this.config=config
    this.notify=notify
    this.reader=new LineReader(frame=>this.accept(frame))
  }
  push(data){this.reader.push(data)}
  deliver(type,data={}){
    this.notify(type,{...data,seq:this.sequence})
  }
  accept(frame){
    this.sequence++
    if(frame.uuid!==undefined){
      check(identity(frame.uuid),invalid)
      const previous=this.seen.get(frame.uuid),sum=jsonHash(frame)
      if(previous){check(previous===sum,invalid);return}
      this.seen.set(frame.uuid,sum)
    }
    check(!this.result,invalid)
    if(invalidation(frame,this.config.session))return
    if(frame.type==='control_response'){
      check(!('session_id' in frame)||frame.session_id===this.config.session,invalid)
      check(frame.response?.subtype==='success'&&identity(frame.response.request_id),invalid)
      this.deliver('response',{value:frame.response})
      return
    }
    check(frame.session_id===this.config.session&&!frame.parent_tool_use_id,invalid)
    if(frame.type==='system'&&frame.subtype==='init'){
      check(!this.started,invalid)
      checkInit(frame,this.config)
      this.started=true
      this.deliver('accepted')
      return
    }
    check(this.started,invalid)
    if(frame.type==='stream_event')return this.partial(frame.event)
    if(frame.type==='assistant'){
      const m=frame.message
      check(identity(m?.id)&&Array.isArray(m.content)&&m.content.length<=128&&m.role==='assistant'&&
        m.model===this.config.model&&!frame.error,invalid)
      const previous=this.ids.get(m.id),hash=jsonHash(m.content)
      if(previous){check(previous===hash,invalid);return}
      this.ids.set(m.id,hash)
      let text=''
      for(const block of m.content){
        if(block.type==='text'&&typeof block.text==='string')text+=block.text
        else if(block.type==='tool_use'){
          check(this.config.tools.includes(block.name)&&identity(block.id)&&object(block.input)&&!this.tools.has(block.id),denied)
          this.tools.set(block.id,{name:block.name,done:false})
          this.deliver('toolRequested',{id:block.id,name:block.name,input:block.input})
        }else check(['thinking','redacted_thinking'].includes(block.type),invalid)
      }
      check(text.length<=160000,invalid)
      this.last=text.trim()?{item:m.id,text}:null
      this.partialText=''
      return
    }
    if(frame.type==='user'){
      check(Array.isArray(frame.message?.content)&&frame.message.content.length>0,invalid)
      for(const block of frame.message.content){
        const tool=this.tools.get(block.tool_use_id)
        check(block.type==='tool_result'&&tool&&!tool.done,invalid)
        tool.done=true
        this.deliver('toolReturned',{id:block.tool_use_id,name:tool.name,failed:!!block.is_error})
      }
      return
    }
    if(frame.type==='result'){
      check(identity(frame.uuid)&&typeof frame.is_error==='boolean',invalid)
      const cost=frame.total_cost_usd??null
      const input=frame.usage?.input_tokens,output=frame.usage?.output_tokens
      check(cost===null||Number.isFinite(cost)&&cost>=0,invalid)
      const total=count(input)&&count(output)&&count(input+output)?input+output:null
      this.deliver('usage',{cost,totalTokens:total})
      if(frame.subtype==='error_max_budget_usd'||cost!==null&&cost>this.config.limit){
        this.result={state:'failed',reason:'BUDGET · 本轮估算已达费用限制，未追加。',budget:true}
      }else if(frame.is_error){
        check(['error_during_execution','error_max_turns','error_max_structured_output_retries','error_interrupted'].includes(frame.subtype),invalid)
        this.result=frame.subtype==='error_interrupted'&&this.stopping?
          {state:'interrupted',reason:'已确认本轮中断。'}:
          {state:'failed',reason:'Claude Code 报告本轮失败，未重发。'}
      }else{
        check(frame.subtype==='success'&&this.last&&frame.result===this.last.text&&
          Array.from(this.tools.values()).every(t=>t.done)&&
          (!frame.stop_reason||frame.stop_reason==='end_turn')&&(!frame.permission_denials||empty(frame.permission_denials)),invalid)
        this.result={state:'returned',text:this.last.text,item:this.last.item,nativeResult:frame.uuid}
      }
      this.deliver('result',{state:this.result.state})
      return
    }
    check(frame.type==='rate_limit_event'&&frame.rate_limit_info?.status==='allowed',invalid)
  }
  partial(e){
    check(object(e),invalid)
    if(e.type==='message_start'){
      check(identity(e.message?.id),invalid)
      this.item=e.message.id;this.partialText='';return
    }
    if(e.type==='content_block_start'){
      if(e.content_block?.type==='tool_use')check(this.config.tools.includes(e.content_block.name),denied)
      return
    }
    if(e.type==='content_block_delta'){
      if(e.delta?.type==='text_delta'){
        check(this.item&&typeof e.delta.text==='string',invalid)
        this.partialText+=e.delta.text
        this.progress++
        check(this.partialText.length<=160000,invalid)
        this.deliver('textDelta',{item:this.item,progress:this.progress,text:this.partialText.slice(-4000)})
      }else check(['input_json_delta','thinking_delta','signature_delta'].includes(e.delta?.type),invalid)
      return
    }
    check(['message_stop','message_delta','content_block_stop'].includes(e.type),invalid)
  }
  finish(code){
    this.reader.finish()
    if(!this.result||code!==0&&this.result.state==='returned')return {state:'unknown',reason:'本机已断开，远端结果未知。'}
    return this.result
  }
}
