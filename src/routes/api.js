import { Router } from 'express';
import { login, register } from '../controllers/auth-controller.js';
import {
  assignTeams,
  createIncident,
  deleteIncident,
  getIncident,
  getReports,
  health,
  listIncidents,
  submitReport,
  updateIncidentStatus
} from '../controllers/accident-controller.js';
import { listTeams, createTeam, updateTeam, deleteTeam } from '../controllers/teams-controller.js';
import { listWorkers, registerWorker, updateWorker, deleteWorker } from '../controllers/workers-controller.js';
import { registerDeviceToken, unregisterDeviceToken } from '../controllers/device-controller.js';
import { requireInstructor } from '../middleware/instructor-auth.js';
import { requireRegistrationSecret } from '../middleware/registration-auth.js';
import { requireWorker } from '../middleware/worker-auth.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import {
  assignTeamsBody,
  deviceTokenBody,
  incidentIdParams,
  incidentListQuery,
  loginBody,
  newIncidentBody,
  registrationBody,
  registerWorkerBody,
  statusUpdateBody,
  submitReportBody,
  teamBody,
  teamIdParams,
  updateWorkerBody,
  workerIdParams
} from '../validation/schemas.js';
import { HttpError } from '../lib/http-error.js';

const router = Router();

router.get('/health', async (_request, response) => {
  await health(_request, response);
});

router.post(
  '/accidents',
  requireWorker,
  validateBody(newIncidentBody),
  createIncident
);

router.get('/accidents', requireWorker, validateQuery(incidentListQuery), listIncidents);

router.get(
  '/accidents/:id',
  requireWorker,
  validateParams(incidentIdParams),
  getIncident
);

router.patch(
  '/accidents/:id/status',
  requireWorker,
  validateParams(incidentIdParams),
  validateBody(statusUpdateBody),
  updateIncidentStatus
);

router.post(
  '/accidents/:id/assign',
  requireWorker,
  requireInstructor,
  validateParams(incidentIdParams),
  validateBody(assignTeamsBody),
  assignTeams
);

router.post(
  '/accidents/:id/report',
  requireWorker,
  validateParams(incidentIdParams),
  validateBody(submitReportBody),
  submitReport
);

router.delete(
  '/accidents/:id',
  requireWorker,
  requireInstructor,
  validateParams(incidentIdParams),
  deleteIncident
);

router.get(
  '/accidents/:id/reports',
  requireWorker,
  validateParams(incidentIdParams),
  getReports
);

router.get('/teams', requireWorker, listTeams);
router.post('/teams', requireWorker, requireInstructor, validateBody(teamBody), createTeam);
router.patch('/teams/:id', requireWorker, requireInstructor, validateParams(teamIdParams), validateBody(teamBody), updateTeam);
router.delete('/teams/:id', requireWorker, requireInstructor, validateParams(teamIdParams), deleteTeam);

router.get('/workers', requireWorker, requireInstructor, listWorkers);
router.post('/workers', requireWorker, requireInstructor, validateBody(registerWorkerBody), registerWorker);
router.patch('/workers/:id', requireWorker, requireInstructor, validateParams(workerIdParams), validateBody(updateWorkerBody), updateWorker);
router.delete('/workers/:id', requireWorker, requireInstructor, validateParams(workerIdParams), deleteWorker);

router.post('/auth/login', validateBody(loginBody), login);
router.post(
  '/auth/register',
  requireRegistrationSecret,
  validateBody(registrationBody),
  register
);

router.post('/workers/me/devices', requireWorker, validateBody(deviceTokenBody), registerDeviceToken);
router.delete('/workers/me/devices', requireWorker, validateBody(deviceTokenBody), unregisterDeviceToken);

router.use((_request, _response, next) => next(new HttpError(404, 'Route not found.')));

export default router;
