import { Router } from 'express';
import { login, register } from '../controllers/auth-controller.js';
import {
  assignTeams,
  createIncident,
  getIncident,
  getReports,
  health,
  listIncidents,
  submitReport,
  updateIncidentStatus
} from '../controllers/accident-controller.js';
import { listTeams } from '../controllers/teams-controller.js';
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
  statusUpdateBody,
  submitReportBody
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

router.get(
  '/accidents/:id/reports',
  requireWorker,
  validateParams(incidentIdParams),
  getReports
);

router.get('/teams', requireWorker, listTeams);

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
