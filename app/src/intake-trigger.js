import { handleIntake } from './lib/intake';

// Thin web trigger wrapper around the pure intake logic.
export async function trigger(event) {
  const result = await handleIntake(event);
  return {
    statusCode: result.statusCode,
    headers: { 'Content-Type': ['application/json'] },
    body: JSON.stringify(result.body),
  };
}
