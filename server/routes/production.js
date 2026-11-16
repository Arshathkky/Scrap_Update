import express from 'express';
import { ProductionUsage } from '../models/ProductionUsage.js';
import { CastingRecipe } from '../models/CastingRecipe.js';
import { CastingBatchRun } from '../models/CastingBatchRun.js';
import { StockMovement } from '../models/StockMovement.js';
import { optionalAuth } from '../middleware/auth.js';

const router = express.Router();

// Usage
router.get('/usage', optionalAuth, async (_req, res) => {
  try {
    const items = await ProductionUsage.find()
      .populate('scrap_item_id')
      .sort({ created_at: -1 });

    const formatted = items.map((u) => {
      const obj = u.toJSON();
      obj.scrap_items = obj.scrap_item_id;
      return obj;
    });

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/usage', optionalAuth, async (req, res) => {
  try {
    const payload = { ...req.body };
    if (req.user && !payload.created_by) {
      payload.created_by = req.user.id || req.user._id;
    }
    const item = new ProductionUsage(payload);
    await item.save();

    const populated = await ProductionUsage.findById(item._id).populate('scrap_item_id');
    const obj = populated.toJSON();
    obj.scrap_items = obj.scrap_item_id;
    res.status(201).json(obj);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/usage/:id', optionalAuth, async (req, res) => {
  try {
    const item = await ProductionUsage.findById(req.params.id);
    if (item) {
      // Reversal outward movement
      await StockMovement.create({
        scrap_item_id: item.scrap_item_id,
        type: 'inward',
        quantity: item.quantity,
        reference: `Reversal of Production Usage: ${item.reference || ''}`,
        created_by: req.user?.id || null,
      });
      await ProductionUsage.findByIdAndDelete(req.params.id);
    }
    res.json({ message: 'Production usage reversed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Recipes
router.get('/recipes', optionalAuth, async (_req, res) => {
  try {
    const items = await CastingRecipe.find().sort({ created_at: -1 });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/recipes', optionalAuth, async (req, res) => {
  try {
    const { id, ...data } = req.body;
    let item;
    if (id && id.match(/^[0-9a-fA-F]{24}$/)) {
      item = await CastingRecipe.findByIdAndUpdate(id, data, { new: true, upsert: true });
    } else {
      item = new CastingRecipe(data);
      await item.save();
    }
    res.status(201).json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/recipes/:id', optionalAuth, async (req, res) => {
  try {
    const item = await CastingRecipe.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!item) return res.status(404).json({ error: 'Recipe not found' });
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/recipes/:id', optionalAuth, async (req, res) => {
  try {
    await CastingRecipe.findByIdAndDelete(req.params.id);
    res.json({ message: 'Recipe deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Batch Runs
router.get('/batch-runs', optionalAuth, async (_req, res) => {
  try {
    const items = await CastingBatchRun.find().sort({ created_at: -1 });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/batch-runs', optionalAuth, async (req, res) => {
  try {
    const payload = { ...req.body };
    if (!payload.batch_number) {
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      payload.batch_number = `BATCH-${dateStr}-${Math.floor(100 + Math.random() * 900)}`;
    }
    if (req.user && !payload.created_by) {
      payload.created_by = req.user.id || req.user._id;
    }

    const item = new CastingBatchRun(payload);
    await item.save();
    res.status(201).json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

