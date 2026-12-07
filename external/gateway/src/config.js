import fs from 'node:fs';
import { GatewayConfigSchema, formatIssues } from './schema.js';

export function loadConfig(configPath) {
  let raw;
  try {
    raw = fs.readFileSync(configPath, 'utf8');
  } catch (e) {
    throw new Error(`config_read_failed:${e.message}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error(`config_invalid_json:${e.message}`);
  }

  const result = GatewayConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`config_invalid:${formatIssues(result.error)}`);
  }
  return result.data;
}

export function env(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

export function envInt(name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`invalid_env:${name}`);
  }
  return value;
}

export function requiredEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`missing_env:${name}`);
  return v;
}
