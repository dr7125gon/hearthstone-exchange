import { $ } from '../core/format.js';

function modal(html) {
  $('modal').innerHTML = html + '<p class="modalerror negative"></p>';
  $('dialog').showModal();
}
export { modal };
