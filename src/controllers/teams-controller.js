import { pool } from '../db/pool.js';
import { HttpError } from '../lib/http-error.js';

export async function listTeams(_request, response) {
  const { rows } = await pool.query('SELECT id, name, created_at FROM standby_teams ORDER BY name');
  return response.json({ teams: rows });
}

export async function createTeam(request, response) {
  const { name } = request.validatedBody;

  if (request.worker.role !== 'INSTRUCTOR') {
    throw new HttpError(403, 'Only instructors can create teams.');
  }

  try {
    const { rows } = await pool.query(
      'INSERT INTO standby_teams (name) VALUES ($1) RETURNING id, name, created_at',
      [name]
    );
    return response.status(201).json({ team: rows[0] });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'standby_teams_name_key') {
      throw new HttpError(409, 'A team with this name already exists.');
    }
    throw error;
  }
}

export async function updateTeam(request, response) {
  const { id } = request.validatedParams;
  const { name } = request.validatedBody;

  if (request.worker.role !== 'INSTRUCTOR') {
    throw new HttpError(403, 'Only instructors can update teams.');
  }

  try {
    const { rows } = await pool.query(
      'UPDATE standby_teams SET name = $1 WHERE id = $2 RETURNING id, name, created_at',
      [name, id]
    );
    if (!rows[0]) throw new HttpError(404, 'Team not found.');
    return response.json({ team: rows[0] });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'standby_teams_name_key') {
      throw new HttpError(409, 'A team with this name already exists.');
    }
    throw error;
  }
}

export async function deleteTeam(request, response) {
  const { id } = request.validatedParams;

  if (request.worker.role !== 'INSTRUCTOR') {
    throw new HttpError(403, 'Only instructors can delete teams.');
  }

  const { rowCount } = await pool.query('DELETE FROM standby_teams WHERE id = $1', [id]);
  if (rowCount === 0) throw new HttpError(404, 'Team not found.');
  return response.status(204).send();
}
