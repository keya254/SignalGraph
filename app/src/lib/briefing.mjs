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

function scopeFacts(scope) {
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
  add('settlementDelayMinutes', 'Settlement delay', scope.settlementDelayMinutes, 'm');
  return facts;
}

export function deriveBriefing({ incident, correlation, tasks, demoScope, graph, now = Date.now() } = {}) {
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
  const pendingTasks = taskList.filter((t) => t.status === 'pending-approval');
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
  if (impactedNodes.length) {
    const first = impactedNodes[0];
    steps.push({
      kind: 'check-downstream',
      title: `Check the next link: ${nodeTitle(first) || 'downstream service'}`,
      detail:
        'Downstream services are inferred from the configured mapping, not observed failing. Verify them in chain order before escalating impact.',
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

  return {
    headline,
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
      ageMinutes,
    },
    affected: {
      direct: {
        label: nodeTitle(serviceNode) || (incident && incident.assetId) || null,
        health: serviceMeta.health || 'unknown',
        teamRef: clean(serviceMeta.teamRef),
        runbookPageId,
      },
      inferred: impactedNodes.map((node) => ({
        id: node.id,
        label: nodeTitle(node),
        teamRef: clean(node.data?.meta?.teamRef),
        runbookPageId: node.data?.meta?.runbookPageId || null,
      })),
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
