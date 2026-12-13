// Pure derivation of the incident "briefing" shown at the top of the
// workspace: what happened, what is affected, who owns it, and the best
// place to start. Everything here is computed only from recorded facts
// (incident, observations, tasks, graph nodes, demo scope). Inferred impact
// stays labelled as inferred, owner names are display names only (never raw
// account IDs), and unmapped ownership stays unmapped — never guessed.

const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

function nodeTitle(node) {
  if (!node) return null;
  const firstLine = String(node.data?.label || '').split('\n')[0].trim();
  return (
    firstLine
      .replace(/^Service \(affected\):\s*/, '')
      .replace(/^Potentially affected:\s*/, '')
      .replace(/^Incident:\s*/, '')
      // Impacted labels embed the team as "(Field Hardware)"; the briefing
      // carries teamRef separately, so drop the suffix instead of repeating it.
      .replace(/\s*\([^)]*\)\s*$/, '') || null
  );
}

const fmtSlaDue = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
};

export function scopeFacts(scope) {
  if (!scope) return [];
  const facts = [];
  const add = (key, label, value, unit) => {
    if (value != null && Number.isFinite(value)) facts.push({ key, label, value, unit: unit || null });
  };
  add('affectedMeters', 'Meters affected', scope.affectedMeters);
  add('affectedBuildings', 'Buildings', scope.affectedBuildings);
  add('affectedAccounts', 'Accounts', scope.affectedAccounts);
  if (scope.billingExposure != null && Number.isFinite(scope.billingExposure)) {
    facts.push({
      key: 'billingExposure',
      label: 'Billing exposure',
      value: scope.billingExposure,
      unit: scope.currency || null,
    });
  }
  add('readingsAgeMinutes', 'Readings age', scope.readingsAgeMinutes, 'm');
  add('staleMinutes', 'Stale for', scope.staleMinutes, 'm');
  add('rejectedPercent', 'Readings rejected', scope.rejectedPercent, '%');
  add('rejectedAccounts', 'Accounts rejected', scope.rejectedAccounts);
  add('delayedInvoices', 'Invoices delayed', scope.delayedInvoices);
  add('declinedPayments', 'Declined payments', scope.declinedPayments);
  add('affectedUsers', 'Users affected', scope.affectedUsers);
  add('expectedPlaysToday', 'Plays expected today', scope.expectedPlaysToday);
  add('playsConfirmedToday', 'Plays confirmed today', scope.playsConfirmedToday);
  add('pendingApplications', 'Applications waiting review', scope.pendingApplications);
  add('oldestApplicationMinutes', 'Oldest application waiting', scope.oldestApplicationMinutes, 'm');
  add('failedSubmissionsLastHour', 'Failed submissions (last hour)', scope.failedSubmissionsLastHour);
  add('submissionErrorRatePercent', 'Submission errors', scope.submissionErrorRatePercent, '%');
  add('settlementDelayMinutes', 'Settlement delay', scope.settlementDelayMinutes, 'm');
  return facts;
}

export function deriveBriefing({ incident, correlation, tasks, demoScope, graph, impactAssessments, now = Date.now() } = {}) {
  const nodes = (graph && graph.nodes) || [];
  const serviceNode = nodes.find((n) => n.id === 'service') || null;
  const runbookNode = nodes.find((n) => n.id === 'runbook') || null;
  const impactedNodes = nodes.filter((n) => String(n.id).startsWith('impact-'));
  const serviceMeta = (serviceNode && serviceNode.data && serviceNode.data.meta) || {};

  const firstSeen = (correlation && correlation.firstSeen) || (incident && incident.firstSeen) || null;
  const lastSeen = (incident && incident.lastSeen) || null;
  const occurrenceCount =
    incident && incident.occurrenceCount != null
      ? incident.occurrenceCount
      : correlation && correlation.occurrenceCount != null
        ? correlation.occurrenceCount
        : 0;
  const firstSeenMs = firstSeen ? Date.parse(firstSeen) : NaN;
  const ageMinutes = Number.isFinite(firstSeenMs) ? Math.max(0, Math.round((now - firstSeenMs) / 60000)) : null;

  const headline =
    clean(incident && incident.summary) ||
    clean(serviceMeta.observationSummary) ||
    `${(incident && incident.assetId) || 'Service'} reported a signal`;

  // Display name only: a raw account ID must never be presented as a person.
  const ownerName = clean(incident && incident.assigneeDisplayName);
  const teamRef = clean(incident && incident.teamRef) || clean(serviceMeta.teamRef);
  const assigneeGroup = clean(incident && incident.assigneeGroup);
  const watchers = ((incident && incident.watchers) || [])
    .map((w) => clean(w && w.displayName))
    .filter(Boolean);
  const unmappedOwner = !ownerName && !assigneeGroup && !teamRef;

  const runbookPageId = serviceMeta.runbookPageId || (runbookNode && runbookNode.data?.meta?.runbookPageId) || null;

  const taskList = tasks || [];
  const failedTasks = taskList.filter((t) => t.status === 'failed');
  // Recovery-only tasks from a previous episode must not resurface while down again.
  const isStaleRecoveryTask = (task) =>
    task.status === 'pending-approval' &&
    (task.recoveryOnly === true || task.templateKey === 'advertiser-all-clear') &&
    (!incident || incident.state !== 'recovered');
  const pendingTasks = taskList.filter((t) => t.status === 'pending-approval' && !isStaleRecoveryTask(t));
  const createdTasks = taskList.filter((t) => t.status === 'created');

  const steps = [];
  for (const task of failedTasks) {
    steps.push({
      kind: 'fix-failed',
      title: `Unblock: ${task.summary}`,
      detail: task.error
        ? `This follow-up task failed (${task.error}). Fix the cause, then it can be retried.`
        : `This follow-up task failed to be created. Check the linked configuration, then retry.`,
      action: task.role ? { type: 'hint', label: task.role } : null,
    });
  }
  if (incident && incident.triage) {
    steps.push({
      kind: 'assign-owner',
      title: 'Get an owner assigned',
      detail:
        'This asset has no configured owner, so SignalGraph routed it to triage instead of guessing. An admin needs to map the service to a team/owner.',
      action: null,
    });
  } else if (ownerName || assigneeGroup || teamRef) {
    steps.push({
      kind: 'owner',
      title: ownerName ? `Start with ${ownerName}` : `Start with ${teamRef || assigneeGroup}`,
      detail:
        clean(incident && incident.assignmentRationale) ||
        (assigneeGroup ? `Assigned from group ${assigneeGroup} (round-robin) — loop them in first.` : null) ||
        'The configured owner/team is on this incident.',
      action: null,
    });
  }
  for (const task of pendingTasks) {
    steps.push({
      kind: 'approve',
      title: `Decide: ${task.summary}`,
      detail: [
        'Waiting on human approval before it is created.',
        task.role ? `Owner role: ${task.role}.` : null,
        task.assigneeDisplayName ? `Prepared for ${task.assigneeDisplayName}.` : null,
      ]
        .filter(Boolean)
        .join(' '),
      action: { type: 'approve-task', templateKey: task.templateKey, label: 'Review & approve below' },
    });
  }
  if (runbookPageId) {
    steps.push({
      kind: 'runbook',
      title: 'Open the runbook',
      detail: `Confluence page ${runbookPageId} is configured for this service and attached as evidence — the fastest route to the known remediation steps.`,
      action: { type: 'hint', label: 'Runbook evidence below' },
    });
  }
  const alsoSignalling = (impactAssessments || []).filter((a) => a.status === 'affected');
  const workingServices = (impactAssessments || []).filter((a) => a.status === 'working');
  const noSignalServices = (impactAssessments || []).filter((a) => a.status === 'unknown');
  if (alsoSignalling.length) {
    const first = alsoSignalling[0];
    steps.push({
      kind: 'also-signalling',
      title: `Also signalling: ${first.externalId}${first.signal ? ` (${first.signal.incidentKey})` : ''}`,
      detail:
        alsoSignalling.length === 1
          ? 'This downstream service has its own open signal — review it alongside the primary incident.'
          : `${alsoSignalling.length} downstream services have their own open signals — review them alongside the primary incident.`,
      action: first.signal && first.signal.incidentKey ? { type: 'open-issue', issueKey: first.signal.incidentKey, label: `Open ${first.signal.incidentKey}` } : null,
    });
  } else if (impactedNodes.length || (impactAssessments || []).length) {
    steps.push({
      kind: 'verify-downstream',
      title: 'Verify downstream services',
      detail: [
        'No other service is signalling in this incident.',
        workingServices.length ? `${workingServices.length} downstream reporting working (own recovery signal).` : null,
        noSignalServices.length ? `${noSignalServices.length} have no signal yet (unknown) — confirm with those teams before declaring wider impact.` : null,
      ].filter(Boolean).join(' '),
      action: null,
    });
  }
  if (incident && incident.slaDueAt && incident.state !== 'recovered') {
    steps.push({
      kind: 'sla',
      title: 'Mind the SLA clock',
      detail: `Response is due by ${fmtSlaDue(incident.slaDueAt)}${incident.slaMinutes != null ? ` (${incident.slaMinutes}-minute target)` : ''}.`,
      action: null,
    });
  }
  const verifyStep = {
    kind: 'verify-recovery',
    title: incident && incident.state === 'recovered' ? 'Verify the service is actually healthy' : 'Confirm recovery — don’t assume it',
    detail:
      incident && incident.state === 'recovered'
        ? 'The incident signal has recovered, but node health is judged from observations, not lifecycle. Check the affected service health above.'
        : 'This incident clears only when a recovery signal arrives; a late duplicate will not reopen it. Node health stays separate from incident state.',
    action: null,
  };
  // Always keep the closing verification step visible within the cap.
  const startHere = [...steps.slice(0, 4), verifyStep];

  // Confirmed facts vs possible causes stay strictly separate (§3 of the
  // redesign): facts are built only from recorded signals/evidence, causes
  // are labelled hypotheses, and a missing heartbeat is never presented as
  // proof of a specific cause (e.g. power loss).
  const directLabel = nodeTitle(serviceNode) || (incident && incident.assetId) || null;
  const adSchedule = (demoScope && demoScope.adSchedule) || [];
  const adPlays = adSchedule.reduce((s, a) => s + (Number.isFinite(a.playsBookedToday) ? a.playsBookedToday : 0), 0);
  const confirmedFacts = [];
  if (incident) {
    confirmedFacts.push(
      `${directLabel || 'This service'} is signalling${incident.signalType ? ` (${String(incident.signalType).replace(/_/g, ' ')})` : ''} — ${incident.state || 'investigating'}`
    );
  }
  if (serviceMeta.observationSummary) confirmedFacts.push(`Latest observation: ${serviceMeta.observationSummary}`);
  if (ageMinutes != null) confirmedFacts.push(`First signal ${ageMinutes} minute${ageMinutes === 1 ? '' : 's'} ago`);
  if (occurrenceCount > 0) {
    confirmedFacts.push(`${occurrenceCount} correlated observation${occurrenceCount === 1 ? '' : 's'} — exact retries are not double-counted`);
  }
  if (demoScope && demoScope.expectedPlaysToday != null && demoScope.playsConfirmedToday != null) {
    confirmedFacts.push(`${demoScope.playsConfirmedToday} of ${demoScope.expectedPlaysToday} scheduled plays confirmed today`);
  }
  if (adSchedule.length) {
    confirmedFacts.push(`${adSchedule.length} campaign${adSchedule.length === 1 ? '' : 's'} scheduled on this asset today (${adPlays} booked plays)`);
  }
  const isRecovered = Boolean(incident && incident.state === 'recovered');
  const signalHay = `${(incident && incident.signalType) || ''} ${(incident && incident.summary) || ''}`.toLowerCase();
  const possibleCauses =
    !isRecovered && /heartbeat|screen|display|player/.test(signalHay)
      ? {
          hypotheses: [
            'Display or media-player power interruption',
            'Network connectivity loss between the screen and monitoring',
            'Media-player malfunction',
          ],
          note: 'A missing heartbeat cannot by itself distinguish these causes. Root cause is not confirmed.',
        }
      : {
          hypotheses: [],
          note: isRecovered
            ? 'The incident has a recovery signal; no cause is confirmed by the available evidence.'
            : 'Root cause is not confirmed from the available evidence — the signal type is not a diagnosis.',
        };

  return {
    headline,
    confirmedFacts,
    possibleCauses,
    recommendedResponse: startHere,
    businessImpact: adSchedule.length
      ? {
          ads: adSchedule.map((a) => ({ ...a, atRisk: !isRecovered })),
          campaigns: adSchedule.length,
          clients: [...new Set(adSchedule.map((a) => a.client).filter(Boolean))].length,
          playsBooked: adPlays,
          playsConfirmed: demoScope && demoScope.playsConfirmedToday != null ? demoScope.playsConfirmedToday : null,
          valueKES: adSchedule.reduce((s, a) => s + (Number.isFinite(a.valueKES) ? a.valueKES : 0), 0),
        }
      : null,
    problem: {
      assetId: (incident && incident.assetId) || null,
      signalType: (incident && incident.signalType) || null,
      severity: (incident && incident.severity) || null,
      state: (incident && incident.state) || null,
      triage: Boolean(incident && incident.triage),
      health: serviceMeta.health || 'unknown',
      observedStatus: serviceMeta.observedStatus ?? null,
      observationSummary: serviceMeta.observationSummary || null,
      firstSeen,
      lastSeen,
      occurrenceCount,
      verificationReopens: Number(incident && incident.verificationReopens) || 0,
      ageMinutes,
    },
    affected: {
      direct: {
        label: nodeTitle(serviceNode) || (incident && incident.assetId) || null,
        health: serviceMeta.health || 'unknown',
        teamRef: clean(serviceMeta.teamRef),
        runbookPageId,
      },
      // Evidence-based downstream assessment: a service is listed under
      // also-signalling/working only on its own fresh signal; configured
      // dependencies without a signal are noSignal (unknown), never affected.
      alsoSignalling: alsoSignalling.map((a) => ({
        label: a.externalId,
        teamRef: a.teamRef || null,
        incidentKey: (a.signal && a.signal.incidentKey) || null,
        health: a.health || 'degraded',
        summary: (a.signal && a.signal.summary) || null,
      })),
      working: workingServices.map((a) => ({
        label: a.externalId,
        teamRef: a.teamRef || null,
        incidentKey: (a.signal && a.signal.incidentKey) || null,
      })),
      noSignal: noSignalServices.map((a) => ({ label: a.externalId, teamRef: a.teamRef || null })),
      downstreamCount: (impactAssessments || []).length,
      adSchedule: (demoScope && demoScope.adSchedule) || [],
      screenLocation: (demoScope && demoScope.screenLocation) || null,
      scopeFacts: scopeFacts(demoScope),
      scopeNote: (demoScope && demoScope.note) || null,
      scenarioLabel: (demoScope && demoScope.scenarioLabel) || null,
    },
    owner: {
      name: ownerName,
      group: assigneeGroup,
      teamRef,
      skills: (incident && incident.skills) || [],
      watchers,
      rationale: clean(incident && incident.assignmentRationale),
      ruleId: clean(incident && incident.ruleId),
      routingRationale: clean(incident && incident.routingRationale),
      unmapped: unmappedOwner,
    },
    startHere,
    inMotion: createdTasks.map((t) => ({
      templateKey: t.templateKey,
      summary: t.summary,
      role: t.role || null,
      issueKey: t.issueKey || null,
      assigneeName: clean(t.assigneeDisplayName),
    })),
    needsDecision: pendingTasks.map((t) => ({
      templateKey: t.templateKey,
      summary: t.summary,
      role: t.role || null,
      proposalId: t.proposalId || null,
    })),
    timeline: [
      firstSeen ? { label: 'First signal', at: firstSeen } : null,
      lastSeen ? { label: 'Latest signal', at: lastSeen } : null,
      incident && incident.slaDueAt ? { label: 'SLA due', at: incident.slaDueAt } : null,
    ].filter(Boolean),
  };
}
