const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');
const { router, Donation } = require('../src/routes/donations');

test('donations verify only matching captured payments and webhook retries preserve paid status', async () => {
  process.env.RAZORPAY_KEY_ID = 'test-key';
  process.env.RAZORPAY_KEY_SECRET = 'test-secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'webhook-secret';
  const record = { orderId: 'order_1', amountPaise: 10000, currency: 'INR', status: 'created' };
  const oldFind = Donation.findOne;
  const oldUpdate = Donation.updateOne;
  const oldFetch = global.fetch;
  Donation.findOne = () => ({ lean: async () => ({ ...record }) });
  Donation.updateOne = async (filter, update) => {
    if (filter.orderId !== record.orderId || (filter.amountPaise && filter.amountPaise !== record.amountPaise) ||
        (filter.currency && filter.currency !== record.currency) ||
        (filter.status === 'created' && record.status !== 'created') ||
        (filter.status?.$ne === record.status)) return;
    Object.assign(record, update.$set);
  };
  let payment = { id: 'pay_1', order_id: 'order_1', amount: 10000, currency: 'INR', status: 'authorized' };
  let unavailable = false;
  global.fetch = async (...args) => {
    if (String(args[0]).startsWith('https://api.razorpay.com/')) {
      if (unavailable) throw new Error('test provider unavailable');
      return { ok: true, json: async () => payment };
    }
    return oldFetch(...args);
  };
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/donations', router);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}/donations`;
  const post = (path, body, headers = {}) => oldFetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const signature = crypto.createHmac('sha256', 'test-secret').update('order_1|pay_1').digest('hex');
  const verification = { razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: signature };
  const webhook = (event) => {
    const body = { event, payload: { payment: { entity: payment } } };
    const sig = crypto.createHmac('sha256', 'webhook-secret').update(JSON.stringify(body)).digest('hex');
    return post('/webhook', body, { 'x-razorpay-signature': sig });
  };
  try {
    assert.equal((await post('/verify', { ...verification, razorpay_signature: 'invalid' })).status, 400);
    assert.equal((await (await post('/verify', verification)).json()).status, 'pending');
    unavailable = true;
    assert.equal((await (await post('/verify', verification)).json()).status, 'pending');
    unavailable = false;
    payment = { ...payment, status: 'captured', amount: 1 };
    assert.equal((await post('/verify', verification)).status, 400);
    payment.amount = 10000;
    assert.equal((await (await post('/verify', verification)).json()).status, 'paid');
    assert.equal(record.status, 'paid');
    assert.equal((await webhook('payment.captured')).status, 200);
    assert.equal((await webhook('payment.failed')).status, 200);
    assert.equal(record.status, 'paid');
  } finally {
    await new Promise(resolve => server.close(resolve));
    Donation.findOne = oldFind;
    Donation.updateOne = oldUpdate;
    global.fetch = oldFetch;
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
  }
});
