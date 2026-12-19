// Rechecking a completed group is a new local comparison. It neither
// changes the original receipt nor revives any provider capability.
import {check} from '../../core/sources.mjs'
import {body,findReq} from './ledger.mjs'
import {branches,reduction,denied,wrong} from './branch-guard.mjs'
import {canSeeJob,identities} from './account-view.mjs'

export function previousRoute(db,p,thread,d){
 const parent=findReq(db,p.id,d.origin)
 check(parent.thread===thread&&parent.group?.kind==='check'&&parent.group.proof===d.proof&&parent.group.routeFiles,denied)
 const {jobs}=branches(db,parent),access=identities(db)
 check(jobs.every(j=>canSeeJob(j,access)),denied)
 const summary=reduction(parent,jobs,true)
 check(summary?.route&&db.data.events.attemptHistory(p.id,jobs[0].id)
    .some(e=>e.kind==='group.reduced'&&body(e).key===summary.key),wrong)
 const ref=jobs[0].sources[0].ref
 const old={...summary.route,files:parent.group.routeFiles,variant:ref.variant,state:summary.state,target:parent.group.routeTarget}
 return {projectId:p.id,board:ref.board,refs:[ref],reply:{routes:[{...old,proof:ref.proof}]}}
}
