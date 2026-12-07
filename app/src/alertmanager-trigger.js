import { handleProviderIntake } from './lib/intake';

// Prometheus Alertmanager webhook receiver. Configure the URL with
// `?source=<sourceId>` and HTTP authorization (Bearer or Basic password).
export async function trigger(event) {
  const result = await handleProviderIntake('alertmanager', event);
  return {
    statusCode: result.statusCode,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify(result.body),
  };
}
