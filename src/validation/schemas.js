import { z } from 'zod';

export const incidentIdParams = z.object({
  id: z.string().uuid()
});

export const newIncidentBody = z.object({
  deviceId: z.string().trim().min(1).max(100),
  eventType: z.string().trim().min(1).max(100),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  status: z.literal('PENDING').optional(),
  source: z.string().trim().min(1).max(100),
  notes: z.string().trim().max(2000).optional()
}).strict();

export const incidentListQuery = z.object({
  status: z.enum(['PENDING', 'ACKNOWLEDGED', 'ASSIGNED', 'RESOLVED']).optional()
}).strict();

export const statusUpdateBody = z.object({
  status: z.enum(['ACKNOWLEDGED', 'ASSIGNED', 'RESOLVED']),
  notes: z.string().trim().max(2000).optional()
}).strict();

export const assignTeamsBody = z.object({
  teamIds: z.array(z.string().uuid()).min(1).max(10)
}).strict();

export const submitReportBody = z.object({
  reportText: z.string().trim().min(1).max(5000),
  resolved: z.boolean()
}).strict();

export const loginBody = z.object({
  email: z.string().email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(1).max(200)
}).strict();

export const registrationBody = z.object({
  email: z.string().email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(8).max(200)
}).strict();

export const deviceTokenBody = z.object({
  token: z.string().trim().min(20).max(4096)
}).strict();

export const teamIdParams = z.object({
  id: z.string().uuid()
});

export const teamBody = z.object({
  name: z.string().trim().min(1).max(100)
}).strict();

export const workerIdParams = z.object({
  id: z.string().uuid()
});

export const registerWorkerBody = z.object({
  email: z.string().email().max(254).transform((e) => e.toLowerCase()),
  password: z.string().min(8).max(200),
  teamId: z.string().uuid()
}).strict();

export const updateWorkerBody = z.object({
  email: z.string().email().max(254).transform((e) => e.toLowerCase()).optional(),
  password: z.string().min(8).max(200).optional(),
  teamId: z.string().uuid().optional(),
  active: z.boolean().optional()
}).strict();
