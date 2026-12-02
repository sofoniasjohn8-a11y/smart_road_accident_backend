/**
 * Usage:
 *   WORKER_EMAIL=... WORKER_PASSWORD=... node scripts/create-worker.js
 *   WORKER_EMAIL=... WORKER_PASSWORD=... WORKER_ROLE=TEAM WORKER_TEAM_ID=<uuid> node scripts/create-worker.js
 *
 * WORKER_ROLE defaults to INSTRUCTOR.
 * WORKER_TEAM_ID is required when WORKER_ROLE=TEAM.
 */
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../src/db/pool.js';

const input = z.object({
  email: z.string().email().transform((email) => email.toLowerCase()),
  password: z.string().min(12).max(200),
  role: z.enum(['INSTRUCTOR', 'TEAM']).default('INSTRUCTOR'),
  teamId: z.string().uuid().optional()
}).refine(
  (data) => data.role !== 'TEAM' || !!data.teamId,
  { message: 'WORKER_TEAM_ID is required when WORKER_ROLE is TEAM' }
);

try {
  const { email, password, role, teamId } = input.parse({
    email: process.env.WORKER_EMAIL,
    password: process.env.WORKER_PASSWORD,
    role: process.env.WORKER_ROLE,
    teamId: process.env.WORKER_TEAM_ID
  });

  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query(
    'INSERT INTO workers (email, password_hash, role, team_id) VALUES ($1, $2, $3, $4)',
    [email, passwordHash, role, teamId ?? null]
  );
  console.log(`Created worker: ${email} (role=${role}${teamId ? `, team_id=${teamId}` : ''})`);
} catch (error) {
  console.error('Could not create worker:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
