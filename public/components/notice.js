import { ui } from '../core/state.js';
import { $ } from '../core/format.js';

const notice = (m, kind = 'info') => {
  $('alert').hidden = false;
  $('alert').dataset.kind = kind;
  $('alerttext').textContent = m;
  clearTimeout(ui.noticeTimer);
  ui.noticeTimer = setTimeout(() => ($('alert').hidden = true), kind === 'error' ? 14000 : 9000);
};
$('alertclose').onclick = () => {
  $('alert').hidden = true;
  clearTimeout(ui.noticeTimer);
};
export { notice };
