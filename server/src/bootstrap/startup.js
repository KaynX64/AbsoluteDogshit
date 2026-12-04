// Checks dependencies, opens the server listener, and starts the background scheduler.

import { once } from 'node:events';
import { logActiveLimits } from '../config/limits.js';
import { getServerPolicy } from '../config/serverPolicy.js';
import { startScheduler } from '../workers/scheduler.js';
import { sendDueAppointmentReminders } from '../workers/appointmentReminderWorker.js';
import { processAppointmentNoShows } from '../workers/noShowWorker.js';
import { processPrescriptionExpiry } from '../workers/prescriptionExpiryWorker.js';
import { backfillDocumentPdfs } from '../workers/documentPdfBackfillWorker.js';
import { initializeDependencies } from './dependencies.js';
import { StartupError } from './startupError.js';
import { dispatchPendingSos } from '../emergency/sosDispatch.js';
import { processResponderQualifications } from '../workers/responderQualificationWorker.js';

// Initialize dependencies, open the listener, and start the registered background workers.
export async function startServer(server, { io, isHttps, signal }) {
  const port = process.env.PORT || 5000;

  await initializeDependencies(signal);
  signal.throwIfAborted();
  try {
    const listening = once(server, 'listening');
    server.listen(port);
    await listening;
  } catch (cause) {
    throw new StartupError('Could not open the API listener. Check that PORT is valid, available, and permitted for this account.', { cause });
  }
  signal.throwIfAborted();

  logActiveLimits(getServerPolicy().limits);
  console.log(`✅ Valetudo HealthLink API & WebSockets running on ${isHttps ? 'HTTPS/WSS' : 'HTTP/WS'} port ${port}`);
  const stopWorkers = startScheduler([
    { name: 'Responder Qualifications', intervalMs: 60 * 60 * 1000, run: () => processResponderQualifications(io), runImmediately: true },
    { name: 'SOS Dispatch Worker', intervalMs: 5000, run: () => dispatchPendingSos(io), runImmediately: true },
    { name: 'Reminder Worker', intervalMs: 15 * 60 * 1000, /* Send due appointment reminders with realtime notifications. */ run: () => sendDueAppointmentReminders(io) },
    { name: 'Auto-No-Show Worker', intervalMs: 60 * 1000, run: () => processAppointmentNoShows(io, signal), runImmediately: true },
    { name: 'Prescription Expiry Worker', intervalMs: 30 * 60 * 1000, run: () => processPrescriptionExpiry(io, signal), runImmediately: true },
    { name: 'PDF Backfill Worker', intervalMs: 5 * 60 * 1000, run: backfillDocumentPdfs, runImmediately: true },
  ]);
  // Stop the scheduled workers when the listener closes.
  server.once('close', () => { void stopWorkers(); });
  return stopWorkers;
}
