export const timeZone = 'Asia/Karachi';
export const dayKey = (time = Date.now()) => new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(time));

export const money = (amount = 0) => 'Rs ' + new Intl.NumberFormat('en-PK', {
  maximumFractionDigits: 2,
}).format(amount / 100);

export const newState = () => ({
  products: {}, customers: {}, suppliers: {}, sales: {}, bank: {},
  history: [], counts: [], drawerCount: null, drawer: 0,
});

export const saleTotal = (lines) => lines.reduce((sum, line) => sum + line.quantity * line.price, 0);
export const operationNames = {
  sale: 'Sale', collection: 'Khata payment', product: 'Product added', productUpdate: 'Product updated',
  customer: 'Customer added', supplier: 'Supplier added', delivery: 'Stock received',
  supplierPayment: 'Supplier payment', expense: 'Expense', withdrawal: 'Owner withdrawal',
  float: 'Cash added', drawerCount: 'Drawer counted', count: 'Stock counted',
  adjustment: 'Stock adjusted', bankConfirm: 'Transfer verified', return: 'Return',
};

export function applyEvent(state, event) {
  const { id, time, type, data, actor } = event;
  const meta = { id, time, actor };
  const stock = (items) => {
    for (const item of items) {
      const product = state.products[item.product];
      product.stock += item.quantity;
    }
  };
  const received = (amount, method, label) => {
    if (!amount) return;
    if (method === 'cash') state.drawer += amount;
    else state.bank[id] = { ...meta, amount, label, confirmed: false };
  };
  const paid = (amount, method) => {
    if (method === 'cash') state.drawer -= amount;
  };
  const log = (label, amount = null, extra = {}) => {
    state.history.push({ ...meta, type, label, amount, ...extra });
  };

  switch (type) {
    case 'product':
      state.products[id] = { id, name: data.name, model: data.model, variant: data.variant, price: data.price, stock: data.opening };
      log(data.name);
      break;
    case 'productUpdate':
      Object.assign(state.products[data.product], {
        name: data.name, model: data.model, variant: data.variant, price: data.price,
      });
      log(data.name);
      break;
    case 'customer':
      state.customers[id] = { id, name: data.name, phone: data.phone, due: data.opening };
      log(data.name);
      break;
    case 'supplier':
      state.suppliers[id] = { id, name: data.name, phone: data.phone, due: data.opening };
      log(data.name);
      break;
    case 'sale': {
      const total = saleTotal(data.lines);
      const due = total - data.amount;
      const customer = state.customers[data.customer];
      const reference = 'S-' + id.replaceAll('-', '').slice(0, 12).toUpperCase();
      const lines = data.lines.map((line) => {
        const item = state.products[line.product];
        return { ...line, name: item.name, model: item.model, variant: item.variant };
      });
      state.sales[id] = {
        customer: data.customer, amount: data.amount, method: data.method, ...meta, total, due, reference, lines,
        customerName: customer?.name || 'Walk-in customer', returned: {},
      };
      stock(lines.map((line) => ({ ...line, quantity: -line.quantity })));
      if (due) customer.due += due;
      received(data.amount, data.method, reference);
      log(reference + ' · ' + (customer?.name || 'Walk-in'), total, {
        cash: data.method === 'cash' ? data.amount : 0,
        sale: total,
      });
      break;
    }
    case 'collection': {
      const customer = state.customers[data.customer];
      customer.due -= data.amount;
      received(data.amount, data.method, customer.name + ' · Khata');
      log(customer.name, data.amount, { cash: data.method === 'cash' ? data.amount : 0 });
      break;
    }
    case 'delivery': {
      const supplier = state.suppliers[data.supplier];
      stock(data.lines);
      supplier.due += data.invoice - data.amount;
      paid(data.amount, data.method);
      log(supplier.name + ' · ' + data.lines.reduce((sum, line) => sum + line.quantity, 0) + ' pieces', data.invoice);
      break;
    }
    case 'supplierPayment': {
      const supplier = state.suppliers[data.supplier];
      supplier.due -= data.amount;
      paid(data.amount, data.method);
      log(supplier.name, data.amount);
      break;
    }
    case 'expense':
      paid(data.amount, data.method);
      log(data.reason, data.amount);
      break;
    case 'withdrawal':
      state.drawer -= data.amount;
      log(data.reason, data.amount);
      break;
    case 'float':
      state.drawer += data.amount;
      log(data.reason, data.amount);
      break;
    case 'drawerCount':
      if (!state.drawerCount || time >= state.drawerCount.time) {
        state.drawerCount = { ...meta, amount: data.amount, expected: data.expected };
      }
      log('Physical cash count', data.amount);
      break;
    case 'count': {
      const product = state.products[data.product];
      state.counts.push({ ...meta, ...data });
      log(product.name + ' · ' + product.variant + ' · ' + data.amount + ' counted');
      break;
    }
    case 'adjustment': {
      const product = state.products[data.product];
      product.stock += data.quantity;
      log(product.name + ' · ' + data.reason);
      break;
    }
    case 'bankConfirm': {
      const transfer = state.bank[data.transfer];
      transfer.confirmed = true;
      log(transfer.label, transfer.amount);
      break;
    }
    case 'return': {
      const sale = state.sales[data.sale];
      const line = sale.lines.find((item) => item.product === data.product);
      const total = line.price * data.quantity;
      sale.returned[data.product] = (sale.returned[data.product] || 0) + data.quantity;
      if (data.restock) stock([{ product: data.product, quantity: data.quantity }]);
      if (data.method === 'khata') state.customers[sale.customer].due -= total;
      else paid(total, data.method);
      log(sale.reference + ' · ' + data.reason, total, { sale: -total });
      break;
    }
  }
  return state;
}

export function validateEvent(state, event) {
  const { type, data: d } = event;
  const exists = (records, key) => typeof key === 'string' && Object.hasOwn(records, key);
  const bounded = (value, min = 0, max = 100_000_000_00) =>
    Number.isSafeInteger(value) && value >= min && value <= max;
  const label = (value, optional = false) =>
    typeof value === 'string' && value.length <= 160 && (optional || value.trim().length > 0);
  const method = (value) => value === 'cash' || value === 'bank';
  const linesValid = (lines, withPrice) =>
    Array.isArray(lines) && lines.length > 0 && lines.length <= 100
    && new Set(lines.map((line) => line?.product)).size === lines.length
    && lines.every((line) => line && exists(state.products, line.product)
      && bounded(line.quantity, 1, 1_000_000) && (!withPrice || bounded(line.price)));

  switch (type) {
    case 'product':
      return label(d.name) && label(d.model) && label(d.variant)
        && bounded(d.price) && bounded(d.opening, 0, 1_000_000);
    case 'productUpdate':
      return exists(state.products, d.product) && label(d.name) && label(d.model) && label(d.variant) && bounded(d.price);
    case 'customer':
    case 'supplier':
      return label(d.name) && label(d.phone, true) && bounded(d.opening);
    case 'sale': {
      if (!linesValid(d.lines, true) || !method(d.method) || !bounded(d.amount)) return false;
      const total = saleTotal(d.lines);
      return bounded(total) && d.amount <= total
        && (d.customer ? exists(state.customers, d.customer) : d.amount === total);
    }
    case 'collection':
      return exists(state.customers, d.customer) && method(d.method)
        && bounded(d.amount, 1, state.customers[d.customer].due);
    case 'delivery':
      return exists(state.suppliers, d.supplier) && linesValid(d.lines, false)
        && bounded(d.invoice) && bounded(d.amount, 0, d.invoice) && method(d.method);
    case 'supplierPayment':
      return exists(state.suppliers, d.supplier) && method(d.method)
        && bounded(d.amount, 1, state.suppliers[d.supplier].due);
    case 'expense':
      return method(d.method) && label(d.reason) && bounded(d.amount, 1);
    case 'withdrawal':
    case 'float':
      return label(d.reason) && bounded(d.amount, 1);
    case 'drawerCount':
      return bounded(d.amount) && bounded(d.expected, -100_000_000_00);
    case 'count':
      return exists(state.products, d.product) && bounded(d.amount, 0, 1_000_000)
        && bounded(d.expected, -1_000_000, 1_000_000);
    case 'adjustment':
      return exists(state.products, d.product) && bounded(d.quantity, -1_000_000, 1_000_000)
        && d.quantity !== 0 && label(d.reason);
    case 'bankConfirm':
      return exists(state.bank, d.transfer) && !state.bank[d.transfer].confirmed;
    case 'return': {
      if (!exists(state.sales, d.sale) || !label(d.reason) || typeof d.restock !== 'boolean') return false;
      const sale = state.sales[d.sale];
      const line = sale.lines.find((item) => item.product === d.product);
      if (!line || !bounded(d.quantity, 1, line.quantity - (sale.returned[d.product] || 0))) return false;
      return method(d.method) || (d.method === 'khata' && sale.customer
        && state.customers[sale.customer].due >= line.price * d.quantity);
    }
    default:
      return false;
  }
}

export function daySummary(state, day) {
  const entries = state.history.filter((entry) => dayKey(entry.time) === day);
  const transfers = Object.values(state.bank).filter((entry) => dayKey(entry.time) === day);
  const sum = (items, get) => items.reduce((total, entry) => total + get(entry), 0);
  const cash = sum(entries, (entry) => entry.cash || 0);
  const bank = sum(transfers, (entry) => entry.confirmed ? entry.amount : 0);
  return {
    entries, cash, bank, received: cash + bank,
    pendingBank: sum(transfers, (entry) => entry.confirmed ? 0 : entry.amount),
    sales: sum(entries, (entry) => entry.sale || 0),
    saleCount: entries.filter((entry) => entry.type === 'sale').length,
    owed: sum(Object.values(state.customers), (entry) => entry.due),
    payable: sum(Object.values(state.suppliers), (entry) => entry.due),
  };
}
