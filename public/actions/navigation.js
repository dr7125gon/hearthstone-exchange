import { render } from '../render.js';
import { ui } from '../core/state.js';

function switchPage(p) {
  ui.page = p;
  ui.selected = null;
  ui.player = null;
  ui.search = '';
  render();
}
export { switchPage };
