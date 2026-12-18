// npm run verify:upgrade. All files are disposable teaching data under lab/runs.
Object.assign(process.env,{BOARDPILOT_OFFLINE:'1',BOARDPILOT_EDA:'off',BOARDPILOT_CODEX:'off',BOARDPILOT_NO_BROWSER:'1'})
for(const key of ['DATA','PROFILE','INSTALLS','CATALOG_PORT','PAIR_QUOTES','WB_GATEWAY','ARM_BIN','CODEX_TEST'])delete process.env['BOARDPILOT_'+key]
const {folder,logs,write,version,dir}=await import('./helpers.mjs')
const {verifyFolder,bundle}=await import('../../server/updates/release.mjs')
const {inheritance,paths,failures,conversion}=await import('./history.mjs')
const {interaction}=await import('./interaction.mjs')
const all={inheritance,paths,failures,conversion,interaction}
if(process.argv.includes('recovery'))all.recovery=(await import('./recovery.mjs')).recovery
const requested=process.argv.slice(2)
console.log('evidence',folder)
try{
  verifyFolder(dir,version)
  logs.build=bundle()
  logs.groups=requested.length?requested:Object.keys(all)
  for(const key of logs.groups)await all[key]()
  logs.pass=true
}catch(e){
  logs.pass=false
  logs.error=e.message.slice(0,600)
  throw e
}finally{
  write('result',logs)
  console.log(logs.pass?'PASS':'FAIL',logs.checks.length,[...new Set(logs.checks.map(t=>t[0]))].sort().join('/'),folder)
}
