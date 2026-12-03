'use strict';
const $ = s => document.querySelector(s);
const h = (tag, a = {}, ...kids) => { // dựng DOM an toàn, không dùng innerHTML (chống XSS)
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(a)) k === 'class' ? e.className = v : k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  e.append(...kids.flat(Infinity).filter(x => x != null)); return e;
};
const money = n => new Intl.NumberFormat('vi-VN').format(n) + ' ₫';
const nowS = () => Date.now() + offset;
let watch = new Set(), pending = [], uploading = 0;
let ws, retry = 0, offset = 0, user = null, token = localStorage.getItem('token'), sel = null, mode = 'login';
let wallet = { balance: 0, held: 0, available: 0, transactions: [] };
let auctionHistory = [];
const auctions = new Map(), mcLog = [];

function toast(msg, err) { const t = h('div', { class: 'toast' + (err ? ' err' : '') }, msg); $('#toasts').append(t); setTimeout(() => t.remove(), 5000); }
function send(t, d = {}) { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t, ...d })); else toast('Mất kết nối, đang thử lại…', true); }
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { retry = 0; $('#dot').className = 'dot on'; $('#conn').textContent = 'Đang trực tiếp'; if (token) send('resume', { token }); };
  ws.onclose = () => { $('#dot').className = 'dot'; $('#conn').textContent = 'Mất kết nối, đang thử lại'; setTimeout(connect, Math.min(1000 * 2 ** retry++, 15000)); };
  ws.onmessage = e => { const m = JSON.parse(e.data); (on[m.t] || (() => {}))(m); };
}
const on = {
  room(m) {
    if (m.id !== sel) return; auctions.set(m.id, m.a);
    $('#rFeed').replaceChildren(); m.log.forEach(addFeed); $('#rFeed').scrollTop = $('#rFeed').scrollHeight; renderView(true);
  },
  feed(m) { if (m.id === sel) addFeed(m.e); },
  typing(m) { if (m.id === sel) { typers[m.user] = Date.now(); updTyping(); } },
  presence(m) {
    if (m.id !== sel) return; const a = auctions.get(sel);
    $('#rMembers').replaceChildren(h('span', { class: 'lbl' }, `${m.users.length + m.anon} người trong phòng: `),
      ...m.users.map(u => h('span', { class: 'chip' + (a && u === a.seller ? ' seller' : '') }, '● ' + u)), m.anon ? h('span', { class: 'lbl' }, `+${m.anon} khách`) : null);
  },
  watch(m) { watch = new Set(m.list); render(); },
  hello(m) { if (m.cats && !$('#catSel').options.length) m.cats.forEach(c => { $('#catSel').append(new Option(c, c)); $('#cat').append(new Option(c, c)); });
    offset = m.now - Date.now(); auctions.clear(); m.auctions.forEach(a => auctions.set(a.id, a)); render();
    if (sel) send('join', { id: sel }); else if (location.hash.length > 1 && auctions.has(location.hash.slice(1))) openView(location.hash.slice(1)); },
  online(m) { $('#online').textContent = m.n + ' người online'; },
  wallet(m) { wallet = m; renderWallet(); userBox(); if (sel) renderView(true); },
  history(m) { if (m.user === user) { auctionHistory = m.auctions; renderAuctionHistory(); } },
  auth(m) { user = m.user; token = m.token; wallet = m.wallet || wallet; watch = new Set(m.watch || []); localStorage.setItem('token', token); $('#dAuth').close(); userBox(); renderWallet(); render(); if (sel) renderView(true); toast('Xin chào ' + user + '! Bạn có thể đặt giá ngay.'); },
  auction(m) {
    auctions.set(m.a.id, m.a); render(m.a.id); if (sel === m.a.id) renderView(true);
    if (m.extended && sel === m.a.id) toast('Bid phút chót: phiên được cộng thêm 30 giây');
    if (m.isNew && m.a.seller !== user) toast('Có phiên mới: ' + m.a.title);
  },
  outbid(m) { toast(`Bạn bị vượt giá ở “${m.title}”: ${money(m.amount)}. Vào đặt lại nếu muốn.`, true); },
  won(m) { toast(`Chúc mừng! Bạn thắng “${m.title}” với ${money(m.amount)}`); },
  sold(m) { toast(`“${m.title}” đã bán cho ${m.buyer}: ${money(m.amount)}`); },
  unsold(m) { toast(`“${m.title}” kết thúc mà không ai đặt giá`); },
  error(m) { toast(m.msg, true); },
  mc(m) {
    const old = $('#mcSay').textContent, first = old.startsWith('Xin chào!');
    $('#mcSay').textContent = m.text;
    if (!first) { mcLog.unshift(old); mcLog.length = Math.min(mcLog.length, 2); $('#mcOld').textContent = 'Trước đó: ' + mcLog.join(' · '); }
    if ($('#mcVoice').checked && 'speechSynthesis' in window) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(m.text); u.lang = 'vi-VN'; speechSynthesis.speak(u); }
  },
};

function renderWallet() {
  if (!$('#walletAvailable')) return;
  $('#walletAvailable').textContent = money(wallet.available || 0);
  $('#walletBalance').textContent = 'Tổng: ' + money(wallet.balance || 0);
  $('#walletHeld').textContent = 'Đang giữ: ' + money(wallet.held || 0);
  const history = $('#walletHistory');
  if (!wallet.transactions || !wallet.transactions.length) {
    history.replaceChildren(h('div', {}, 'Chưa có giao dịch'));
  } else {
    history.replaceChildren(...wallet.transactions.map(t => {
      const sign = t.type === 'deposit' || t.type === 'sale' ? '+' : '-';
      const label = t.type === 'deposit' ? 'Nạp ví' : t.type === 'sale' ? 'Bán hàng' : t.type === 'purchase' ? 'Thanh toán' : t.type === 'hold' ? 'Giữ tiền' : t.type;
      return h('div', {}, h('span', {}, label + ' · ' + (t.title || '')), h('span', { class: 'num' }, sign + money(t.amount) + ' · ' + new Date(t.at).toLocaleTimeString('vi-VN')));
    }));
  }
}
function openWallet() {
  if (!user) { toast('Đăng nhập để nạp ví', true); return openAuth('login'); }
  send('wallet'); if (!$('#dWallet').open) $('#dWallet').showModal();
}
function renderAuctionHistory() {
  const container = $('#auctionHistory');
  if (!auctionHistory.length) {
    container.replaceChildren(h('div', { class: 'empty' }, 'Bạn chưa tham gia phiên đấu giá nào.'));
    return;
  }
  container.replaceChildren(...auctionHistory.map(a => {
    const top = a.winner ? `Người thắng: ${a.winner}` : a.status === 'active' ? 'Phiên đang diễn ra' : 'Không có người thắng';
    const bids = [...a.bids].reverse().map(b => h('p', {}, 'Bạn đã trả ', h('b', { class: 'num' }, money(b.amount)), ' · ', new Date(b.at).toLocaleString('vi-VN')));
    return h('article', { class: 'history-item' },
      h('h3', {}, a.title),
      h('p', {}, `${a.status === 'active' ? 'Đang diễn ra' : a.status === 'cancelled' ? 'Đã huỷ' : 'Đã kết thúc'} · ${top}`),
      h('p', {}, 'Giá hiện tại / giá chốt: ', h('b', { class: 'num' }, money(a.finalPrice))),
      h('div', {}, ...bids));
  }));
}
function openAuctionHistory() {
  if (!user) { toast('Đăng nhập để xem lịch sử đấu giá', true); return openAuth('login'); }
  auctionHistory = [];
  renderAuctionHistory();
  send('history');
  if (!$('#dHistory').open) $('#dHistory').showModal();
}
function userBox() {
  const box = $('#userbox'); box.replaceChildren();
  if (user) box.append(h('span', { class: 'account-greeting' }, 'Xin chào, ', h('b', {}, user)), h('button', { class: 'account-button', onclick: openWallet }, 'Ví tài khoản'), h('button', { class: 'account-button', onclick: openAuctionHistory }, 'Lịch sử'), h('button', { class: 'account-button', onclick() { send('logout', { token }); localStorage.removeItem('token'); token = user = null; wallet = { balance: 0, held: 0, available: 0, transactions: [] }; auctionHistory = []; watch = new Set(); if ($('#dHistory').open) $('#dHistory').close(); userBox(); render(); if (sel) renderView(true); } }, 'Đăng xuất'));
  else box.append(h('button', { class: 'pri', onclick: () => openAuth('login') }, 'Đăng nhập / Đăng ký'));
}
function openAuth(m) {
  mode = m; const reg = m === 'register';
  $('#authTitle').textContent = $('#authGo').textContent = reg ? 'Đăng ký tài khoản' : 'Đăng nhập';
  $('#authSwitch').textContent = reg ? 'Đã có tài khoản? Đăng nhập' : 'Chưa có tài khoản? Đăng ký miễn phí';
  if (!$('#dAuth').open) $('#dAuth').showModal();
}
const cur = a => a.bids.length ? a.bids[a.bids.length - 1].amount : a.startPrice;
const isOver = a => a.status !== 'active' || a.endsAt <= nowS();
function left(a) {
  if (a.status === 'cancelled') return 'Đã huỷ';
  const s = Math.max(0, Math.floor((a.endsAt - nowS()) / 1000));
  if (a.status !== 'active' || !s) return 'Đã kết thúc';
  const d = Math.floor(s / 86400), p = x => String(x).padStart(2, '0');
  return 'Còn ' + (d ? d + ' ngày ' : '') + p(Math.floor(s % 86400 / 3600)) + ':' + p(Math.floor(s % 3600 / 60)) + ':' + p(s % 60);
}
function mine(a) {
  if (!user) return null; const top = a.bids.at(-1);
  if (a.seller === user) return ['own', 'Phiên của bạn'];
  if (top && top.user === user) return ['lead', isOver(a) ? 'Bạn đã thắng' : 'Bạn đang dẫn đầu'];
  if (a.bids.some(b => b.user === user)) return ['out', isOver(a) ? 'Bạn không thắng' : 'Bạn bị vượt giá'];
  return null;
}

function render(flashId) {
  const q = $('#q').value.toLowerCase(), f = $('#filter').value;
  const list = [...auctions.values()].filter(a => (a.title + a.seller).toLowerCase().includes(q))
    .filter(a => f === 'all' || (f === 'active' && !isOver(a)) || (f === 'ended' && isOver(a)) || (f === 'mine' && mine(a)) || (f === 'watch' && watch.has(a.id)))
    .filter(a => !$('#cat').value || a.category === $('#cat').value);
  list.sort({ soon: (a, b) => a.endsAt - b.endsAt, new: (a, b) => b.createdAt - a.createdAt, high: (a, b) => cur(b) - cur(a), hot: (a, b) => b.bidCount - a.bidCount }[$('#sort').value]);
  const live = [...auctions.values()].filter(a => !a.sample && !isOver(a)).length;
  $('#count').textContent = `${live} phiên đang diễn ra · hiển thị ${list.length} mặt hàng`;
  const grid = $('#grid'); grid.replaceChildren();
  if (!list.length) grid.append(h('div', { class: 'empty' }, f === 'mine' && !user ? 'Đăng nhập để xem các phiên bạn tham gia.' : 'Chưa có phiên nào phù hợp. Hãy thử thay đổi bộ lọc hoặc quay lại sau.'));
  for (const a of list) {
    const top = a.bids.at(-1), over = isOver(a), hot = !over && a.endsAt - nowS() < 60000, m = mine(a);
    grid.append(h('article', { class: 'card' + (over ? ' over' : '') + (a.id === flashId ? ' flash' : ''), tabindex: 0, onclick: () => openView(a.id), onkeydown: e => e.key === 'Enter' && openView(a.id) },
      h('div', { class: 'thumb' }, a.images[0] ? h('img', { src: a.images[0], alt: a.title, loading: 'lazy', onerror() { this.remove(); } }) : h('span', { class: 'thumb-placeholder' }, h('span', { class: 'thumb-placeholder-mark', 'aria-hidden': 'true' }, 'BV'), 'Chưa có ảnh sản phẩm'),
        h('span', { class: 'badge' + (a.sample ? ' showcase' : over ? ' end' : hot ? ' hot' : '') }, a.sample ? 'Trưng bày' : over ? (a.status === 'cancelled' ? 'Đã huỷ' : 'Đã kết thúc') : hot ? 'Sắp kết thúc' : 'Đang diễn ra'), star(a)),
      h('div', { class: 'body' },
        h('h3', { title: a.title }, a.title),
        h('div', {}, h('div', { class: 'lbl' }, a.sample ? 'Giá tham khảo' : top ? (over ? 'Giá chốt' : 'Giá hiện tại') : 'Giá khởi điểm'), h('div', { class: 'price num' }, money(cur(a)))),
        a.buyNow && !over && cur(a) < a.buyNow ? h('div', { class: 'lbl' }, 'Mua ngay: ' + money(a.buyNow)) : null,
        a.sample ? null : h('div', { class: 'meta' }, h('span', {}, top ? 'Dẫn đầu: ' + top.user : 'Chưa có ai trả giá'), h('span', { class: 'num' }, a.bidCount + ' lượt')),
        h('div', { class: 'meta' }, h('span', {}, a.category + ' · ' + a.seller), a.sample ? null : h('span', { class: 'left num' + (hot ? ' hot' : ''), 'data-end': a.id }, left(a))),
        m ? h('div', { class: 'me ' + m[0] }, m[1]) : null),
      h('button', { class: 'cta' + (over ? '' : ' pri') }, a.sample ? 'Xem sản phẩm' : over ? 'Xem lại phòng' : 'Vào phòng đấu giá')));
  }
}
const star = a => h('button', { class: 'star' + (watch.has(a.id) ? ' on' : ''), title: 'Theo dõi phiên này', 'aria-label': 'Theo dõi', onclick(e) { e.stopPropagation(); user ? send('watch', { id: a.id }) : (toast('Đăng nhập để theo dõi', true), openAuth('login')); } }, '★');
function gallery(a) {
  if (!a.images.length) return null;
  const main = h('img', { src: a.images[0], alt: a.title, style: 'width:100%;max-height:280px;object-fit:contain;background:var(--bg);border-radius:8px' });
  return h('div', {}, main, a.images.length > 1 ? h('div', { class: 'thumbs', style: 'margin-top:6px' }, a.images.map(u => h('img', { src: u, alt: '', onclick: () => main.src = u }))) : null);
}
async function uploadImg(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  const r = await fetch('/upload', { method: 'POST', headers: { 'x-token': token || '' }, body: blob });
  const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.url;
}
const prevImgs = () => $('#imgPrev').replaceChildren(...pending.map((u, i) => h('img', { src: u, alt: 'Ảnh ' + (i + 1), title: 'Bấm để xoá', onclick() { pending.splice(i, 1); prevImgs(); } })));
$('#imgFiles').onchange = async e => {
  for (const f of [...e.target.files].slice(0, 4 - pending.length)) {
    uploading++; try { pending.push(await uploadImg(f)); prevImgs(); } catch (err) { toast(err.message || 'Không tải được ảnh này', true); } uploading--;
  }
  e.target.value = '';
};
const typers = {};
function updTyping() { const n = Object.keys(typers).filter(u => Date.now() - typers[u] < 3000); $('#rTyping').textContent = n.length ? n.join(', ') + ' đang nhập…' : ''; }
function feedEl(e) {
  const a = auctions.get(sel), t = new Date(e.at).toLocaleTimeString('vi-VN');
  if (e.k === 'bid') return h('div', { class: 'm bid', title: t }, `${e.user} trả ${money(e.amount)}` + (e.extended ? ' · +30 giây' : ''));
  if (e.k === 'sys') return h('div', { class: 'm sys', title: t }, e.text);
  if (e.k === 'mc') return h('div', { class: 'm mc', title: t }, h('b', {}, 'MC Búa Vàng: '), e.text);
  return h('div', { class: 'm' + (e.user === user ? ' me' : ''), title: t }, h('b', {}, e.user + (a && e.user === a.seller ? ' (người bán)' : '') + ': '), e.text);
}
function addFeed(e) {
  const f = $('#rFeed'), near = f.scrollHeight - f.scrollTop - f.clientHeight < 90;
  f.append(feedEl(e)); while (f.children.length > 200) f.firstChild.remove();
  if (near || e.user === user) f.scrollTop = f.scrollHeight;
}
function openView(id) {
  sel = id; $('#rFeed').replaceChildren(); $('#rMembers').replaceChildren(); $('#rTyping').textContent = '';
  renderView(false); history.replaceState(null, '', '#' + id);
  send('join', { id }); if (!$('#dView').open) $('#dView').showModal();
}
function renderView(keep) {
  const a = auctions.get(sel); if (!a) return;
  const old = keep && $('#bidAmt') ? $('#bidAmt').value : '';
  const top = a.bids.at(-1), min = top ? top.amount + a.increment : a.startPrice, over = isOver(a), m = mine(a);
  const input = h('input', { id: 'bidAmt', type: 'number', min, step: a.increment, value: old || min, 'aria-label': 'Số tiền bạn trả' });
  const go = h('button', { class: 'pri', onclick: () => send('bid', { id: a.id, amount: Number(input.value) }) }, 'Đặt giá');
  const reason = a.sample ? 'Mặt hàng trưng bày chưa nhận trả giá.' : over ? null : !user ? 'login' : a.seller === user ? 'Đây là phiên của bạn nên bạn không thể đặt giá.' : top && top.user === user ? 'Bạn đang dẫn đầu. Chờ người khác trả cao hơn thì bạn mới đặt tiếp được.' : (wallet.available || 0) < min ? 'Số dư khả dụng không đủ cho mức giá này.' : null;
  const can = !a.sample && !over && user && !reason;
  input.disabled = go.disabled = !can;
  $('#dView').classList.toggle('showcase-room', !!a.sample);
  $('#rCopy').textContent = a.sample ? 'Sao chép liên kết sản phẩm' : 'Sao chép link phòng';
  $('#rClose').textContent = a.sample ? 'Đóng' : 'Rời phòng';
  $('#rTitle').textContent = a.title;
  $('#rSub').replaceChildren(`${a.category} · Người bán: ${a.seller} · `, a.sample ? 'Trưng bày' : h('span', { class: 'left num', 'data-end': a.id }, left(a)));
  $('#chatIn').placeholder = a.sample ? 'Trao đổi chưa mở cho mặt hàng trưng bày' : user ? 'Nhắn trong phòng… (gõ @mc để hỏi MC)' : 'Đăng nhập để chat';
  $('#chatIn').disabled = !!a.sample;
  $('#fChat').querySelector('button').disabled = !!a.sample;
  const leftChildren = [
    gallery(a),
    a.desc ? h('p', {}, a.desc) : null,
    h('div', { class: 'pbox' },
      h('div', { class: 'lbl' }, a.sample ? 'Giá tham khảo' : over ? 'Giá chốt' : top ? 'Giá hiện tại, dẫn đầu: ' + top.user : 'Giá khởi điểm, chưa có ai trả'),
      h('div', { class: 'price num flash' }, money(cur(a))),
      m ? h('div', { class: 'me ' + m[0], style: 'display:inline-block;margin-top:6px' }, m[1]) : null),
    a.sample ? h('div', { class: 'notice showcase-notice' }, 'Sản phẩm thuộc danh mục trưng bày. Phiên đấu giá và giao dịch chưa được mở.') : over ? h('div', { class: 'notice' }, a.winner ? `Phiên đã kết thúc. Người thắng: ${a.winner}.` : 'Phiên đã kết thúc, không có người thắng.') : [
      reason === 'login' ? h('div', { class: 'notice' }, 'Bạn cần đăng nhập để đặt giá và chat. ', h('button', { class: 'link', onclick: () => openAuth('login') }, 'Đăng nhập ngay')) : reason ? h('div', { class: 'notice' }, reason) : null,
      h('label', { class: 'f' }, `Giá bạn muốn trả (tối thiểu ${money(min)}, mỗi lần tăng ít nhất ${money(a.increment)})`),
      h('div', { class: 'row' }, input, go),
      h('div', { class: 'row', style: 'margin-top:8px' }, [1, 3, 5].map(k => h('button', { disabled: !can, onclick() { input.value = min + a.increment * (k - 1); } }, k === 1 ? 'Giá tối thiểu' : '+' + (k - 1) + ' bước'))),
      a.buyNow && cur(a) < a.buyNow && user && a.seller !== user ? h('button', { class: 'pri', style: 'width:100%;margin-top:10px', onclick() { if (confirm('Mua ngay với giá ' + money(a.buyNow) + '? Phiên sẽ kết thúc ngay.')) send('buynow', { id: a.id }); } }, 'Mua ngay ' + money(a.buyNow)) : null,
      h('p', { class: 'rules' }, 'Quy tắc: hết giờ, người trả cao nhất thắng. Bid trong 30 giây cuối sẽ cộng thêm 30 giây.')],
    a.sample ? null : h('h4', {}, `Lịch sử trả giá (${a.bidCount})`),
    a.sample ? null : h('div', { class: 'hist' }, a.bids.length ? [...a.bids].reverse().map(b => h('div', {}, h('span', {}, b.user), h('span', { class: 'num' }, money(b.amount) + ' · ' + new Date(b.at).toLocaleTimeString('vi-VN')))) : h('div', {}, 'Chưa có lượt trả giá nào')),
    a.seller === user && !over && !a.bids.length ? h('button', { style: 'margin-top:12px', onclick: () => send('cancel', { id: a.id }) }, 'Huỷ phiên này') : null
  ].flat(Infinity).filter(x => x != null);
  $('#rLeft').replaceChildren(...leftChildren);
}

$('#dView').addEventListener('close', () => { if (ws && ws.readyState === 1) ws.send('{"t":"leave"}'); sel = null; history.replaceState(null, '', location.pathname); });
$('#btnCreate').onclick = () => user ? $('#dCreate').showModal() : (toast('Hãy đăng nhập để đăng sản phẩm', true), openAuth('login'));
$('#authClose').onclick = () => $('#dAuth').close();
$('#authSwitch').onclick = () => openAuth(mode === 'login' ? 'register' : 'login');
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('#fAuth').onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); send(mode, { username: f.get('username'), password: f.get('password') }); };
const endPreview = () => { const m = +$('#fCreate').minutes.value; $('#endPreview').textContent = m > 0 ? 'Phiên sẽ kết thúc lúc ' + new Date(nowS() + m * 60000).toLocaleString('vi-VN') + '.' : ''; };
$('#fCreate').addEventListener('input', endPreview); $('#btnCreate').addEventListener('click', endPreview);
$('#fCreate').onsubmit = e => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
  if (uploading) return toast('Ảnh đang tải lên, chờ một chút rồi đăng nhé', true);
  send('create', { ...f, startPrice: +f.startPrice, increment: +f.increment, minutes: +f.minutes, buyNow: +f.buyNow || 0, images: pending });
  pending = []; prevImgs(); $('#dCreate').close(); e.target.reset();
};
const askMc = q => user ? send('askmc', { q }) : (toast('Đăng nhập để hỏi MC', true), openAuth('login'));
['Phiên nào sắp kết thúc?', 'Phiên nào giá cao nhất?', 'Đặt giá thế nào?'].forEach(q => $('#chips').append(h('button', { onclick: () => askMc(q) }, q)));
$('#fMc').onsubmit = e => { e.preventDefault(); const q = $('#mcQ').value.trim(); if (q) { askMc(q); $('#mcQ').value = ''; } };
$('#mcVoice').onchange = e => { if (!e.target.checked && window.speechSynthesis) speechSynthesis.cancel(); };
['q', 'cat', 'filter', 'sort'].forEach(id => $('#' + id).addEventListener('input', () => render()));
setInterval(() => document.querySelectorAll('[data-end]').forEach(el => {
  const a = auctions.get(el.dataset.end); if (!a) return;
  el.textContent = left(a); el.classList.toggle('hot', !isOver(a) && a.endsAt - nowS() < 60000);
}), 1000);
$('#rClose').onclick = () => $('#dView').close();
$('#rCopy').onclick = () => { const u = location.origin + '/#' + sel; navigator.clipboard.writeText(u).then(() => toast(auctions.get(sel)?.sample ? 'Đã sao chép liên kết sản phẩm' : 'Đã sao chép link phòng'), () => toast(u)); };
$('#fChat').onsubmit = e => { e.preventDefault(); const i = $('#chatIn'); if (!user) { toast('Đăng nhập để chat', true); return openAuth('login'); } if (i.value.trim()) { send('chat', { text: i.value }); i.value = ''; } };
let lastTyp = 0;
$('#chatIn').addEventListener('input', () => { if (user && ws.readyState === 1 && Date.now() - lastTyp > 2000) { lastTyp = Date.now(); ws.send('{"t":"typing"}'); } });
setInterval(updTyping, 1000);

const walletDepositButton = document.getElementById('walletDeposit');
if (walletDepositButton) {
  walletDepositButton.addEventListener('click', () => {
    if (!user) { toast('Đăng nhập để nạp ví', true); return openAuth('login'); }
    const amount = Number(document.getElementById('walletAmount').value);
    if (!(amount >= 10000 && amount <= 100000000)) return toast('Số tiền nạp từ 10.000 đến 100.000.000 ₫', true);
    send('deposit', { amount });
  });
}

userBox(); connect();
