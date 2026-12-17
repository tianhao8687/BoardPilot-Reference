// Explicit offline mode for a source checkout. No installed EDA or Agent is required.
process.env.BOARDPILOT_OFFLINE='1'
process.env.BOARDPILOT_EDA='off'
process.env.BOARDPILOT_CODEX='off'
for(const key of ['CATALOG_PORT','PAIR_QUOTES','WB_GATEWAY','ARM_BIN','CODEX_TEST'])delete process.env['BOARDPILOT_'+key]
if(process.argv.includes('--selfcheck')){
  const {scenarios}=await import('./selfcheck.mjs')
  const {readFileSync,readdirSync}=await import('node:fs')
  const {join}=await import('node:path')
  const {sha}=await import('../server/eda.mjs')
  const paths=['package.json','package-lock.json','scripts/selfcheck.mjs',...['src','server','dist','core','fixtures'].flatMap(dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name).replaceAll('\\','/')))].sort()
  await scenarios({version:JSON.parse(readFileSync('package.json')).version,sha256:sha(JSON.stringify(paths.map(f=>[f,sha(readFileSync(f))]))),files:paths.length})
}else await import('./launch.mjs')
