// Fast JS/JSX guard. It checks syntax, undeclared variables and call arity.
// This is not a TypeScript migration or a replacement for browser checks.
import ts from 'typescript'
import {readdirSync,readFileSync,existsSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {unzipSync} from 'fflate'
import {sha} from '../server/eda.mjs'
import assert from 'node:assert/strict'
const folders=['src','core','server','services/workbuddy'].filter(d=>existsSync(d))
const roots=folders.flatMap(d=>readdirSync(d,{recursive:true}).filter(n=>/\.(mjs|jsx|js)$/.test(n)&&!/(?:^|[\\/])(?:node_modules|vendor)(?:$|[\\/])/.test(n)).map(n=>join(d,n).replaceAll('\\','/'))).sort()
const options={allowJs:true,checkJs:true,noEmit:true,noResolve:true,skipLibCheck:true,target:ts.ScriptTarget.ESNext,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext}
const codes=new Set([2304,2448,2451,2454,2552,2300,2588,2308,2374,2554,18004,2561])
// Only functions stringified and evaluated by the EDA host have these two globals.
const cli={
 'server/desktop.mjs':['readCanvas'],
 'server/eda.mjs':['identify','changeTab','inspectSheet','inspectPcb','readManufacturing','writeGuarded'],
 'server/native/bridge.mjs':['openBoard','readBoard','moveOne','saveCopy','rebuildCopper'],
 'server/native/schematic.mjs':['inspectSheet','updateSheet','updatePCBNetlist'],
 'server/routing/line-api.mjs':['moveTrack'],
 'server/selection.mjs':['selectedObjects']
}
function inspect(files,read){
 const host=ts.createCompilerHost(options)
 if(read){
   const original=host.readFile
   host.readFile=p=>read(p)??original(p)
 }
 const program=ts.createProgram(files,options,host)
 let inEditor=0
 const errors=[]
 const diagnostics=[...program.getSyntacticDiagnostics(),...program.getSemanticDiagnostics().filter(d=>codes.has(d.code))]
 for(const d of diagnostics){
    const name=d.file.fileName.replaceAll('\\','/')
    const item=ts.getTokenAtPosition(d.file,d.start)
    if(d.code===2304&&['eda','__CLI__'].includes(item.getText(d.file))&&
      ts.findAncestor(item,x=>ts.isFunctionDeclaration(x)&&cli[name]?.includes(x.name?.text))){inEditor++;continue}
    errors.push({file:name,line:d.file.getLineAndCharacterOfPosition(d.start).line+1,code:d.code,message:ts.flattenDiagnosticMessageText(d.messageText,' ').slice(0,150)})
 }
 return {files:files.length,inEditor,errors}
}
const audit={at:new Date().toISOString(),typescript:ts.version,command:'npm run check:names',source:sha(JSON.stringify(roots.map(f=>[f,sha(readFileSync(f))]))),...inspect(roots)}
console.log(audit.files,'source files,',audit.inEditor,'editor-only references,',audit.errors.length,'issues')
if(audit.errors.length){console.error(audit.errors.slice(0,10));process.exitCode=1}
