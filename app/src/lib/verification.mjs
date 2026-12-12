// Pure decision logic for human-marked-"fixed" verification.
//
// Technical incidents are verified against monitoring: a human transitions
// the Jira issue to Done, SignalGraph checks whether a recovery signal has
// actually arrived for that asset, and either confirms the clear or reopens
// the issue. Communication/comms tasks are different: SignalGraph cannot
// observe that an email was sent, so those are human-attested via approval
// (see approvals.js) and never go through this verification.

export function decideVerification({ incident, correlation } = {}) {
  if (!incident || !incident.key) {
    return { action: 'ignore', reason: 'not_a_signalgraph_incident' };
  }
  if (correlation && correlation.state === 'recovered') {
    return {
      action: 'confirm',
      reason: 'recovery_signal_received',
      detail: `Monitoring recovery signal received for ${incident.assetId || incident.key} — clear confirmed.`,
    };
  }
  return {
    action: 'reopen',
    reason: 'no_recovery_signal',
    detail: `No recovery signal from ${incident.assetId || incident.key} yet — reopened. SignalGraph clears this automatically once monitoring confirms recovery.`,
  };
}
