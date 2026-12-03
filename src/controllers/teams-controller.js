import { pool } from '../db/pool.js';

export async function listTeams(_request, response) {
  const { rows } = await pool.query('SELECT id, name, created_at FROM standby_teams ORDER BY name');
  return response.json({ teams: rows });
}
