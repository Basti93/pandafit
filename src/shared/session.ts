import { z } from 'zod';

const base = { durationS: z.number().positive(), label: z.string(), hrZone: z.number().int().min(1).max(5).optional() };
const stepSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('erg'), ftpFraction: z.number().positive(), hrHold: z.boolean().optional(), ...base }),
  z.object({ kind: z.literal('grade'), gradePct: z.number(), scale: z.number().positive(), sudden: z.boolean().optional(), ...base }),
]);
export const sessionSchema = z.object({ id: z.string().min(1), name: z.string(), description: z.string().optional(), tips: z.array(z.string()).max(2).optional(), steps: z.array(stepSchema).min(1) });

export type Step = z.infer<typeof stepSchema>;
export type Session = z.infer<typeof sessionSchema>;
export const parseSession = (input: unknown): Session => sessionSchema.parse(input);

/**
 * Fraction of FTP at which a section is ridden. Climbs run on a watt target:
 * the Hub One has only one sprocket, so a simulated grade would be far above FTP at normal cadence.
 */
/** Id of the ramp test session; no other session may use it. */
export const RAMP_ID = 'ramp-test';

export const stepFtpFraction = (s: Step): number => (s.kind === 'erg' ? s.ftpFraction : Math.max(0.5, 0.55 + (s.gradePct * s.scale) / 20));
export const estimateTss = (session: Session): number =>
  session.steps.reduce((sum, x) => sum + (x.durationS / 3600) * stepFtpFraction(x) ** 2 * 100, 0);
/** Where the session stands, in seconds from its start. Unlike the ride clock it counts skipped time. */
export const sessionPositionS = (session: Session, at: { stepIndex: number; stepRemainingS: number }): number =>
  session.steps.slice(0, at.stepIndex + 1).reduce((sum, x) => sum + x.durationS, 0) - at.stepRemainingS;
