import { z } from 'zod';

export const commitShaSchema = z.string().regex(/^[a-f0-9]{40}$/);
export const observationSchema = z.object({
  query: z.string().min(1), unit: z.literal('seconds'),
  value: z.number().finite().nonnegative(), threshold: z.number().finite().positive(),
  sampleCount: z.number().finite().positive(), sampleTimestamp: z.string().datetime(),
  evaluatedAt: z.string().datetime(), raw: z.record(z.string(), z.unknown()),
});
export type MetricObservation = z.infer<typeof observationSchema>;
export const incidentSchema = z.object({
  schemaVersion: z.literal(1), incidentId: z.string().regex(/^inc-[a-f0-9-]{36}$/),
  fingerprint: z.string().min(1), detectionTimestamp: z.string().datetime(),
  application: z.literal('order-service'), affectedEndpoint: z.literal('/api/orders'),
  sourceRevision: commitShaSchema,
  revisionProvenance: z.enum(['image-label', 'operator-attested']),
  observedMetrics: z.array(observationSchema).min(1),
});
export type IncidentRecord = z.infer<typeof incidentSchema>;

export const investigationSchema = z.object({
  incidentId: z.string(), observedSymptoms: z.array(z.string().min(1)).min(1),
  rootCauseHypotheses: z.array(z.object({
    hypothesis: z.string().min(1), confidence: z.enum(['low', 'medium', 'high']),
    evidenceRefs: z.array(z.string().min(1)).min(1),
  })).min(1),
  evidenceReferences: z.array(z.string().min(1)).min(1),
  relevantSourceFiles: z.array(z.string().min(1)).min(1),
  proposedReproductionStrategy: z.string().min(1),
  reproductionSteps: z.array(z.string().min(1)).min(1), recommendedAction: z.string().min(1),
});
export type InvestigationResult = z.infer<typeof investigationSchema>;
