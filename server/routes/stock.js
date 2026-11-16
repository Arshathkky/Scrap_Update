import express from 'express';
import { StockMovement } from '../models/StockMovement.js';
import { ScrapItem } from '../models/ScrapItem.js';
import { optionalAuth } from '../middleware/auth.js';

const router = express.Router();

// GET /api/stock/movements
router.get('/movements', optionalAuth, async (_req, res) => {
  try {
    const movements = await StockMovement.find()
      .populate('scrap_item_id')
      .populate('transaction_id')
      .sort({ created_at: -1 })
      .limit(100);

    const formatted = movements.map((m) => {
      const obj = m.toJSON();
      obj.scrap_items = obj.scrap_item_id;
      obj.transactions = obj.transaction_id;
      return obj;
    });

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/stock/movements
router.post('/movements', optionalAuth, async (req, res) => {
  try {
    const payload = { ...req.body };
    if (req.user && !payload.created_by) {
      payload.created_by = req.user.id || req.user._id;
    }
    const movement = new StockMovement(payload);
    await movement.save();

    const populated = await StockMovement.findById(movement._id)
      .populate('scrap_item_id')
      .populate('transaction_id');

    const obj = populated.toJSON();
    obj.scrap_items = obj.scrap_item_id;
    obj.transactions = obj.transaction_id;
    res.status(201).json(obj);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/stock/summary
router.get('/summary', optionalAuth, async (_req, res) => {
  try {
    const scrapItems = await ScrapItem.find({ is_active: true });

    const movements = await StockMovement.aggregate([
      {
        $group: {
          _id: { scrap_item_id: '$scrap_item_id', type: '$type' },
          total: { $sum: '$quantity' },
        },
      },
    ]);

    const summaryMap = {};
    scrapItems.forEach((si) => {
      summaryMap[si._id.toString()] = {
        scrap_item_id: si._id.toString(),
        scrap_item_name: si.name,
        total_inward: 0,
        total_outward: 0,
        current_stock: 0,
      };
    });

    movements.forEach((m) => {
      const id = m._id.scrap_item_id?.toString();
      if (summaryMap[id]) {
        if (m._id.type === 'inward') {
          summaryMap[id].total_inward = m.total;
        } else if (m._id.type === 'outward') {
          summaryMap[id].total_outward = m.total;
        }
      }
    });

    const result = Object.values(summaryMap).map((s) => ({
      ...s,
      current_stock: Math.max(0, s.total_inward - s.total_outward),
    }));

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

