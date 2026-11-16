import express from 'express';
import { Transaction } from '../models/Transaction.js';
import { StockMovement } from '../models/StockMovement.js';
import { optionalAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', optionalAuth, async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) {
      filter.status = req.query.status;
    }
    if (req.query.supplier_id) {
      filter.supplier_id = req.query.supplier_id;
    }

    const items = await Transaction.find(filter)
      .populate('supplier_id')
      .populate('vehicle_id')
      .populate('transaction_items.scrap_item_id')
      .sort({ request_date: -1 });

    // Format output with normalized keys for client compatibility
    const formatted = items.map((doc) => {
      const obj = doc.toJSON();
      obj.suppliers = obj.supplier_id;
      obj.vehicles = obj.vehicle_id;
      if (obj.transaction_items) {
        obj.transaction_items = obj.transaction_items.map((it) => ({
          ...it,
          scrap_items: it.scrap_item_id,
        }));
      }
      return obj;
    });

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const doc = await Transaction.findById(req.params.id)
      .populate('supplier_id')
      .populate('vehicle_id')
      .populate('transaction_items.scrap_item_id');

    if (!doc) return res.status(404).json({ error: 'Transaction not found' });

    const obj = doc.toJSON();
    obj.suppliers = obj.supplier_id;
    obj.vehicles = obj.vehicle_id;
    if (obj.transaction_items) {
      obj.transaction_items = obj.transaction_items.map((it) => ({
        ...it,
        scrap_items: it.scrap_item_id,
      }));
    }

    res.json(obj);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', optionalAuth, async (req, res) => {
  try {
    const payload = { ...req.body };
    if (req.user && !payload.created_by) {
      payload.created_by = req.user.id || req.user._id;
    }

    const item = new Transaction(payload);
    await item.save();

    const populated = await Transaction.findById(item._id)
      .populate('supplier_id')
      .populate('vehicle_id')
      .populate('transaction_items.scrap_item_id');

    const obj = populated.toJSON();
    obj.suppliers = obj.supplier_id;
    obj.vehicles = obj.vehicle_id;
    res.status(201).json(obj);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', optionalAuth, async (req, res) => {
  try {
    const updated = await Transaction.findByIdAndUpdate(req.params.id, req.body, { new: true })
      .populate('supplier_id')
      .populate('vehicle_id')
      .populate('transaction_items.scrap_item_id');

    if (!updated) return res.status(404).json({ error: 'Transaction not found' });

    // Reconcile any initial buffer movements to the completed payable weights.
    if (req.body.status === 'completed' && updated.transaction_items) {
      const stockByItem = new Map();
      for (const item of updated.transaction_items) {
        const scrapId = item.scrap_item_id?._id || item.scrap_item_id;
        const itemId = scrapId?.toString();
        if (!itemId) continue;
        const quantity = Number(item.payable_weight ?? item.final_weight) || 0;
        stockByItem.set(itemId, (stockByItem.get(itemId) || 0) + quantity);
      }

      for (const [scrapId, quantity] of stockByItem) {
        if (quantity <= 0) continue;
        const movement = await StockMovement.findOne({
          transaction_id: updated._id,
          scrap_item_id: scrapId,
        });
        if (movement) {
          movement.quantity = quantity;
          movement.reference = `Load ${updated.transaction_number} completed`;
          await movement.save();
        } else {
          await StockMovement.create({
            scrap_item_id: scrapId,
            transaction_id: updated._id,
            type: 'inward',
            quantity,
            reference: `Load ${updated.transaction_number} completed`,
            created_by: req.user?.id || null,
          });
        }
      }
    }

    const obj = updated.toJSON();
    obj.suppliers = obj.supplier_id;
    obj.vehicles = obj.vehicle_id;
    res.json(obj);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', optionalAuth, async (req, res) => {
  try {
    await Transaction.findByIdAndDelete(req.params.id);
    await StockMovement.deleteMany({ transaction_id: req.params.id });
    res.json({ message: 'Transaction deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

