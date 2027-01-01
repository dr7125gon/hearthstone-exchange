import { updateClock } from './components/clock.js';
import { refresh } from './core/refresh.js';
import './actions/events.js';
import './actions/rules.js';
import './actions/admin.js';
refresh(true);
// Check locally every five seconds, but send at most one automatic request per
// three minutes, never while hidden. Back off to five minutes on errors.
setInterval(() => refresh(), 5000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
setInterval(updateClock, 1000);
