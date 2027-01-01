import { $ } from '../core/format.js';
import { ui } from '../core/state.js';
import { action } from './submit.js';

async function tradeAction(b, d) {
  if (b.id === 'financeTrade' && confirm('使用融資買入？日利率 0.5%，未成交餘量取消。'))
    await action('finance-buy', {
      k: ui.selected,
      side: 'buy',
      type: $('type').value,
      q: +$('q').value,
      price: +$('price').value,
    });
  if (b.id === 'trade' || b.id === 'condition') {
    let side = $('side').value,
      order = {
        k: ui.selected,
        side:side==='intraday'?'short':side,
        ...(side==='intraday'?{intraday:true}:{}),
        type: $('type').value,
        q: +$('q').value,
        price: +$('price').value,
      };
    if (b.id === 'condition')
      await action('condition', {
        ...order,
        trigger: $('trigger').value,
        target: +$('target').value,
      });
    else await action(side === 'short' || side==='intraday' ? 'short' : side === 'cover' ? 'cover' : 'order', order);
  }
}
export { tradeAction };
