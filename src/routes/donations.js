const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const schema = new mongoose.Schema({
  orderId: { type: String, required: true, unique: true },
  paymentId: { type: String, default: null },
  amountPaise: { type: Number, required: true, min: 100 },
  currency: { type: String, required: true, enum: ['INR'] },
  status: { type: String, required: true, enum: ['created', 'paid', 'failed'] },
  donorName: { type: String, required: true, maxlength: 150 },
  donorEmail: { type: String, required: true, maxlength: 255 },
  purpose: { type: String, maxlength: 250, default: '' },
}, { timestamps: true, collection: 'online_donations' });
schema.index({ createdAt: -1, _id: -1 });
const Donation = mongoose.models.OnlineDonation || mongoose.model('OnlineDonation', schema);
const router = express.Router();
const limiter = rateLimit({ windowMs: 3600000, max: 30, standardHeaders: true, legacyHeaders: false });
const configured = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const sign = (secret, value) => crypto.createHmac('sha256', secret).update(value).digest('hex');
const equal = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
async function provider(path, options = {}) {
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...options,
    headers: {
      Authorization: `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Razorpay request failed (${response.status})`);
  return response.json();
}

router.get('/config', (_req, res) => res.json({ enabled: configured(), keyId: configured() ? process.env.RAZORPAY_KEY_ID : null }));
router.post('/orders', limiter, async (req, res) => {
  try {
    if (!configured()) return res.status(503).json({ message: 'Donations are not configured' });
    const { name, email, purpose = '' } = req.body || {};
    const amount = typeof req.body?.amount === 'string' && /^\d+$/.test(req.body.amount)
      ? Number(req.body.amount) : req.body?.amount;
    if (!Number.isInteger(amount) || amount < 1 || amount > 10000000 ||
        typeof name !== 'string' || !name.trim() || name.trim().length > 150 ||
        typeof email !== 'string' || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof purpose !== 'string' || purpose.length > 250) {
      return res.status(400).json({ message: 'Enter a valid amount, name and email' });
    }
    const order = await provider('/orders', {
      method: 'POST',
      body: JSON.stringify({ amount: amount * 100, currency: 'INR', receipt: `dn_${crypto.randomBytes(12).toString('hex')}` }),
    });
    if (!order.id || order.amount !== amount * 100 || order.currency !== 'INR') throw new Error('Invalid Razorpay order');
    await Donation.create({ orderId: order.id, amountPaise: order.amount, currency: 'INR', status: 'created',
      donorName: name.trim(), donorEmail: email.trim().toLowerCase(), purpose: purpose.trim() });
    res.status(201).json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: process.env.RAZORPAY_KEY_ID });
  } catch (error) {
    console.error('[donations] order failed:', error.message);
    res.status(500).json({ message: 'Could not start donation' });
  }
});

router.post('/verify', limiter, async (req, res) => {
  try {
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
    if (!configured()) return res.status(503).json({ message: 'Donations are not configured' });
    if (![orderId, paymentId, signature].every(v => typeof v === 'string' && v.length > 0 && v.length <= 200) ||
        !equal(sign(process.env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`), signature)) {
      return res.status(400).json({ message: 'Payment verification failed' });
    }
    const donation = await Donation.findOne({ orderId }).lean();
    if (!donation) return res.status(404).json({ message: 'Donation not found' });
    let payment;
    try { payment = await provider(`/payments/${encodeURIComponent(paymentId)}`); }
    catch (error) {
      console.error('[donations] payment lookup failed:', error.message);
      return res.json({ status: 'pending' });
    }
    if (payment.id !== paymentId || payment.order_id !== orderId || payment.amount !== donation.amountPaise || payment.currency !== donation.currency) {
      return res.status(400).json({ message: 'Payment details do not match' });
    }
    if (payment.status !== 'captured') return res.json({ status: 'pending' });
    await Donation.updateOne({ orderId, status: { $ne: 'paid' } }, { $set: { status: 'paid', paymentId } });
    res.json({ status: 'paid' });
  } catch (error) {
    console.error('[donations] verification failed:', error.message);
    res.status(500).json({ message: 'Could not confirm payment' });
  }
});

router.post('/webhook', async (req, res) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret || !req.rawBody || !equal(sign(secret, req.rawBody), req.get('x-razorpay-signature'))) {
      return res.status(400).json({ message: 'Invalid signature' });
    }
    const payment = req.body?.payload?.payment?.entity;
    if (['payment.captured', 'payment.failed'].includes(req.body?.event)) {
      if (!payment?.id || !payment.order_id || !Number.isInteger(payment.amount) ||
          payment.currency !== 'INR' || (req.body.event === 'payment.captured' && payment.status !== 'captured')) {
        return res.status(400).json({ message: 'Invalid event' });
      }
      const filter = { orderId: payment.order_id, amountPaise: payment.amount, currency: payment.currency };
      if (req.body.event === 'payment.captured') {
        await Donation.updateOne({ ...filter, status: { $ne: 'paid' } }, { $set: { status: 'paid', paymentId: payment.id } });
      } else {
        await Donation.updateOne({ ...filter, status: 'created' }, { $set: { status: 'failed' } });
      }
    }
    res.json({ received: true });
  } catch (error) {
    console.error('[donations] webhook failed:', error.message);
    res.status(500).json({ message: 'Webhook processing failed' });
  }
});

module.exports = { router, Donation };
