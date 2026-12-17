export const saveZip=r=>saveChecked(r,'application/zip')
export async function saveChecked(r,mime='application/octet-stream'){
 const bytes=Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0))
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
 if(digest!==r.sha256)throw Error('下载摘要与工作台存档不一致，请重新核验')
 const link=document.createElement('a')
 link.download=r.name;link.href=URL.createObjectURL(new Blob([bytes],{type:mime}))
 link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
