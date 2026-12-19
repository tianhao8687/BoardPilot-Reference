// Stable, purpose-specific operations shared by workspace services.
export function repositories(driver, tx) {
  const query = (name, ...args) => {
    tx.guard()
    return driver.perform(name, args)
  }
  return {
    sessions: {
      insert(s) {
        return query('sessions.insert',s.slot,s.project,s.thread,s.provider,s.participant,s.purpose,s.lane,
          s.identity_key,s.profile_digest,s.scope_digest,s.route,s.generation,s.native_hash,s.opened)
      },
      link(j,slot,position,prior,ownership) {
        return query('sessions.link',j.id,j.request,slot,position,prior,j.epoch,ownership)
      },
      unlinked:()=>query('sessions.history'),
      generation:route=>query('sessions.generation',route).n,
      bound:attempt=>query('sessions.bound',attempt),
      latest:(project,thread,k)=>query('sessions.latest',project,thread,k.provider,k.participant,k.identity,k.lane,k.purpose),
      newest:slot=>query('sessions.newest',slot)?.attempt,
      native:key=>query('sessions.native',key)?.slot,
      identify:(slot,key)=>query('sessions.identify',key,slot,key),
      timeline:(project,thread)=>query('sessions.timeline',project,thread),
      switching:project=>query('sessions.switching',project),
      outline:(project,thread)=>query('sessions.outline',project,thread),
    },
    agenda: {
      verifiedSignalProjects() {
        return query('agenda.verifiedSignalProjects')
      },
      unknownAttempts() {
        return query('agenda.unknownAttempts')
      },
      nativeDecisions() {
        return query('agenda.nativeDecisions')
      },
    },
    attempts: {
      byId(id) {
        return query('attempts.byId', id)
      },
      unboundRemote(remote, account) {
        return query('attempts.unboundRemote', remote, account)
      },
      activeRemote(remote) {
        return query('attempts.activeRemote', remote)
      },
      returnedEvidence(project) {
        return query('attempts.returnedEvidence', project)
      },
      inProject(project, attempt) {
        return query('attempts.inProject', project, attempt)
      },
      save(run) {
        return query(
          'attempts.save',
          run.id,
          run.requirement,
          run.epoch,
          run.provider,
          run.state,
          run.remote || null,
          run.turn || null,
          run.account || null,
          run.input,
          JSON.stringify(run),
        )
      },
      latestForItem(item) {
        return query('attempts.latestForItem', item)
      },
      interrupted() {
        return query('attempts.interrupted')
      },
      byEpoch(item, epoch) {
        return query('attempts.byEpoch', item, epoch)
      },
      forItem(item) {
        return query('attempts.forItem', item)
      },
    },
    checks: {
      interrupted() {
        return query('checks.interrupted')
      },
      save(probe) {
        return query('checks.save', probe.id, probe.project, probe.state, JSON.stringify(probe))
      },
      latest(project) {
        return query('checks.latest', project)
      },
    },
    commands: {
      hashOf(id) {
        return query('commands.hashOf', id)
      },
      record(id) {
        return query('commands.record', id)
      },
      complete(id, project, op, digest, created, body) {
        return query('commands.complete', id, project, op, digest, created, JSON.stringify(body))
      },
    },
    copies: {
      forApproval(approval, project) {
        return query('copies.forApproval', approval, project)
      },
      inProgress(project) {
        return query('copies.inProgress', project)
      },
      stage(ticket, project, version, approval, digest) {
        return query('copies.stage', ticket, project, version, approval, digest)
      },
      check(ticket) {
        return query('copies.check', ticket)
      },
      publish(ticket) {
        return query('copies.publish', ticket)
      },
      interrupted() {
        return query('copies.interrupted')
      },
      quarantine(state, ticket) {
        return query('copies.quarantine', state, ticket)
      },
    },
    events: {
      recordOnce(project, request, attempt, at, kind, key, body) {
        return query('events.recordOnce', project, request, attempt, at, kind, key, body)
      },
      attemptHistory(project, attempt) {
        return query('events.attemptHistory', project, attempt)
      },
      since(project, thread, cursor) {
        return query('events.since', project, thread, cursor)
      },
    },
    firmware: {
      save(run) {
        return query('firmware.save', run.id, run.project, run.created, run.state, JSON.stringify(run))
      },
      find(project, id) {
        return query('firmware.find', project, id)
      },
      inReview(project) {
        return query('firmware.inReview', project)
      },
      interrupted() {
        return query('firmware.interrupted')
      },
      recent(project) {
        return query('firmware.recent', project)
      },
      buildInProgress() {
        return query('firmware.buildInProgress')
      },
      failed(project) {
        return query('firmware.failed', project)
      },
    },
    grants: {
      valid(attempt, project, now, digest) {
        return query('grants.valid', attempt, project, now, digest)
      },
      issue(id, project, attempt, digest, until) {
        return query('grants.issue', id, project, attempt, digest, until)
      },
      withdraw(at, attempt) {
        return query('grants.withdraw', at, attempt)
      },
    },
    native: {
      claimTarget:(key,next)=>query('native.claimTarget',key,JSON.stringify(next)),
      exchangeTarget:(key,old,next)=>query('native.exchangeTarget',JSON.stringify(next),key,JSON.stringify(old)),
      hasSplitReview(project, job) {
        return query('native.hasSplitReview', project, job)
      },
      plan(project, id) {
        return query('native.plan', project, id)
      },
      currentRevision(project) {
        return query('native.currentRevision', project)
      },
      unsettled(project) {
        return query('native.unsettled', project)
      },
      head(project) {
        return query('native.head', project)
      },
      headJob(project) {
        return query('native.headJob', project)
      },
      save(plan) {
        return query(
          'native.save',
          plan.id,
          plan.project,
          plan.state,
          plan.tree.pathKey,
          plan.created,
          plan.updated,
          JSON.stringify(plan),
        )
      },
      record(job, at, kind, body) {
        return query('native.record', job, at, kind, JSON.stringify(body))
      },
      lease(resource) {
        return query('native.lease', resource)
      },
      acquire(resource, job, generation, secret, expires) {
        return query('native.acquire', resource, job, generation, secret, expires)
      },
      release(resource, job, generation) {
        return query('native.release', resource, job, generation)
      },
      interrupted() {
        return query('native.interrupted')
      },
      history(job) {
        return query('native.history', job)
      },
      recent(project) {
        return query('native.recent', project)
      },
      leaseForJob(job) {
        return query('native.leaseForJob', job)
      },
      saveHead(project, job, digest) {
        return query('native.saveHead', project, job, digest)
      },
      hasLinkedOrder(project, initial) {
        return query('native.hasLinkedOrder', project, initial)
      },
      activeJob(project) {
        return query('native.activeJob', project)
      },
      removeHead(project) {
        return query('native.removeHead', project)
      },
    },
    projects: {
      revision(id) {
        return query('projects.revision', id)
      },
      list() {
        return query('projects.list')
      },
      read(id) {
        return query('projects.read', id)
      },
      events(project) {
        return query('projects.events', project)
      },
      record(project, time, kind, note, digest) {
        return query('projects.record', project, time, kind, note, digest)
      },
      update(json, next, project, expected) {
        return query('projects.update', json, next, project, expected)
      },
      create(project, version, json) {
        return query('projects.create', project, version, json)
      },
      lastEvent(project) {
        return query('projects.lastEvent', project)
      },
    },
    providers: {
      codexProfile() {
        return query('providers.codexProfile')
      },
      codexStatus() {
        return query('providers.codexStatus')
      },
      list() {
        return query('providers.list')
      },
      clearRemote() {
        return query('providers.clearRemote')
      },
      clearCodex() {
        return query('providers.clearCodex')
      },
      save(profile) {
        return query('providers.save', profile.provider, profile.at, JSON.stringify(profile))
      },
      profile(provider) {
        return query('providers.profile', provider)
      },
    },
    queue: {
      enqueue(attempt, status, at) {
        return query('queue.enqueue', attempt, status, at)
      },
      changeStatus(status, attempt) {
        return query('queue.changeStatus', status, attempt)
      },
      close(attempt) {
        return query('queue.close', attempt)
      },
      // Claim and the caller's run/event writes share the same transaction.
      claimNext() {
        return tx.join(() => {
          const row = query('queue.nextQueued')
          if (!row) return { claimed: false, reason: 'empty' }
          if (query('queue.markClaimed', row.id).changes !== 1) return { claimed: false, reason: 'already-claimed' }
          return { claimed: true, job: JSON.parse(row.body) }
        })
      },
    },
    requests: {
      side:(project,thread,lane)=>query('requests.side',project,thread,lane),
      shared:(project,thread)=>query('requests.shared',project,thread),
      sideBusy:(project,thread)=>query('requests.sideBusy',project,thread),
      branches:(project,thread,group)=>query('requests.branches',project,thread,group),
      jointHead:(project,thread)=>query('requests.jointHead',project,thread),
      groupBusy:(project,thread)=>query('requests.groupBusy',project,thread),
      checks:(project,thread)=>query('requests.checks',project,thread),
      firstGroup:(project,thread)=>query('requests.firstGroup',project,thread),
      threadOf(project, request) {
        return query('requests.threadOf', project, request)
      },
      inConversation(project, thread, id) {
        return query('requests.inConversation', project, thread, id)
      },
      successor(project, request) {
        return query('requests.successor', project, request)
      },
      byProject(request, project) {
        return query('requests.byProject', request, project)
      },
      forItem(item, project, thread) {
        return query('requests.forItem', item, project, thread)
      },
      countInThread(project, thread) {
        return query('requests.countInThread', project, thread)
      },
      create(id, project, thread, baseline, at, body) {
        return query('requests.create', id, project, thread, baseline, at, JSON.stringify(body))
      },
      lastCalculation(project, thread) {
        return query('requests.lastCalculation', project, thread)
      },
      byEstimate(project, thread, turn) {
        return query('requests.byEstimate', project, thread, turn)
      },
      recent(project, thread) {
        return query('requests.recent', project, thread)
      },
      afterOrder(project, thread, previous) {
        return query('requests.afterOrder', project, thread, previous)
      },
      searchIndex(project) {
        return query('requests.searchIndex', project)
      },
      inbox(project, thread, limit) {
        return query('requests.inbox', project, thread, limit)
      },
      linked(project, request) {
        return query('requests.linked', project, request)
      },
      fromPreview(project, preview) {
        return query('requests.fromPreview', project, preview)
      },
    },
    requirements: {
      inProject(item, project) {
        return query('requirements.inProject', item, project)
      },
      save(item) {
        return query(
          'requirements.save',
          item.id,
          item.request,
          item.role,
          item.provider,
          item.epoch,
          item.state,
          item.input,
          JSON.stringify(item),
        )
      },
      forRequest(request) {
        return query('requirements.forRequest', request)
      },
      byRole(request, role, provider) {
        return query('requirements.byRole', request, role, provider)
      },
    },
    schema: {
      installLedger() {
        return query('schema.installLedger')
      },
      currentLedger() {
        return query('schema.currentLedger')
      },
      recordVersion(version, at, snapshot) {
        return query('schema.recordVersion', version, at, snapshot)
      },
      markCurrent() {
        return query('schema.markCurrent')
      },
      installChecks() {
        return query('schema.installChecks')
      },
      installFirmware() {
        return query('schema.installFirmware')
      },
      hasFirmware() {
        return query('schema.hasFirmware')
      },
      installNative() {
        return query('schema.installNative')
      },
      installCore() {
        return query('schema.installCore')
      },
      installThreads() {
        return query('schema.installThreads')
      },
      agendaCapabilities() {
        const t = new Set(query('schema.availableForAgenda').map((v) => v.name))
        return {
          ledger: ['bp_requests', 'bp_attempts', 'bp_requirements', 'bp_threads'].every((v) => t.has(v)),
          native: t.has('bp_native_plans'),
          requests: t.has('bp_requests'),
        }
      },
      pendingWrites() {
        tx.guard()
        return driver.pendingWrites()
      },
    },
    settings: {
      read(key) {
        return query('settings.read', key)
      },
      write(key, json) {
        return query('settings.write', key, JSON.stringify(json))
      },
    },
    threads: {
      turn(id, thread) {
        return query('threads.turn', id, thread)
      },
      archiveStatus(project, thread) {
        return query('threads.archiveStatus', project, thread)
      },
      inProject(project, id) {
        return query('threads.inProject', project, id)
      },
      editable(id, project) {
        return query('threads.editable', id, project)
      },
      touch(at, thread) {
        return query('threads.touch', at, thread)
      },
      finishPlan(at, title, thread, version) {
        return query('threads.finishPlan', at, title, thread, version)
      },
      find(id, project) {
        return query('threads.find', id, project)
      },
      notify(at, current, thread) {
        return query('threads.notify', at, current, thread)
      },
      openKind(project, thread) {
        return query('threads.openKind', project, thread)
      },
      read(project, id) {
        return query('threads.read', project, id)
      },
      create(id, project, kind, title, created, updated, ui) {
        return query('threads.create', id, project, kind, title, created, updated, JSON.stringify(ui))
      },
      first(project) {
        return query('threads.first', project)
      },
      append(id, thread, at, body) {
        return query('threads.append', id, thread, at, JSON.stringify(body))
      },
      linkRun(project, thread, turn, run, round, input, state, digest) {
        return query('threads.linkRun', project, thread, turn, run, round, input, state, digest)
      },
      activity(at, unread, thread) {
        return query('threads.activity', at, unread, thread)
      },
      pendingRuns(project) {
        return query('threads.pendingRuns', project)
      },
      recordRun(state, digest, turn, run, round) {
        return query('threads.recordRun', state, digest, turn, run, round)
      },
      markUnread(at, thread) {
        return query('threads.markUnread', at, thread)
      },
      live(project, thread) {
        return query('threads.live', project, thread)
      },
      latestByKind(project, kind) {
        return query('threads.latestByKind', project, kind)
      },
      latest(project) {
        return query('threads.latest', project)
      },
      markRead(id) {
        return query('threads.markRead', id)
      },
      list() {
        return query('threads.list')
      },
      runStates(project) {
        return query('threads.runStates', project)
      },
      history(thread) {
        return query('threads.history', thread)
      },
      saveDraft(ui, thread, version) {
        return query('threads.saveDraft', JSON.stringify(ui), thread, version)
      },
      reopen(thread, project) {
        return query('threads.reopen', thread, project)
      },
      rename(title, id) {
        return query('threads.rename', title, id)
      },
      togglePin(id) {
        return query('threads.togglePin', id)
      },
      toggleArchive(id) {
        return query('threads.toggleArchive', id)
      },
      checkpoint(thread, project) {
        return query('threads.checkpoint', thread, project)
      },
    },
  }
}
