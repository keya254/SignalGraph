import { z } from 'zod';

const id = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_.-]+$/, 'use letters, digits, dot, dash or underscore');

export const HttpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, 'must be an http(s) URL without embedded credentials');

const hostList = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(253)
      .regex(/^(\*\.)?[A-Za-z0-9.-]+$/, 'invalid host or wildcard host')
  )
  .max(50);

const base = {
  id,
  assetId: z.string().trim().min(1).max(200),
  environment: z.string().trim().min(1).max(50).default('production'),
  intervalSeconds: z.number().int().min(15).max(86400).default(60),
  timeoutMs: z.number().int().min(100).max(60000).default(5000),
  maxResponseBytes: z.number().int().min(1024).max(5 * 1024 * 1024).default(256 * 1024),
  followRedirects: z.boolean().default(false),
  maxRedirects: z.number().int().min(0).max(5).default(3),
  allowPrivateNetwork: z.boolean().default(false),
  allowHosts: hostList.optional(),
  // 0 = emit only on state transitions. Positive = also re-emit at most this often.
  heartbeatSeconds: z.number().int().min(0).max(30 * 24 * 3600).optional(),
};

const httpHealth = z
  .object({
    ...base,
    type: z.literal('http_health'),
    url: HttpUrlSchema,
    expectedStatus: z.number().int().min(100).max(599).default(200),
  })
  .strict();

const dependencyVersion = z
  .object({
    ...base,
    type: z.literal('dependency_version'),
    packages: z.record(z.string().min(1).max(214), z.string().min(1).max(100)).optional(),
    manifestUrl: HttpUrlSchema.optional(),
    manifest: z
      .object({
        dependencies: z.record(z.string(), z.string()).optional(),
        devDependencies: z.record(z.string(), z.string()).optional(),
      })
      .strict()
      .optional(),
    trackManifestDependencies: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.packages && !value.manifestUrl && !value.manifest) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'dependency_version needs packages, manifest or manifestUrl',
      });
    }
  });

const securityScan = z
  .object({
    ...base,
    type: z.literal('security_scan'),
    url: HttpUrlSchema,
    requiredHeaders: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    exposedPaths: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(500)
          .refine((value) => value.startsWith('/') && !value.startsWith('//'), 'must be a relative path')
      )
      .max(20)
      .optional(),
  })
  .strict();

export const MonitorSchema = z.discriminatedUnion('type', [
  httpHealth,
  dependencyVersion,
  securityScan,
]);

export const GatewayConfigSchema = z
  .object({
    monitors: z.array(MonitorSchema).min(1).max(200),
  })
  .strict();

export function formatIssues(error) {
  return error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}
