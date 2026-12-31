import { primaryRole } from '../replication.js';
import { call } from './http.js';

export function taskFor(time, env) {
  const minute = new Date(time).getUTCMinutes();
  if (primaryRole(env) === 'standby') {
    return minute % 5 === 2 && env.REPLICATION_PEER_URL && env.REPLICATION_KEY
      ? 'replica-pull'
      : null;
  }
  return minute % 5 === 1 ? 'refresh' : 'tick';
}
export async function scheduled(event, env) {
  const task = taskFor(event.scheduledTime, env);
  if (!task) return;
  try {
    const response = await call(env, task, {});
    if (!response.ok) console.error('Exchange scheduled request failed', task, response.status);
  } catch (e) {
    console.error('Exchange schedule failed', task, e);
  }
}
