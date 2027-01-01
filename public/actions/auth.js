import { notice } from '../components/notice.js';
import { modal } from '../components/modal.js';
import { $, esc } from '../core/format.js';
import { action } from './submit.js';

async function authAction(b, d) {
  if (b.id === 'register' || b.id === 'login') {
    let j = await action(b.id, {
      name: $('loginname').value,
      ...(b.id === 'login' ? { code: $('logincode').value } : {}),
    });
    if (j) {
      $('dialog').close();
      if (j.code)
        modal(
          '<h2>請保存你的登入碼</h2><p>這不是私人密碼。只會顯示這一次。</p><input id="newcode" class="max" readonly value="' +
            esc(j.code) +
            '"><button id="copycode">複製登入碼</button>',
        );
    }
  }
  if (b.id === 'copycode') {
    await navigator.clipboard.writeText($('newcode').value);
    notice('已複製');
  }
  if (b.id === 'logout') {
    await action('logout', {});
    $('dialog').close();
  }
}
export { authAction };
