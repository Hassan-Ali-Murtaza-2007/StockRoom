import { applyEvent, dayKey, daySummary, money, newState, operationNames, saleTotal, timeZone, validateEvent } from './domain.js';
import { api, enqueue, get, list, put, syncAccount } from './offline.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const native = globalThis.ShopAndroid;
const esc = (value = '') => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const dollars = (cents) => (cents / 100).toFixed(2).replace(/\.00$/, '');
const cents = (amount) => Math.round(Number(amount) * 100);
const int = (value) => Number(value);
const all = Object.values;
const dateLabel = (time = Date.now(), detail = true) => new Intl.DateTimeFormat('en-PK', {
  timeZone, ...(detail ? { weekday: 'short' } : {}), month: 'short', day: 'numeric',
}).format(new Date(time));
const timeLabel = (value) => new Intl.DateTimeFormat('en-PK', {
  timeZone, hour: 'numeric', minute: '2-digit',
}).format(new Date(value));
const uuid = () => crypto.randomUUID();

const paths = {
  home: '<rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/>',
  cart: '<path d="M3 4h2l2.2 10h11.5l2.3-7H6"/><circle cx="9" cy="19" r="1"/><circle cx="17" cy="19" r="1"/>',
  box: '<path d="m12 3 9 5v8l-9 5-9-5V8l9-5Zm0 9 9-4m-9 4-9-4m9 4v9m-4.5-15.5 9 5"/>',
  people: '<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-16a3 3 0 0 1 0 6m4 10v-2a4 4 0 0 0-3-4"/>',
  truck: '<path d="M2 5h13v12H2zM15 9h4l3 4v4h-7"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  receipt: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm3 5h8m-8 4h8m-8 4h4"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 8V6l14-3m4 8h-6a2 2 0 0 0 0 4h6m-5-2h.01"/>',
  bank: '<path d="m3 9 9-5 9 5H3Zm1 11h16M6 10v7m6-7v7m6-7v7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  transfer: '<path d="M4 7h15m-4-4 4 4-4 4m5 6H5m4-4-4 4 4 4"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle fill="currentColor" stroke="none" cx="8" cy="7" r="2.1"/><circle fill="currentColor" stroke="none" cx="16" cy="17" r="2.1"/>',
  exit: '<path d="M12 4H5v16h7m-2-8h11m-4-4 4 4-4 4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  activity: '<path d="M3 12h5l3-7 3 14 3-7h4"/>',
  warn: '<path d="m12 4 9 16H3L12 4Zm0 6v4m0 2.5v.5"/>',
  printer: '<rect x="6" y="3" width="12" height="5" rx="1"/><path d="M6 17H3V9h18v8h-3m-12-4h12v8H6v-8Zm1-2h.01"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 20h14"/>',
  share: '<path d="M8 12h7m-3-3 3 3-3 3m2-11a8 8 0 1 0 4 13l3 1-1-4a8 8 0 0 0-6-10Z"/>',
};
const icon = (name, size = 20) => '<svg aria-hidden="true" width="' + size + '" height="' + size
  + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'
  + (paths[name] || paths.box) + '</svg>';

const links = {
  dashboard: ['Dashboard', 'home'], checkout: ['New sale', 'cart'], inventory: ['Inventory', 'box'],
  customers: ['Customer khata', 'people'], suppliers: ['Suppliers', 'truck'],
  receipts: ['Receipts', 'receipt'], cash: ['Cash & transfers', 'wallet'], team: ['Team & sync', 'settings'],
};
const staffLinks = ['checkout', 'inventory', 'customers', 'suppliers', 'receipts'];
const methods = [['cash', 'Cash'], ['bank', 'Bank transfer']];
const act = (action, content, cls = 'button secondary', id = '') => '<button type="button" class="' + cls
  + '" data-act="' + action + '"' + (id ? ' data-id="' + esc(id) + '"' : '') + '>' + content + '</button>';
const link = (view, text, cls = 'text-button') => act('nav', text, cls, view);
const buttonIcon = (action, label, symbol, cls, id) => act(action, icon(symbol, 17) + '<span>' + label + '</span>', cls, id);
const brand = () => '<div class="brand"><img src="./icon.svg" width="40" height="40" alt=""><div><strong>Stockroom</strong><span>Shop workspace</span></div></div>';
const options = (entries, selected = '') => entries.map(([value, label]) => '<option value="' + esc(value)
  + '"' + (value === selected ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
const optionList = (records, getName = (entry) => entry.name) => all(records).sort((a, b) => getName(a).localeCompare(getName(b)))
  .map((item) => [item.id, getName(item)]);
const label = (name, field, content) => '<label class="field" for="' + field + '"><span>' + name + '</span>' + content + '</label>';
const input = (id, type, attr = '') => '<input id="' + id + '" name="' + id + '" type="' + type + '" ' + attr + '>';
const field = (name, id, attr = '', type = 'text') => label(name, id, input(id, type, attr));
const select = (name, id, entries, selected) => label(name, id, '<select id="' + id + '" name="' + id + '">'
  + options(entries, selected) + '</select>');
const valueField = (name, id = 'amount', attr = 'required') => field(name, id, 'min="0" step=".01" inputmode="decimal" ' + attr, 'number');
const qtyField = (name, id = 'quantity', attr = 'required') => field(name, id, 'step="1" inputmode="numeric" ' + attr, 'number');
const empty = (head, body, symbol = 'box') => '<div class="empty"><div class="empty-icon">' + icon(symbol, 24) + '</div><strong>'
  + head + '</strong><p>' + body + '</p></div>';
const table = (headings, entries, fallback) => entries.length ? '<div class="table-wrap"><table><thead><tr>'
  + headings.map((heading) => '<th scope="col">' + heading + '</th>').join('') + '</tr></thead><tbody>'
  + entries.map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' : fallback;
const cell = (name, detail) => '<strong class="cell-title">' + esc(name) + '</strong><span class="cell-detail">' + esc(detail) + '</span>';
const tag = (text, color = 'neutral') => '<span class="tag ' + color + '">' + esc(text) + '</span>';
const visualAmount = (amount) => '<strong class="table-money">' + money(amount) + '</strong>';

let session;
let snapshot;
let shop = newState();
let pending = [];
let dismissed = new Set();
let device;
let demo = false;
let online = navigator.onLine;
let syncBusy = false;
let syncError = '';
let view = 'checkout';
let selectedDay = dayKey();
let currentSearch = '';
let menuOpen = false;
let cart = [];
let draft = { customer: '', method: 'cash', amount: '' };
let toastTimer;

const owner = () => session?.user.role === 'owner';
const cartTotal = () => saleTotal(cart);
const productName = (item) => item.model + ' · ' + item.variant;
const initials = (name) => name.split(/\s+/).slice(0, 2).map((word) => word[0] || '').join('').toUpperCase();

function notify(message, error = false) {
  toast.innerHTML = icon(error ? 'warn' : 'check', 18) + '<span>' + esc(message) + '</span>';
  toast.className = 'toast visible' + (error ? ' error-toast' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.className = 'toast'; }, 4200);
}

function login() {
  app.innerHTML = '<main class="login-shell"><div class="login-visual"><div class="login-grid"></div>'
    + '<div class="login-brand">' + brand() + '</div><div class="login-pitch"><div class="login-cube">' + icon('box', 58)
    + '</div><h1>Your shop,<br>in one place.</h1><p>Sales, stock and khata for your mobile accessories counter.</p></div></div>'
    + '<section class="login-side"><div class="login-form">' + brand()
    + '<h2>Sign in</h2><p>Open your shop workspace.</p><form id="login-form">'
    + field('Username', 'username', 'required autocomplete="username" autocapitalize="none" placeholder="Your username"')
    + field('Password', 'password', 'required autocomplete="current-password" placeholder="Your password"', 'password')
    + '<p class="form-error" id="login-error" role="alert"></p><button class="button primary" type="submit">Sign in</button></form>'
    + (demo ? '<div class="demo-access"><span>Explore sample data</span><div>'
      + act('demo-login', 'Owner dashboard', 'button secondary', 'owner')
      + act('demo-login', 'Sales counter', 'button secondary', 'sales') + '</div></div>' : '') + '</div></section></main>';
}

function syncBadge() {
  const queued = pending.filter((entry) => !entry.error).length;
  const errors = pending.filter((entry) => entry.error && !dismissed.has(entry.id)).length;
  if (errors || syncError) return ['amber', errors ? errors + ' need review' : 'Sync needs attention'];
  if (!online) return ['amber', queued ? 'Offline · ' + queued + ' saved' : 'Offline'];
  if (queued) return ['purple', queued + ' pending'];
  return ['green', 'Synced'];
}

function paintSync() {
  const status = document.querySelector('#sync-status');
  if (!status) return;
  const [color, text] = syncBadge();
  status.innerHTML = '<i class="dot ' + color + '"></i>' + esc(text);
}

function render() {
  if (!session) return login();
  const primary = (owner() ? ['dashboard', ...staffLinks] : staffLinks).slice(0, 4);
  const secondary = owner() ? ['suppliers', 'receipts', 'cash', 'team'] : ['receipts'];
  const nav = (targets) => targets.map((target) => act('nav',
    icon(links[target][1]) + '<span>' + links[target][0] + '</span>',
    'nav-link' + (view === target ? ' active' : ''), target).replace(
    'data-act=', (target === view ? 'aria-current="page" ' : '') + 'data-act=',
  )).join('');
  const heading = links[view][0];
  const pages = { dashboard, checkout, inventory, customers, suppliers, receipts, cash, team };
  app.innerHTML = '<div class="layout"><aside id="navigation" class="sidebar' + (menuOpen ? ' opened' : '') + '">' + brand()
    + '<div class="nav-caption">Workspace</div><nav aria-label="Workspace">' + nav(primary) + '</nav>'
    + '<div class="nav-caption">Manage</div><nav aria-label="Manage">' + nav(secondary) + '</nav>'
    + '<div class="sidebar-bottom"><div class="account"><span class="avatar">' + esc(initials(session.user.name))
    + '</span><div><strong>' + esc(session.user.name) + '</strong><span>' + (owner() ? 'Owner' : 'Salesperson')
    + '</span></div>' + act('logout', icon('exit', 18), 'icon-button sign-out').replace('<button ', '<button aria-label="Sign out" ') + '</div></div></aside>'
    + (menuOpen ? act('menu', '', 'scrim').replace('<button ', '<button aria-label="Close menu" ') : '') + '<main class="workspace"><header class="topbar">'
    + '<div class="topbar-start">' + act('menu', icon('menu'), 'icon-button mobile-menu').replace('<button ',
      '<button aria-label="Open menu" aria-controls="navigation" aria-expanded="' + menuOpen + '" ')
    + '<span>' + heading + '</span></div><div class="topbar-actions">'
    + '<span class="top-date">' + icon('calendar', 17) + dateLabel() + '</span>'
    + act('sync', '', 'sync-status', '').replace('data-act="sync"', 'id="sync-status" data-act="sync"')
    + '</div></header><div class="content">' + pages[view]() + '</div></main></div>';
  paintSync();
}

function pageTitle(title, text, actions = '') {
  return '<div class="page-title"><div><h1>' + title + '</h1><p>' + text + '</p></div>'
    + (actions ? '<div class="actions">' + actions + '</div>' : '') + '</div>';
}

const metric = (title, value, hint, name, color, action) => '<section class="metric"><div class="metric-top"><div class="metric-icon '
  + color + '">' + icon(name) + '</div>' + link(action, title, 'metric-label') + '</div><strong class="metric-value">'
  + value + '</strong><span class="metric-hint">' + hint + '</span></section>';

function activityList(entries, limit = Infinity) {
  if (!entries.length) return empty('No activity yet', 'Sales and other entries will appear here.', 'activity');
  return '<div class="activity-list">' + [...entries].sort((a, b) => b.time - a.time).slice(0, limit).map((entry) => {
    const style = {
      sale: ['cart', 'violet'], collection: ['wallet', 'mint'], expense: ['receipt', 'peach'],
      withdrawal: ['transfer', 'peach'], delivery: ['box', 'blue'], bankConfirm: ['bank', 'mint'],
    }[entry.type] || ['activity', 'blue'];
    return '<div class="activity"><div class="activity-icon ' + style[1] + '">' + icon(style[0], 18)
      + '</div><div class="activity-info"><strong>' + esc(operationNames[entry.type] || entry.type) + '</strong><span>'
      + esc(entry.label) + '</span></div><div class="activity-amount"><strong>'
      + (entry.amount === null ? '—' : money(entry.amount)) + '</strong><span>' + timeLabel(entry.time) + '</span></div></div>';
  }).join('') + '</div>';
}

function dashboard() {
  const summary = daySummary(shop, selectedDay);
  const issues = all(shop.products).filter((product) => product.stock < 0).length
    + shop.counts.filter((count) => count.amount !== count.expected).length;
  const right = '<div class="date-control">' + icon('calendar', 17) + '<label class="sr-only" for="day-filter">Dashboard date</label>'
    + input('day-filter', 'date', 'value="' + selectedDay + '"') + '</div>'
    + link('checkout', icon('plus', 18) + '<span>New sale</span>', 'button primary');
  const quick = (action, symbol, title, text, color) => act(action, '<span class="quick-icon ' + color + '">'
    + icon(symbol, 21) + '</span><span class="quick-label"><strong>' + title + '</strong><span>' + text + '</span></span>', 'quick-action');
  return '<section class="welcome"><div class="welcome-content"><span class="welcome-date">' + icon('calendar', 16) + dateLabel()
    + '</span><h1>Shop overview</h1></div>'
    + '<div class="welcome-tools">' + right + '</div><div class="hero-shape hero-one"></div><div class="hero-shape hero-two"></div></section>'
    + '<div class="metrics" aria-label="Shop totals">'
    + metric('Sales', money(summary.sales), summary.saleCount + ' ' + (summary.saleCount === 1 ? 'sale' : 'sales') + ' recorded', 'cart', 'violet', 'receipts')
    + metric('Received', money(summary.received), money(summary.cash) + ' cash · ' + money(summary.bank) + ' bank', 'transfer', 'mint', 'cash')
    + metric('Cash in drawer', money(shop.drawer), shop.drawerCount ? 'Last counted ' + timeLabel(shop.drawerCount.time) : 'Expected cash balance', 'wallet', 'blue', 'cash')
    + metric('Owed by customers', money(summary.owed), all(shop.customers).filter((customer) => customer.due > 0).length + ' open khata balances', 'people', 'peach', 'customers')
    + '</div><div class="dashboard-grid"><section class="panel"><div class="panel-heading"><div><h2>Recent activity</h2><p>Transactions for the selected day</p></div>'
    + link('receipts', 'View receipts') + '</div>' + activityList(summary.entries, 6) + '</section>'
    + '<section class="panel"><div class="panel-heading"><h2>Quick actions</h2></div><div class="quick-list">'
    + quick('delivery', 'truck', 'Receive stock', 'Add a supplier delivery', 'violet')
    + quick('collection', 'people', 'Collect khata', 'Record a customer payment', 'mint')
    + quick('withdrawal', 'wallet', 'Withdraw cash', 'Record cash you take out', 'blue')
    + quick('count', 'box', 'Spot count', 'Compare shelf stock with the app', 'peach')
    + '</div></section></div><div class="review-strip"><span>' + icon('bank', 17) + link('cash', money(summary.pendingBank) + ' in transfers to verify')
    + '</span><span>' + icon('truck', 17) + link('suppliers', money(summary.payable) + ' owed to suppliers')
    + '</span><span>' + icon('box', 17) + link('inventory', issues + ' stock ' + (issues === 1 ? 'discrepancy' : 'discrepancies')) + '</span></div>';
}

function searchControl(placeholder) {
  return '<label class="searchbox">' + icon('search', 20) + '<span class="sr-only">Search products</span>'
    + input('product-search', 'search', 'value="' + esc(currentSearch) + '" autocomplete="off" placeholder="' + placeholder + '"') + '</label>';
}

function matchingProducts() {
  const words = currentSearch.trim().toLowerCase().split(/\s+/);
  return all(shop.products).filter((product) => {
    const terms = (product.model + ' ' + product.name + ' ' + product.variant).toLowerCase();
    return words.every((word) => terms.includes(word));
  }).sort((a, b) => a.model.localeCompare(b.model) || a.name.localeCompare(b.name));
}

function productResults() {
  const groups = new Map();
  for (const product of matchingProducts()) {
    const group = product.model + ' · ' + product.name;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(product);
  }
  if (!groups.size) return empty('No matching products', 'Search by model, product name or variant.', 'search');
  return [...groups].map(([name, items]) => '<section class="product-group"><h3>' + esc(name)
    + '</h3><div class="variant-list">' + items.map((product) => act('add-cart',
    '<span class="variant-icon">' + icon('box', 19) + '</span><span class="variant-info"><strong>' + esc(product.variant)
    + '</strong><span>' + product.stock + ' in stock</span></span><span class="variant-price">' + money(product.price)
    + '</span><span class="variant-add">' + icon('plus', 17) + '</span>', 'variant', product.id)).join('') + '</div></section>').join('');
}

function cartContent() {
  if (!cart.length) return empty('Cart is empty', 'Choose a product variant to begin.', 'cart');
  return '<div class="cart-lines">' + cart.map((line) => {
    const product = shop.products[line.product];
    return '<div class="cart-line"><div class="cart-line-top"><div>' + cell(product.model, product.variant) + '</div>'
      + act('remove-cart', icon('close', 16), 'icon-button', product.id).replace('<button ', '<button aria-label="Remove item" ') + '</div>'
      + '<div class="cart-line-grid"><label><span>Quantity</span><input data-cart-field="quantity" data-id="' + product.id
      + '" type="number" min="1" step="1" inputmode="numeric" value="' + line.quantity + '" required></label><label><span>Unit price (Rs)</span>'
      + '<input data-cart-field="price" data-id="' + product.id + '" type="number" min="0" step=".01" inputmode="decimal" value="'
      + dollars(line.price) + '" required></label><strong data-line-total="' + product.id + '">' + money(line.quantity * line.price) + '</strong></div></div>';
  }).join('') + '</div><div class="cart-fields">' + select('Customer', 'sale-customer',
    [['', 'Walk-in customer'], ...optionList(shop.customers)], draft.customer)
    + act('customer', icon('plus', 15) + ' Add customer', 'text-button')
    + select('Payment method', 'sale-method', methods, draft.method)
    + valueField('Amount received (Rs)', 'sale-amount', 'max="' + dollars(cartTotal()) + '" placeholder="' + dollars(cartTotal())
      + '" value="' + esc(draft.amount) + '"')
    + '</div><div class="sale-totals"><div><span>Sale total</span><strong id="sale-total">' + money(cartTotal())
    + '</strong></div><div id="sale-due-row"><span>To customer khata</span><strong id="sale-due">'
    + money(Math.max(0, cartTotal() - (draft.amount === '' ? cartTotal() : cents(draft.amount)))) + '</strong></div></div>'
    + '<p class="form-error" role="alert" id="sale-error"></p><button class="button primary full" type="submit">'
    + icon('check', 18) + ' Save sale</button>';
}

function checkout() {
  return pageTitle('New sale', 'Find a product, choose a variant, and record payment.',
    buttonIcon('collection', 'Collect khata', 'wallet') + buttonIcon('expense', 'Record expense', 'receipt'))
    + '<div class="checkout-grid"><section class="panel product-panel">' + searchControl('Search model, product or variant')
    + '<div id="product-results" class="product-results">' + productResults() + '</div></section>'
    + '<section class="panel cart-panel" id="current-sale"><div class="panel-heading"><h2>Current sale</h2>'
    + tag(cart.length + (cart.length === 1 ? ' item' : ' items'))
    + '</div><form id="sale-form">' + cartContent() + '</form></section></div>'
    + (cart.length ? act('show-cart', icon('cart', 17) + ' View sale · <span id="mobile-cart-total">' + money(cartTotal())
      + '</span>', 'button primary mobile-cart') : '');
}

function inventoryRows() {
  return table(['Product', 'Variant', 'Suggested price', 'Expected stock', ''], matchingProducts().map((item) => [
    cell(item.model, item.name), tag(item.variant, 'violet'), money(item.price), item.stock < 0
      ? tag(item.stock + ' · Check stock', 'peach') : item.stock + ' pieces',
    '<div class="row-actions">' + act('count', 'Spot count', 'text-button', item.id)
      + (owner() ? act('productUpdate', 'Edit', 'text-button', item.id) : '') + '</div>',
  ]), empty('No matching stock', 'Add a product or try another search.'));
}

function inventory() {
  const counts = [...shop.counts].sort((a, b) => b.time - a.time).slice(0, 20);
  return pageTitle('Inventory', 'See expected stock by model and variant.',
    buttonIcon('delivery', 'Receive stock', 'truck') + (owner() ? buttonIcon('product', 'Add product', 'plus', 'button primary') : ''))
    + '<section class="panel"><div class="panel-heading inventory-heading">' + searchControl('Search your inventory')
    + (owner() ? buttonIcon('adjustment', 'Adjust stock', 'settings') : '') + '</div><div id="inventory-rows">' + inventoryRows()
    + '</div></section><section class="panel stacked"><div class="panel-heading"><div><h2>Spot counts</h2><p>Physical observations and differences</p></div>'
    + buttonIcon('count', 'New count', 'plus') + '</div>' + table(['Product', 'Counted', 'Expected', 'Difference', 'Recorded'],
    counts.map((entry) => [esc(productName(shop.products[entry.product])), entry.amount, entry.expected,
      tag(String(entry.amount - entry.expected), entry.amount === entry.expected ? 'mint' : 'peach'),
      esc(entry.actor) + ' · ' + dateLabel(entry.time, false),
    ]), empty('No counts recorded', 'Spot-check selected products without counting the whole shop.')) + '</section>';
}

function customers() {
  return pageTitle('Customer khata', 'Track what each customer owes and record payments.',
    buttonIcon('collection', 'Collect payment', 'wallet') + buttonIcon('customer', 'Add customer', 'plus', 'button primary'))
    + '<section class="panel">' + table(['Customer', 'Outstanding', ''], all(shop.customers).map((item) => [
      cell(item.name, item.phone || 'Customer khata'), visualAmount(item.due),
      item.due > 0 ? act('collection', 'Collect payment', 'text-button', item.id) : tag('Settled', 'mint'),
    ]), empty('No customer accounts', 'Add a customer when you need to record a khata balance.', 'people')) + '</section>'
    + '<section class="panel stacked"><div class="panel-heading"><h2>Recent payments</h2></div>'
    + activityList(shop.history.filter((entry) => entry.type === 'collection')) + '</section>';
}

function suppliers() {
  return pageTitle('Suppliers', 'Manage deliveries, supplier payments and open bills.',
    buttonIcon('delivery', 'Receive stock', 'truck', 'button primary') + (owner() ? buttonIcon('supplier', 'Add supplier', 'plus') : ''))
    + '<section class="panel">' + table(['Supplier', 'Amount due', ''], all(shop.suppliers).map((item) => [
      cell(item.name, item.phone || 'Supplier account'), visualAmount(item.due),
      item.due > 0 ? act('supplierPayment', 'Record payment', 'text-button', item.id) : tag('Settled', 'mint'),
    ]), empty('No suppliers yet', 'Add a supplier to track a delivery or opening balance.', 'truck')) + '</section>'
    + '<section class="panel stacked"><div class="panel-heading"><h2>Recent supplier activity</h2></div>'
    + activityList(shop.history.filter((entry) => ['delivery', 'supplierPayment'].includes(entry.type))) + '</section>';
}

function receipts() {
  const sales = all(shop.sales).sort((a, b) => b.time - a.time);
  return pageTitle('Receipts', 'Open, download, share or print a saved sale.',
    link('checkout', icon('plus', 18) + ' New sale', 'button primary'))
    + '<section class="panel">' + table(['Receipt', 'Customer', 'Recorded by', 'Total', ''], sales.map((sale) => [
      cell(sale.reference, dateLabel(sale.time, false) + ' · ' + timeLabel(sale.time)),
      esc(sale.customerName), esc(sale.actor), visualAmount(sale.total), act('receipt', 'View receipt', 'text-button', sale.id),
    ]), empty('No receipts yet', 'Every completed sale saves a receipt here.', 'receipt')) + '</section>';
}

function cash() {
  const current = shop.drawerCount;
  const transfers = all(shop.bank).sort((a, b) => b.time - a.time);
  return pageTitle('Cash & transfers', 'Review drawer activity and verify payments against your bank.',
    buttonIcon('drawerCount', 'Count drawer', 'check') + buttonIcon('withdrawal', 'Withdraw cash', 'wallet', 'button primary'))
    + '<div class="cash-summary"><section class="metric"><div class="metric-icon blue">' + icon('wallet') + '</div><span>Expected cash in drawer</span>'
    + '<strong class="metric-value">' + money(shop.drawer) + '</strong>' + act('float', 'Add drawer cash', 'text-button') + '</section>'
    + '<section class="metric"><div class="metric-icon mint">' + icon('check') + '</div><span>Last physical count</span><strong class="metric-value">'
    + (current ? money(current.amount) : '—') + '</strong><span class="metric-hint">'
    + (current ? esc(dateLabel(current.time, false)) + ' · Difference ' + money(current.amount - current.expected) : 'Record a count to check the drawer.') + '</span></section></div>'
    + '<section class="panel stacked"><div class="panel-heading"><h2>Bank transfers</h2></div>'
    + table(['Payment', 'Amount', 'Status', ''], transfers.map((entry) => [
      cell(entry.label, dateLabel(entry.time, false) + ' · ' + timeLabel(entry.time)), visualAmount(entry.amount),
      entry.confirmed ? tag('Verified', 'mint') : tag('Awaiting verification', 'peach'),
      entry.confirmed ? '' : act('bankConfirm', 'Verify transfer', 'text-button', entry.id),
    ]), empty('No bank transfers', 'Payments marked as bank transfers will appear here.', 'bank')) + '</section>'
    + '<section class="panel stacked"><div class="panel-heading"><h2>Drawer activity</h2></div>'
    + activityList(shop.history.filter((entry) => entry.cash || ['withdrawal', 'float', 'drawerCount', 'expense', 'supplierPayment', 'return'].includes(entry.type))) + '</section>';
}

function team() {
  return pageTitle('Team & sync', 'Manage staff accounts and check when each device last synced.',
    buttonIcon('user', 'Add salesperson', 'plus', 'button primary')) + '<div class="dashboard-grid">'
    + '<section class="panel"><div class="panel-heading"><h2>Team members</h2></div>'
    + table(['Name', 'Username', 'Role'], (snapshot?.users || []).map((user) => [
      esc(user.name), esc(user.username), tag(user.role === 'owner' ? 'Owner' : 'Salesperson', 'violet'),
    ]), empty('No team members', 'Add a salesperson to open the counter.', 'people')) + '</section>'
    + '<section class="panel"><div class="panel-heading"><h2>Last synced</h2></div>'
    + table(['Device', 'Last seen'], (snapshot?.devices || []).map((item) => [
      cell(item.label, item.username + ' · ' + item.device.slice(-6)), esc(dateLabel(item.lastSeen, false) + ' · ' + timeLabel(item.lastSeen)),
    ]), empty('No synced devices', 'Devices will appear when they connect.', 'transfer')) + '</section></div>';
}

const reviews = () => pending.filter((entry) => entry.error && !dismissed.has(entry.id));
const productOptions = () => optionList(shop.products, productName);
const noteField = () => field('Reason', 'reason', 'required maxlength="160" placeholder="Enter the reason"');
const methodField = (entries = methods) => select('Payment method', 'method', entries);
const quantityAndPrice = () => qtyField('Quantity', 'quantity', 'min="1" value="1" required');
const recordField = (title, id, entries, selected) => select(title, id,
  entries.length ? entries : [['', 'No entries available']], selected);
const stockLine = () => '<div class="delivery-line">' + recordField('Product', 'line-product', productOptions())
  + qtyField('Pieces', 'line-quantity', 'min="1" value="1" required') + '</div>';

function showDialog(title, detail, contents) {
  dialog.innerHTML = '<div class="dialog-header"><div><h2>' + title + '</h2>'
    + (detail ? '<p>' + detail + '</p>' : '') + '</div>'
    + act('close', icon('close'), 'icon-button').replace('<button ', '<button aria-label="Close dialog" ') + '</div>' + contents;
  if (!dialog.open) dialog.showModal();
}

function openForm(type, id = '') {
  const contact = field('Name', 'name', 'required maxlength="160"') + field('Phone (optional)', 'phone', 'maxlength="60"', 'tel');
  const chosen = shop.products[id];
  const productFields = (item) => field('Product name', 'name', 'required maxlength="160" placeholder="Apple battery" value="' + esc(item?.name) + '"')
    + field('Phone model', 'model', 'required maxlength="160" placeholder="iPhone 13 Pro" value="' + esc(item?.model) + '"')
    + field('Variant or brand', 'variant', 'required maxlength="160" placeholder="Interlink A+" value="' + esc(item?.variant) + '"')
    + valueField('Suggested unit price (Rs)', 'price', 'required value="' + (item ? dollars(item.price) : '') + '"');
  const sales = all(shop.sales).sort((a, b) => b.time - a.time);
  const selectedSale = shop.sales[id] || sales[0];
  const activeCustomers = optionList(Object.fromEntries(Object.entries(shop.customers).filter(([, item]) => item.due > 0)),
    (item) => item.name + ' · ' + money(item.due) + ' due');
  const activeSuppliers = optionList(Object.fromEntries(Object.entries(shop.suppliers).filter(([, item]) => item.due > 0)),
    (item) => item.name + ' · ' + money(item.due) + ' due');
  const forms = {
    customer: ['Add customer', 'Create a named account to use for khata.', () => contact
      + (owner() ? valueField('Opening khata balance (Rs)', 'opening', 'value="0" required') : '')],
    supplier: ['Add supplier', 'Record a supplier and any amount you already owe.', () =>
      contact + valueField('Opening amount due (Rs)', 'opening', 'value="0" required')],
    product: ['Add product', 'Create one entry for each model and variant you stock.', () => productFields()
      + qtyField('Opening pieces', 'opening', 'min="0" value="0" required')],
    productUpdate: ['Edit product', 'Update how this product appears in checkout.', () => productFields(chosen)],
    collection: ['Collect khata payment', 'This payment reduces the customer’s outstanding balance.', () =>
      recordField('Customer', 'customer', activeCustomers, id) + valueField('Amount received (Rs)') + methodField()],
    delivery: ['Receive stock', 'Record quantities received and the supplier’s bill total.', () =>
      recordField('Supplier', 'supplier', optionList(shop.suppliers), id)
      + '<div id="delivery-lines">' + stockLine() + '</div>' + act('delivery-line', icon('plus', 16) + ' Add another product', 'text-button')
      + valueField('Supplier bill total (Rs)', 'invoice') + valueField('Paid now (Rs)', 'amount', 'value="0" required') + methodField()],
    supplierPayment: ['Pay supplier', 'Record a payment against the supplier’s balance.', () =>
      recordField('Supplier', 'supplier', activeSuppliers, id) + valueField('Amount paid (Rs)') + methodField()],
    expense: ['Record expense', 'Cash expenses reduce the expected drawer balance.', () => valueField('Amount (Rs)') + methodField() + noteField()],
    withdrawal: ['Withdraw cash', 'Record the amount you took from the shop drawer.', () => valueField('Amount (Rs)') + noteField()],
    float: ['Add drawer cash', 'Record opening cash or cash put into the shop drawer.', () => valueField('Amount (Rs)') + noteField()],
    drawerCount: ['Count drawer', 'Expected drawer cash is ' + money(shop.drawer) + '.', () => valueField('Physical cash counted (Rs)')],
    count: ['Record spot count', 'Count the pieces on the shelf and enter what you find.', () =>
      recordField('Product', 'product', productOptions(), chosen?.id) + qtyField('Pieces physically counted', 'amount', 'min="0" required')],
    adjustment: ['Adjust stock', 'Enter the change in pieces. Use a negative number to remove stock.', () =>
      recordField('Product', 'product', productOptions(), id) + qtyField('Change in quantity') + noteField()],
    bankConfirm: ['Verify bank transfer', 'Confirm that ' + money(shop.bank[id]?.amount) + ' arrived in your account.', () => ''],
    return: ['Record return', 'Pick the returned item and how the customer was credited.', () =>
      recordField('Receipt', 'return-sale', sales.map((sale) => [sale.id, sale.reference + ' · ' + sale.customerName]), selectedSale?.id)
      + '<div id="return-products">' + returnProducts(selectedSale) + '</div>' + quantityAndPrice()
      + methodField([...methods, ['khata', 'Credit customer khata']])
      + '<label class="checkbox"><input type="checkbox" name="restock" checked> Put the item back in stock</label>' + noteField()],
    user: ['Add salesperson', 'The same account can sign in on more than one phone.', () =>
      field('Name', 'name', 'required maxlength="80"')
      + field('Username', 'username', 'required minlength="3" maxlength="32" autocomplete="off"')
      + field('Password', 'password', 'required minlength="8" maxlength="200" autocomplete="new-password"', 'password')],
  };
  const form = forms[type];
  if (!form) return;
  showDialog(form[0], form[1], '<form id="operation-form" data-type="' + type + '" data-id="' + esc(id) + '">'
    + '<div class="dialog-fields">' + form[2]() + '<p id="operation-error" class="form-error" role="alert"></p></div>'
    + '<div class="dialog-actions">' + act('close', 'Cancel', 'button secondary')
    + '<button type="submit" class="button primary">' + (type === 'bankConfirm' ? 'Verify transfer' : 'Save') + '</button></div></form>');
  for (const [index, row] of [...dialog.querySelectorAll('.delivery-line')].entries()) renameLine(row, index);
}

function renameLine(row, index) {
  for (const label of row.querySelectorAll('label')) {
    const control = label.querySelector('select,input');
    const base = control.id.split(':')[0];
    control.id = base + ':' + index;
    label.htmlFor = control.id;
  }
}

function returnProducts(sale) {
  return recordField('Returned product', 'product', (sale?.lines || [])
    .filter((item) => item.quantity > (sale.returned[item.product] || 0))
    .map((item) => [item.product, item.model + ' · ' + item.variant]));
}

function deliveryData(form) {
  const amounts = new Map();
  for (const row of form.querySelectorAll('.delivery-line')) {
    const product = row.querySelector('select').value;
    amounts.set(product, (amounts.get(product) || 0) + int(row.querySelector('input').value));
  }
  return [...amounts].map(([product, quantity]) => ({ product, quantity }));
}

function operationData(form) {
  const values = Object.fromEntries(new FormData(form));
  const { type, id } = form.dataset;
  const sale = values['return-sale'];
  const base = {
    name: values.name?.trim(), phone: values.phone?.trim(), model: values.model?.trim(),
    variant: values.variant?.trim(), reason: values.reason?.trim(), method: values.method,
  };
  const amount = cents(values.amount);
  const opening = cents(values.opening || 0);
  const { customer, supplier, product } = values;
  const pick = (...keys) => Object.fromEntries(keys.map((key) => [key, base[key]]));
  switch (type) {
    case 'product': return { ...pick('name', 'model', 'variant'), price: cents(values.price), opening: int(values.opening) };
    case 'productUpdate': return { product: id, ...pick('name', 'model', 'variant'), price: cents(values.price) };
    case 'customer':
    case 'supplier': return { ...pick('name', 'phone'), opening };
    case 'collection': return { customer, ...pick('method'), amount };
    case 'delivery': return { supplier, lines: deliveryData(form), invoice: cents(values.invoice), amount, ...pick('method') };
    case 'supplierPayment': return { supplier, ...pick('method'), amount };
    case 'expense': return { ...pick('method', 'reason'), amount };
    case 'withdrawal':
    case 'float': return { ...pick('reason'), amount };
    case 'drawerCount': return { amount, expected: shop.drawer };
    case 'count': return { product, amount: int(values.amount), expected: shop.products[product]?.stock };
    case 'adjustment': return { product, quantity: int(values.quantity), ...pick('reason') };
    case 'bankConfirm': return { transfer: id };
    case 'return': return { sale, product, quantity: int(values.quantity), ...pick('method', 'reason'), restock: values.restock === 'on' };
    case 'user': return { name: base.name, username: values.username.trim().toLowerCase(), password: values.password };
    default: throw Error('Unknown operation.');
  }
}

function receiptBody(sale) {
  return '<div class="receipt-head"><strong>Stockroom</strong><span>Sales receipt · ' + esc(sale.reference) + '</span><span>'
    + dateLabel(sale.time) + ' · ' + timeLabel(sale.time) + '</span><span>' + esc(sale.customerName) + '</span></div>'
    + table(['Item', 'Qty', 'Unit', 'Amount'], sale.lines.map((item) => [
      cell(item.model, item.name + ' · ' + item.variant), item.quantity, money(item.price), money(item.price * item.quantity),
    ]), '') + '<dl class="receipt-totals"><div><dt>Sale total</dt><dd>' + money(sale.total)
    + '</dd></div><div><dt>Received at sale · ' + (sale.method === 'cash' ? 'Cash' : 'Bank transfer') + '</dt><dd>'
    + money(sale.amount) + '</dd></div><div><dt>Added to khata</dt><dd>' + money(sale.due) + '</dd></div></dl>';
}

function receiptHtml(sale) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>' + esc(sale.reference)
    + '</title><style>body{font:15px system-ui;margin:32px;color:#1f2540}span{display:block}table{width:100%;border-collapse:collapse;margin:24px 0}'
    + 'td,th{padding:8px;text-align:left;border-bottom:1px solid #ddd}dl div{display:flex;justify-content:space-between}dd{font-weight:bold}</style>'
    + receiptBody(sale) + '</html>';
}

function showReceipt(id) {
  const sale = shop.sales[id];
  if (!sale) return;
  showDialog('Saved receipt', pending.some((item) => item.id === id) ? 'Saved on this device.' : '', '<div class="dialog-fields receipt-paper">'
    + receiptBody(sale) + '</div><div class="dialog-actions wrap">'
    + buttonIcon('return', 'Return', 'transfer', 'button secondary', id)
    + buttonIcon('download', 'Download', 'download', 'button secondary', id)
    + buttonIcon('whatsapp', 'WhatsApp', 'share', 'button secondary', id)
    + buttonIcon('print', 'Print', 'printer', 'button primary', id) + '</div>');
}

function downloadReceipt(id) {
  const sale = shop.sales[id];
  const html = receiptHtml(sale);
  if (native) {
    native.downloadReceipt(sale.reference + '.html', html);
    return;
  }
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  anchor.download = sale.reference + '.html';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

function shareReceipt(id) {
  const sale = shop.sales[id];
  const lines = sale.lines.map((item) => item.model + ' (' + item.variant + ') × ' + item.quantity
    + ' — ' + money(item.price * item.quantity));
  const text = ['Stockroom · ' + sale.reference, dateLabel(sale.time, false) + ' · ' + timeLabel(sale.time),
    sale.customerName, ...lines, 'Total ' + money(sale.total), 'Received ' + money(sale.amount),
    'Added to khata ' + money(sale.due)].join('\n');
  if (native) native.whatsApp(text);
  else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener,noreferrer');
}

function openSync() {
  const [color, status] = syncBadge();
  const pendingRows = pending.filter((entry) => !dismissed.has(entry.id)).map((entry) => [
    cell(operationNames[entry.event.type], entry.error || 'Waiting to upload'),
    timeLabel(entry.event.time),
    entry.error ? act('dismiss', 'Acknowledge', 'text-button', entry.id) : tag('Saved locally', 'violet'),
  ]);
  showDialog('Device sync', '', '<div class="dialog-fields"><p class="sync-detail"><i class="dot ' + color + '"></i>'
    + esc(status) + (snapshot?.syncedAt ? ' · Last sync ' + timeLabel(snapshot.syncedAt) : '') + '</p>'
    + (syncError ? '<p class="form-error">' + esc(syncError) + '</p>' : '')
    + (pendingRows.length ? table(['Record', 'Time', 'Status'], pendingRows, '') : '') + '</div>'
    + '<div class="dialog-actions">' + act('sync-now', 'Sync now', 'button primary') + '</div>');
}

async function restore() {
  if (!session) return;
  const current = session;
  const account = current.user.username;
  const [server, outbox, seen] = await Promise.all([get('snapshot:' + account), list(account), get('dismissed:' + account)]);
  if (session !== current) return;
  snapshot = server;
  pending = outbox;
  dismissed = new Set(seen || []);
  shop = server?.state ? structuredClone(server.state) : newState();
  for (const entry of pending) {
    if (!entry.error && !shop.history.some((history) => history.id === entry.id)) {
      if (validateEvent(shop, entry.event)) applyEvent(shop, entry.event);
    }
  }
}

async function syncNow(force = false) {
  if (!session || syncBusy || (!online && !force)) return;
  syncBusy = true;
  const current = session;
  const lastEntry = shop.history.at(-1)?.id;
  try {
    await syncAccount(current, () => session === current);
    syncError = '';
    online = true;
  } catch (error) {
    if (typeof error.status === 'number') syncError = error.message;
    else online = false;
  } finally {
    syncBusy = false;
  }
  if (current !== session) return;
  await restore();
  const editing = document.activeElement?.matches('input, select, textarea');
  if (!editing && !dialog.open && (view === 'team' || (view !== 'checkout' && lastEntry !== shop.history.at(-1)?.id))) render();
  else paintSync();
}

async function signIn(username, password) {
  const response = await api('login', { body: { username, password, device,
    label: native ? 'Android counter' : (/Mobile/i.test(navigator.userAgent) ? 'Mobile browser' : 'Desktop browser'),
  } });
  const { token, user, ...server } = response;
  await put('snapshot:' + user.username, server);
  await put('session', { token, user });
  session = { token, user };
  syncError = '';
  online = true;
  menuOpen = false;
  view = owner() ? 'dashboard' : 'checkout';
  await restore();
  render();
  if (pending.some((entry) => !entry.error)) void syncNow();
}

async function addEvent(type, data) {
  const { user } = session;
  const event = { id: uuid(), time: Date.now(), actor: user.name, device, type, data };
  if (!validateEvent(shop, event)) {
    throw Error('Check the amounts and make sure the product or account is available.');
  }
  await enqueue(user.username, event);
  await restore();
  return event.id;
}

function resetCart() {
  cart = [];
  draft = { customer: '', method: 'cash', amount: '' };
}

async function perform(action, id) {
  if (action === 'demo-login') {
    try { await signIn(id, id === 'owner' ? 'demo-owner' : 'demo-sales'); }
    catch (error) { document.querySelector('#login-error').textContent = error.message; }
    return;
  }
  if (!session) return;
  switch (action) {
    case 'nav':
      if (!owner() && !staffLinks.includes(id)) return;
      view = id;
      currentSearch = '';
      menuOpen = false;
      render();
      break;
    case 'menu': menuOpen = !menuOpen; render(); break;
    case 'close': dialog.close(); break;
    case 'add-cart': {
      const product = shop.products[id];
      const match = cart.find((entry) => entry.product === id);
      if (match) match.quantity += 1;
      else cart.push({ product: id, quantity: 1, price: product.price });
      render();
      break;
    }
    case 'remove-cart': cart = cart.filter((entry) => entry.product !== id); render(); break;
    case 'show-cart': document.querySelector('#current-sale').scrollIntoView({ behavior: 'smooth' }); break;
    case 'delivery-line': {
      const lines = dialog.querySelector('#delivery-lines');
      lines.insertAdjacentHTML('beforeend', stockLine());
      renameLine(lines.lastElementChild, lines.children.length - 1);
      break;
    }
    case 'receipt': showReceipt(id); break;
    case 'print': if (native) native.printReceipt(receiptHtml(shop.sales[id])); else window.print(); break;
    case 'download': downloadReceipt(id); break;
    case 'whatsapp': shareReceipt(id); break;
    case 'sync': openSync(); break;
    case 'sync-now': await syncNow(true); if (session) openSync(); break;
    case 'dismiss':
      dismissed.add(id);
      await put('dismissed:' + session.user.username, [...dismissed]);
      openSync();
      paintSync();
      break;
    case 'logout': {
      const { token } = session;
      session = null;
      snapshot = null;
      pending = [];
      menuOpen = false;
      resetCart();
      await put('session', null);
      login();
      api('logout', { token, body: {} }).catch(() => {});
      break;
    }
    default: openForm(action, id);
  }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-act]');
  if (!button) return;
  void perform(button.dataset.act, button.dataset.id).catch((error) => notify(error.message, true));
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.id === 'product-search') {
    currentSearch = target.value;
    const results = document.querySelector(view === 'checkout' ? '#product-results' : '#inventory-rows');
    if (results) results.innerHTML = view === 'checkout' ? productResults() : inventoryRows();
  } else if (target.dataset.cartField) {
    const item = cart.find((entry) => entry.product === target.dataset.id);
    item[target.dataset.cartField] = target.dataset.cartField === 'price' ? cents(target.value) : int(target.value);
    document.querySelector('[data-line-total="' + item.product + '"]').textContent = money(item.price * item.quantity);
  } else if (target.id === 'sale-amount') draft.amount = target.value;
  if (target.dataset.cartField || target.id === 'sale-amount') {
    const total = cartTotal();
    const input = document.querySelector('#sale-amount');
    input.max = dollars(total);
    input.placeholder = dollars(total);
    document.querySelector('#sale-total').textContent = money(total);
    const floatingTotal = document.querySelector('#mobile-cart-total');
    if (floatingTotal) floatingTotal.textContent = money(total);
    document.querySelector('#sale-due').textContent = money(Math.max(0, total - (draft.amount === '' ? total : cents(draft.amount))));
  }
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (target.id === 'day-filter' && target.value) { selectedDay = target.value; render(); }
  if (target.id === 'sale-customer') draft.customer = target.value;
  if (target.id === 'sale-method') draft.method = target.value;
  if (target.id === 'return-sale') dialog.querySelector('#return-products').innerHTML = returnProducts(shop.sales[target.value]);
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!['login-form', 'sale-form', 'operation-form'].includes(form.id)) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  if (!button || button.disabled) return;
  button.disabled = true;
  const feedback = form.querySelector('.form-error');
  feedback.textContent = '';
  try {
    if (form.id === 'login-form') {
      await signIn(form.username.value, form.password.value);
      return;
    }
    if (form.id === 'sale-form') {
      const amount = draft.amount === '' ? cartTotal() : cents(draft.amount);
      if (amount < cartTotal() && !draft.customer) throw Error('Select or add a customer for the unpaid balance.');
      const id = await addEvent('sale', { lines: cart, amount, customer: draft.customer, method: draft.method });
      resetCart();
      render();
      showReceipt(id);
      notify('Sale saved on this device.');
    } else {
      const { type } = form.dataset;
      const data = operationData(form);
      if (type === 'user') await api('users', { body: data, token: session.token });
      else {
        const id = await addEvent(type, data);
        if (type === 'customer' && cart.length && view === 'checkout') draft.customer = id;
      }
      dialog.close();
      render();
      notify(type === 'user' ? 'Salesperson added.' : 'Entry saved.');
    }
    void syncNow();
  } catch (error) {
    feedback.textContent = error.message === 'Failed to fetch' ? 'Connect to the internet to finish this step.' : error.message;
  } finally {
    button.disabled = false;
  }
});

window.addEventListener('offline', () => { online = false; paintSync(); });
window.addEventListener('online', () => { online = true; paintSync(); void syncNow(true); });
window.addEventListener('focus', () => { if (session) void syncNow(true); });
setInterval(() => { if (session && navigator.onLine) void syncNow(true); }, 20000);
document.addEventListener('visibilitychange', () => {
  if (session && document.visibilityState === 'visible') void syncNow(true);
});

async function start() {
  device = await get('device');
  if (!device) { device = uuid(); await put('device', device); }
  session = await get('session');
  demo = Boolean(await get('demo-enabled'));
  if (!session) {
    try {
      demo = (await api('config')).demo;
      await put('demo-enabled', demo);
    } catch {}
  } else {
    view = owner() ? 'dashboard' : 'checkout';
    await restore();
    api('config').then(async (config) => {
      if (demo === config.demo) return;
      demo = config.demo;
      await put('demo-enabled', demo);
      if (!session) login();
    }).catch(() => {});
  }
  render();
  if (session) void syncNow(true);
  if ('serviceWorker' in navigator && !native) {
    navigator.serviceWorker.register('./sw.js', { type: 'module' }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', async (event) => {
      if (session && event.data?.type === 'sync-completed') { await restore(); paintSync(); }
    });
  }
}

start().catch((error) => {
  app.innerHTML = '<div class="loading" role="alert">Stockroom could not open its local storage. '
    + esc(error.message) + '</div>';
});
