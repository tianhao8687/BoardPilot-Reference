// A controller named in an instruction is a constraint, not a preference.
// Network numbers alone never prove which MCU peripheral is connected.
export function requestedBus(source=''){
 const s=source.normalize('NFKC').toUpperCase()
 const controllers=new Set(),nets=new Set()
 for(const m of s.matchAll(/(?:^|[^A-Z0-9])I\s*2\s*C[\s_-]*(\d+)(?![A-Z0-9])/g))
    controllers.add('I2C'+m[1])
 for(const m of s.matchAll(/(?:^|[^A-Z0-9])(SCL|SDA)([_-]?\d+)(?![A-Z0-9])/g))
    nets.add(m[1]+m[2])
 return {controllers:[...controllers],nets:[...nets]}
}
export function busIssue(source,scope,firmware,nets){
 const want=requestedBus(source)
 const ctl=want.controllers[0]
 const active=[...new Set(firmware.map(f=>f.controller?.toUpperCase()).filter(Boolean))]
 if(want.controllers.length>1)return '原文同时提及 '+want.controllers.join('、')+'，请拆成单条总线委托'
 if(ctl&&scope.controller&&ctl!==scope.controller)
    return '原文指定 '+ctl+'，选区为 '+scope.controller+'，请核对控制器'
 const selected=ctl||scope.controller
 if(selected&&active.some(c=>c!==selected))
    return '要求 '+selected+'，固件配置为 '+active.join('、')+'，请重新选择构建目标'
 if(active.length>1)return '固件涉及多个控制器，请只选一个'
 if(ctl&&!active.length)return '原文指定 '+ctl+'，尚未从当前固件配置确认该控制器'
 const names=nets.map(n=>n.name.toUpperCase())
 const missing=want.nets.filter(n=>!names.includes(n))
 if(missing.length)return '原文指定 '+missing.join('、')+'，当前网络选区与要求不符'
 return null
}
