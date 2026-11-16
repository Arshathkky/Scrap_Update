import express from 'express';
import { Payment } from '../models/Payment.js';
import { optionalAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', optionalAuth, async (req, res) => {
  try {
    const filter = {};
    if (req.query.entity_type) filter.entity_type = req.query.entity_type;
    if (req.query.supplier_id) filter.supplier_id = req.query.supplier_id;
    if (req.query.vehicle_id) filter.vehicle_id = req.query.vehicle_id;
    if (req.query.transaction_id) filter.transaction_id = req.query.transaction_id;

    const items = await Payment.find(filter)
      .populate('supplier_id')
      .populate('vehicle_id')
      .populate('transaction_id')
      .sort({ payment_date: -1 });

    const formatted = items.map((p) => {
      const obj = p.toJSON();
      obj.suppliers = obj.supplier_id;
      obj.vehicles = obj.vehicle_id;
      obj.transactions = obj.transaction_id;
      return obj;
    });

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', optionalAuth, async (req, res) => {
  try {
    const payload = { ...req.body };
    if (!payload.payment_number) {
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      payload.payment_number = `PAY-${dateStr}-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    if (req.user && !payload.created_by) {
      payload.created_by = req.user.id || req.user._id;
    }

    const item = new Payment(payload);
    await item.save();

    const populated = await Payment.findById(item._id)
      .populate('supplier_id')
      .populate('vehicle_id')
      .populate('transaction_id');

    const obj = populated.toJSON();
    obj.suppliers = obj.supplier_id;
    obj.vehicles = obj.vehicle_id;
    obj.transactions = obj.transaction_id;
    res.status(201).json(obj);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', optionalAuth, async (req, res) => {
  try {
    const item = await Payment.findByIdAndUpdate(req.params.id, req.body, { new: true })
      .populate('supplier_id')
      .populate('vehicle_id')
      .populate('transaction_id');

    if (!item) return res.status(404).json({ error: 'Payment not found' });

    const obj = item.toJSON();
    obj.suppliers = obj.supplier_id;
    obj.vehicles = obj.vehicle_id;
    obj.transactions = obj.transaction_id;
    res.json(obj);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', optionalAuth, async (req, res) => {
  try {
    await Payment.findByIdAndDelete(req.params.id);
    res.json({ message: 'Payment deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

