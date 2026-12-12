// Pure decision logic for human-marked-"fixed" verification.
//
// Technical incidents are verified against monitoring: a human transitions
// the Jira issue to Done, SignalGraph checks whether a recovery signal has
// actually arrived for that asset, and either confirms the clear or reopens
// the issue. Communication/comms tasks are different: SignalGraph cannot
// observe that an email was sent, so those are human-attested via approval
// (see approvals.js) and never go through this verification.

export function decideVerification({ incident, correlation, verificationReopens } = {}) {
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
  const previousReopens = Number(verificationReopens ?? incident.verificationReopens ?? 0) || 0;
  const reopenNumber = previousReopens + 1;
  const base = `No recovery signal from ${incident.assetId || incident.key} yet — reopened.`;
  const detail =
    reopenNumber >= 2
      ? `${base} This is reopen #${reopenNumber}: the issue was already reopened once for the same reason. Before marking Done again, confirm the basics first — screen power/display on, player heartbeat resumed, and proof-of-play counting resumed. Only mark Done once monitoring can confirm all three; SignalGraph clears automatically when the recovery signal arrives.`
      : `${base} SignalGraph clears this automatically once monitoring confirms recovery.`;
  return { action: 'reopen', reason: 'no_recovery_signal', reopenNumber, detail };
}
