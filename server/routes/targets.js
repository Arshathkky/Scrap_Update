import express from 'express';
import { SupplierTarget } from '../models/SupplierTarget.js';
import { optionalAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', optionalAuth, async (req, res) => {
  try {
    const filter = {};
    if (req.query.supplier_id) filter.supplier_id = req.query.supplier_id;

    const items = await SupplierTarget.find(filter)
      .populate('supplier_id')
      .populate('scrap_item_id')
      .sort({ created_at: -1 });

    const formatted = items.map((t) => {
      const obj = t.toJSON();
      obj.suppliers = obj.supplier_id;
      obj.scrap_items = obj.scrap_item_id;
      return obj;
    });

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', optionalAuth, async (req, res) => {
  try {
    const item = new SupplierTarget(req.body);
    await item.save();

    const populated = await SupplierTarget.findById(item._id)
      .populate('supplier_id')
      .populate('scrap_item_id');

    const obj = populated.toJSON();
    obj.suppliers = obj.supplier_id;
    obj.scrap_items = obj.scrap_item_id;
    res.status(201).json(obj);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', optionalAuth, async (req, res) => {
  try {
    const item = await SupplierTarget.findByIdAndUpdate(req.params.id, req.body, { new: true })
      .populate('supplier_id')
      .populate('scrap_item_id');

    if (!item) return res.status(404).json({ error: 'Target not found' });

    const obj = item.toJSON();
    obj.suppliers = obj.supplier_id;
    obj.scrap_items = obj.scrap_item_id;
    res.json(obj);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', optionalAuth, async (req, res) => {
  try {
    await SupplierTarget.findByIdAndDelete(req.params.id);
    res.json({ message: 'Target deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

