import express from 'express';
import { ScrapItem } from '../models/ScrapItem.js';
import { optionalAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', optionalAuth, async (req, res) => {
  try {
    const filter = {};
    if (req.query.active !== undefined) {
      filter.is_active = req.query.active === 'true';
    }
    const items = await ScrapItem.find(filter).sort({ name: 1 });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', optionalAuth, async (req, res) => {
  try {
    const item = new ScrapItem(req.body);
    await item.save();
    res.status(201).json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', optionalAuth, async (req, res) => {
  try {
    const item = await ScrapItem.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!item) return res.status(404).json({ error: 'Scrap item not found' });
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', optionalAuth, async (req, res) => {
  try {
    await ScrapItem.findByIdAndDelete(req.params.id);
    res.json({ message: 'Scrap item deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

