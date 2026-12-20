// The same decision is used for presentation, authorization, dispatch and
// accepting results. No identity or secret from the dedicated profile is public.
import {body} from './ledger.mjs'
import {currentCodex} from './account-view.mjs'
export function policy(db,env=process.env){
 const allowed=env.BOARDPILOT_OFFLINE!=='1'&&env.BOARDPILOT_CODEX!=='off'&&
   (!env.BOARDPILOT_CODEX_CHAT||env.BOARDPILOT_CODEX_CHAT==='preview')
 const opted=db.option('codex.text.enabled',env.BOARDPILOT_CODEX_CHAT==='preview')===true
 const enabled=allowed&&opted
 return {allowed,enabled,canProbe:enabled&&env.BOARDPILOT_CODEX_TOOLS==='preview',
    resume:enabled&&env.BOARDPILOT_CODEX_RESUME==='preview'}
}
export function evaluateConnection({allowed,enabled,canProbe,host,account,tool,now=Date.now()}){
 const ordinary=!!(account&&host?.alias&&host?.account===account&&host?.version&&host.status==='ready')
 const ready=!!(allowed&&enabled&&ordinary&&host.model)
 const current=!!tool&&now>=tool.at&&now-tool.at<300000
 const signedIn=!!(current&&tool.login&&tool.ref)
 const matched=!!(ordinary&&signedIn&&tool.ref===account)
 const model=!!(matched&&tool.model===host.model&&tool.version===host.version&&(host.reasoningEffort||null)===(tool.effort||null))
 const isolated=!!(current&&tool.isolated&&Array.isArray(tool.inventory)&&tool.inventory.includes('find_objects'))
 const tools=!!(ready&&canProbe&&model&&isolated)
 const reason=!allowed?'当前策略禁止外发，未启用 Codex。可以继续本机核对。':!enabled?'尚未启用 Codex 对话。':
   host?.account&&!account?'Codex 账号凭证已过期或未确认，请重新检测连接。':
   host?.status==='auth'?'请在官方 Codex 客户端登录后重新检测。':
   !ready?'尚未确认 Codex 账号、版本和模型，请重新检测连接。':''
 const queryReason=tools?'可查本轮选中的资料。':!ready?reason:!canProbe?'查板尚未开放。可以只附选中的资料。':
   !tool?'查板工具还没有检测。':!current?'查板检测已过期。':!isolated?'当前版本或工具配置未通过隔离检查。':
   !signedIn?'专用账号尚未登录。可跳过，或在官方客户端单独授权后重试。':
   !matched?'两个账号不一致，查板已暂停。':!model?'专用工具的版本、模型或推理档位不匹配。':'查板不可用。'
 return {allowed,enabled,ready,reason,ordinary,canProbe,tools,queryReason,signedIn,matched,modelVerified:model,isolated,
   ...tools&&tool.dynamic===true?{dynamic:true}:{},inventory:isolated?tool.inventory:[],toolState:!canProbe?'off':!tool?'unchecked':!current?'expired':!isolated?'unsafe':
     !signedIn?'auth':!matched?'mismatch':!model?'model':'ready'}
}
export function connection(db,settings,tool){
 return evaluateConnection({...settings,account:currentCodex(db),host:body(db.data.providers.profile('codex')),tool})
}
export function measure(account,cap,expected,inventory){
 const supported=cap?.models?.some(m=>m.id===expected?.model&&(!expected?.reasoningEffort||m.efforts.includes(expected.reasoningEffort)))
 return {at:Date.now(),login:account?.kind==='chatgpt'&&account.loggedIn===true,ref:account?.ref,
    model:supported?expected.model:null,effort:supported?expected.reasoningEffort||null:null,version:account?.version,
    isolated:true,inventory}
}
