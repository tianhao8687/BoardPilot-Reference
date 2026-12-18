// Manual, local compatibility probe. No stored profile, project, login or turn.
// Each startup imports the workbench transport in a fresh process.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {basename,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync,symlinkSync,cpSync,realpathSync} from 'node:fs'
import {verifiedProgram,edition} from '../../server/agents/tool-home.mjs'
const file=fileURLToPath(import.meta.url)
if(!process.argv[2]){
  assert.equal(process.env.BOARDPILOT_OFFLINE,'1')
  const system=process.env.SystemRoot
  const exe=verifiedProgram(realpathSync.native(process.env.BP_PROBE_EXE||
    execFileSync(join(system,'System32','where.exe'),['codex.exe'],{windowsHide:true,encoding:'utf8'}).split(/\r?\n/)[0].trim()))
  const out=mkdtempSync(resolve('lab/runs/probe-'))
  console.log('evidence',out)
  const launch=(group,run)=>{
    const profile=join(out,group),temp=join(profile,'tmp'),cwd=join(profile,'empty'),ordinary=join(profile,'unused'),root=join(profile,'tool')
    for(const d of [temp,cwd,ordinary,root])mkdirSync(d,{recursive:true})
    const env={SystemRoot:system,windir:system,PATH:join(system,'System32'),COMSPEC:join(system,'System32','cmd.exe'),
      USERPROFILE:profile,HOME:profile,LOCALAPPDATA:profile,APPDATA:profile,TEMP:temp,TMP:temp,CODEX_HOME:ordinary,
      BOARDPILOT_CODEX:exe,BOARDPILOT_CODEX_CHAT:'preview',BOARDPILOT_CODEX_TOOLS:'preview',BOARDPILOT_CODEX_TOOLS_HOME:root,
      BP_PROBE_OUTPUT:out}
    execFileSync(process.execPath,[file,group,String(run)],{cwd,env,windowsHide:true,timeout:30000,stdio:'inherit'})
    return JSON.parse(readFileSync(join(out,group+'-'+run+'.json'),'utf8'))
  }
  const records=['one','two'].flatMap(g=>[1,2,3].map(i=>launch(g,i)))
  assert.equal(new Set(records.map(r=>r.pid)).size,6)
  const legacy=launch('managed',0)
  assert(legacy.after.some(n=>n.endsWith('/SKILL.md')))
  const old=launch('managed',1)
  const rejected=[]
  for(const [name,path] of Object.entries({sameName:'skills/.system/skill-creator/SKILL.md',
     script:'skills/.system/skill-creator/scripts/other.py',config:'config.toml',hidden:'.codex/config.toml',
     instructions:'AGENTS.md',hook:'hooks.json',plugin:'plugins/other/plugin.json',extra:'mcp_servers.json',
     link:'skills/.system/redirect',helper:'tmp/arg0-windows/codex-arg0abcdef/applypatch.bat'})){
    const root=join(out,name,'tool'),target=join(root,path)
    cpSync(join(out,'managed','tool'),root,{recursive:true})
    mkdirSync(resolve(target,'..'),{recursive:true})
    if(name==='link')symlinkSync(join(out,'one','tool'),target,'junction')
    else writeFileSync(target,'unexpected')
    rejected.push(launch(name,'reject'))
  }
  writeFileSync(join(out,'result.json'),JSON.stringify({edition,records,old,rejected,modelTurns:0},null,2))
  console.log('15-01',records.length,'sterile starts, legacy managed assets verified,',rejected.length,'rejected. Model turns 0.')
}else{
  const [group,run]=process.argv.slice(2),root=process.env.BOARDPILOT_CODEX_TOOLS_HOME,out=process.env.BP_PROBE_OUTPUT
  assert.equal(join(out,group,'empty'),process.cwd())
  assert.equal(root,join(out,group,'tool'))
  assert.equal(basename(out).startsWith('probe-'),true)
  const {CodexTransport,queryTransport}=await import('../../server/agents/codex-transport.mjs')
  const {openChannel}=await import('../../server/agents/query-channel.mjs')
  const list=()=>readdirSync(root,{recursive:true}).map(n=>n.replaceAll('\\','/')).sort()
  const methods=[],entry={group,run,pid:process.pid,root:realpathSync.native(root),before:run==='reject'?null:list(),methods,turns:0}
  const raw=CodexTransport.prototype.send
  CodexTransport.prototype.send=function(x){
    if(x.method){
      methods.push(x.method)
      assert(['initialize','initialized','account/read','skills/list','config/read','mcpServerStatus/list'].includes(x.method))
      if(x.method==='account/read')assert.equal(x.params.refreshToken,false)
    }
    return raw.call(this,x)
  }
  const channel=await openChannel({dialog:{instance:'probe'},tools:{version:1,names:['find_objects','get_material','estimate_material']}},
    ()=>assert.fail('No queries'),()=>assert.fail('No grant'))
  let client
  try{
    if(run==='reject'){
      await assert.rejects(()=>queryTransport(process.cwd(),channel),/SCOPE_DENIED/)
      assert.equal(methods.length,0)
      entry.denied='SCOPE_DENIED before initialization'
    }else{
      if(run==='0'){
        client=new CodexTransport({cwd:process.cwd(),emptyHome:root,extra:['features.hooks=false','cli_auth_credentials_store="file"','analytics.enabled=false','check_for_update_on_startup=false']})
        assert.equal((await client.init()).loggedIn,false)
      }else{
        const result=await queryTransport(process.cwd(),channel)
        client=result.client
        assert.equal(client.version,edition.version)
        assert.equal(result.account.loggedIn,false)
        assert.equal(result.account.requiresAuth,true)
        assert.equal(channel.linked,true)
        const {config}=await client.request('config/read',{includeLayers:false})
        entry.checked={version:client.version,login:'AUTH_REQUIRED',hosts:Object.keys(config.mcp_servers),
          tools:channel.tools.map(t=>t.name),skills:config.skills.bundled.enabled,hooks:config.features.hooks,web:config.web_search}
      }
    }
  }finally{
    channel.close()
    if(client&&client.proc.exitCode===null&&client.proc.signalCode===null){
      const done=once(client.proc,'close');client.close();await done
    }
  }
  if(run!=='reject'){
    entry.after=list()
    if(group!=='managed')assert(!entry.after.some(n=>n.startsWith('skills')))
  }
  writeFileSync(join(out,group+'-'+run+'.json'),JSON.stringify(entry,null,2))
}
