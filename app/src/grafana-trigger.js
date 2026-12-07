import { handleProviderIntake } from './lib/intake';

// Grafana webhook contact point receiver. Configure the URL with
// `?source=<sourceId>` and HMAC signature using the source secret.
export async function trigger(event) {
  const result = await handleProviderIntake('grafana', event);
  return {
    statusCode: result.statusCode,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify(result.body),
  };
}
