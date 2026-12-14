import express from 'express';
import mongoose from 'mongoose';
import { isDbConnected } from '../config/db.js';
import { fallbackStore } from '../config/fallbackStore.js';
import { User } from '../models/User.js';
import { Supplier } from '../models/Supplier.js';
import { Vehicle } from '../models/Vehicle.js';
import { ScrapItem } from '../models/ScrapItem.js';
import { Transaction } from '../models/Transaction.js';
import { StockMovement } from '../models/StockMovement.js';
import { SupplierTarget } from '../models/SupplierTarget.js';
import { SupplierItemPrice } from '../models/SupplierItemPrice.js';
import { PrintTemplate } from '../models/PrintTemplate.js';
import { Payment } from '../models/Payment.js';
import { ProductionUsage } from '../models/ProductionUsage.js';
import { CastingRecipe } from '../models/CastingRecipe.js';
import { CastingBatchRun } from '../models/CastingBatchRun.js';
import { optionalAuth, authorizeSection, requireAuth } from '../middleware/auth.js';
import { getEffectivePermissions } from './auth.js';

const router = express.Router();

const modelMap = {
  profiles: User,
  users: User,
  suppliers: Supplier,
  vehicles: Vehicle,
  scrap_items: ScrapItem,
  transactions: Transaction,
  stock_movements: StockMovement,
  supplier_targets: SupplierTarget,
  supplier_item_prices: SupplierItemPrice,
  print_templates: PrintTemplate,
  payments: Payment,
  production_usage: ProductionUsage,
  casting_recipes: CastingRecipe,
  casting_batch_runs: CastingBatchRun,
};

const sectionMap = {
  profiles: 'users',
  users: 'users',
  suppliers: 'suppliers',
  vehicles: 'vehicles',
  scrap_items: 'scrap-items',
  transactions: 'transactions',
  transaction_items: 'transactions',
  stock_movements: 'stock',
  stock_summary: 'stock',
  stock_item_loads: 'stock',
  supplier_targets: 'targets',
  supplier_item_prices: 'targets',
  print_templates: 'transactions',
  payments: 'payments',
  production_usage: 'production',
  casting_recipes: 'production',
  casting_batch_runs: 'production',
};

function authorizeSupplierItemPrices(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role === 'management') return next();
    const actionByMethod = { GET: 'view', POST: 'create', PUT: 'edit', PATCH: 'edit', DELETE: 'delete' };
    const action = actionByMethod[req.method];
    const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    const sections = req.method === 'GET' ? ['targets', 'transactions'] : ['targets'];
    const allowed = sections.some((section) => permissions.includes(section) || permissions.includes(`${section}:${action}`));
    if (allowed) return next();
    return res.status(403).json({ error: `Permission denied for supplier item prices:${action || req.method}` });
  });
}

router.use('/:table', (req, res, next) => {
  if (req.params.table === 'supplier_item_prices') return authorizeSupplierItemPrices(req, res, next);
  const section = sectionMap[req.params.table];
  if (!section) return res.status(404).json({ error: `Table '${req.params.table}' not found` });
  return authorizeSection(section)(req, res, next);
});

function getModel(table) {
  return modelMap[table] || null;
}

function pricingDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const date = String(value).slice(0, 10);
  const parsedDate = new Date(`${date}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(date)
    && !Number.isNaN(parsedDate.getTime())
    && parsedDate.toISOString().slice(0, 10) === date
    ? date
    : null;
}

function validateSupplierItemPrice(payload) {
  const price = Number(payload.price_per_kg);
  const start = pricingDate(payload.effective_from);
  const end = payload.effective_to == null || payload.effective_to === ''
    ? null
    : pricingDate(payload.effective_to);
  if (!payload.supplier_id || !payload.scrap_item_id || !Number.isFinite(price) || price < 0) {
    return 'Supplier, scrap item, and a valid non-negative price per kg are required';
  }
  if (!start || (payload.effective_to && !end) || (end && end < start)) {
    return 'Enter a valid start date and an end date on or after it';
  }
  return null;
}

function pricePeriodsOverlap(first, second) {
  const firstStart = pricingDate(first.effective_from);
  const secondStart = pricingDate(second.effective_from);
  const firstEnd = pricingDate(first.effective_to) || '9999-12-31';
  const secondEnd = pricingDate(second.effective_to) || '9999-12-31';
  return Boolean(firstStart && secondStart && firstStart <= secondEnd && secondStart <= firstEnd);
}

// GET /api/query/:table
router.get('/:table', optionalAuth, async (req, res) => {
  try {
    const { table } = req.params;

    // Special handler for stock_summary
    if (table === 'stock_summary') {
      if (isDbConnected()) {
        const scrapItems = await ScrapItem.find({ is_active: true });
        const movements = await StockMovement.aggregate([
          {
            $group: {
              _id: { scrap_item_id: '$scrap_item_id', type: '$type' },
              total: { $sum: '$quantity' },
            },
          },
        ]);
        const bufferMovements = await StockMovement.aggregate([
          { $match: { type: 'inward', reference: /^Buffer Stock:/ } },
          { $group: { _id: '$scrap_item_id', total: { $sum: '$quantity' } } },
        ]);

        const summaryMap = {};
        scrapItems.forEach((si) => {
          summaryMap[si._id.toString()] = {
            scrap_item_id: si._id.toString(),
            scrap_item_name: si.name,
            total_inward: 0,
            total_outward: 0,
            current_stock: 0,
            buffer_stock: 0,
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
        bufferMovements.forEach((movement) => {
          const id = movement._id?.toString();
          if (summaryMap[id]) summaryMap[id].buffer_stock = movement.total;
        });

        const result = Object.values(summaryMap).map((s) => ({
          ...s,
          current_stock: Math.max(0, s.total_inward - s.total_outward),
        }));

        return res.json(result);
      } else {
        // Fallback calculation
        const scrapItems = fallbackStore.find('scrap_items', { is_active: true });
        const movements = fallbackStore.getCollection('stock_movements');
        const summary = scrapItems.map((si) => {
          const itemMovements = movements.filter((m) => m.scrap_item_id === si.id);
          const inward = itemMovements
            .filter((m) => m.type === 'inward')
            .reduce((s, m) => s + (Number(m.quantity) || 0), 0);
          const outward = itemMovements
            .filter((m) => m.type === 'outward')
            .reduce((s, m) => s + (Number(m.quantity) || 0), 0);
          const buffer = itemMovements
            .filter((m) => m.type === 'inward' && m.reference?.startsWith('Buffer Stock:'))
            .reduce((s, m) => s + (Number(m.quantity) || 0), 0);
          return {
            scrap_item_id: si.id,
            scrap_item_name: si.name,
            total_inward: inward,
            total_outward: outward,
            current_stock: Math.max(0, inward - outward),
            buffer_stock: buffer,
          };
        });
        return res.json(summary);
      }
    }

    if (table === 'stock_item_loads') {
      const scrapItemId = req.query.scrap_item_id;
      if (!scrapItemId) return res.status(400).json({ error: 'scrap_item_id is required' });
      if (isDbConnected()) {
        const transactions = await Transaction.find({
          status: 'completed',
          'transaction_items.scrap_item_id': scrapItemId,
        })
          .populate('supplier_id')
          .populate('vehicle_id')
          .populate('transaction_items.scrap_item_id')
          .sort({ request_date: -1 });
        const result = transactions.map((doc) => {
          const transaction = doc.toJSON();
          transaction.suppliers = transaction.supplier_id;
          transaction.vehicles = transaction.vehicle_id;
          transaction.transaction_items = (transaction.transaction_items || [])
            .filter((item) => item.scrap_item_id?.id === scrapItemId || item.scrap_item_id?._id?.toString() === scrapItemId)
            .map((item) => {
              const scrapItem = item.scrap_item_id;
              return {
                ...item,
                scrap_item_id: scrapItem?.id || scrapItem?._id?.toString() || scrapItem,
                scrap_items: scrapItem,
              };
            });
          return transaction;
        });
        return res.json(result);
      }

      const suppliers = fallbackStore.getCollection('suppliers');
      const vehicles = fallbackStore.getCollection('vehicles');
      const scrapItems = fallbackStore.getCollection('scrap_items');
      const result = fallbackStore.find('transactions', { status: 'completed' })
        .filter((transaction) => (transaction.transaction_items || [])
          .some((item) => item.scrap_item_id === scrapItemId))
        .map((transaction) => ({
          ...transaction,
          suppliers: suppliers.find((supplier) => supplier.id === transaction.supplier_id) || null,
          vehicles: vehicles.find((vehicle) => vehicle.id === transaction.vehicle_id) || null,
          transaction_items: (transaction.transaction_items || [])
            .filter((item) => item.scrap_item_id === scrapItemId)
            .map((item) => ({
              ...item,
              scrap_items: scrapItems.find((scrapItem) => scrapItem.id === item.scrap_item_id) || null,
            })),
        }));
      return res.json(result);
    }

    // Special handler for transaction_items (embedded subdocs in Transaction)
    if (table === 'transaction_items') {
      const txId = req.query.transaction_id;
      if (!txId) return res.json([]);
      if (isDbConnected()) {
        const tx = await Transaction.findById(txId).populate('transaction_items.scrap_item_id');
        const items = (tx?.transaction_items || []).map(it => {
          const obj = it.toJSON ? it.toJSON() : it;
          const scrapItem = it.scrap_item_id;
          return {
            ...obj,
            id: obj._id?.toString() || obj.id,
            scrap_item_id: scrapItem?.id || scrapItem?._id?.toString() || obj.scrap_item_id,
            scrap_items: scrapItem,
          };
        });
        return res.json(items);
      } else {
        const tx = fallbackStore.findOne('transactions', { id: txId });
        const scrapItems = fallbackStore.getCollection('scrap_items');
        const items = (tx?.transaction_items || []).map(it => ({
          ...it,
          scrap_items: scrapItems.find(si => si.id === it.scrap_item_id) || null,
        }));
        return res.json(items);
      }
    }

    // Build filter
    const filter = {};
    for (const [k, v] of Object.entries(req.query)) {
      if (!k.startsWith('__')) {
        filter[k] = v;
      }
    }
    if (table === 'print_templates') {
      filter.created_by = req.user.id || req.user._id;
    }

    if (isDbConnected()) {
      const Model = getModel(table);
      if (!Model) {
        return res.status(404).json({ error: `Table '${table}' not found in MongoDB schema` });
      }

      if (Object.prototype.hasOwnProperty.call(filter, 'id')) {
        filter._id = filter.id;
        delete filter.id;
      }

      let query = Model.find(filter);

      if (table === 'transactions') {
        query = query.populate('supplier_id').populate('vehicle_id').populate('transaction_items.scrap_item_id');
      } else if (table === 'stock_movements') {
        query = query.populate('scrap_item_id').populate('transaction_id');
      } else if (table === 'supplier_targets') {
        query = query.populate('supplier_id').populate('scrap_item_id');
      } else if (table === 'payments') {
        query = query.populate('supplier_id').populate('vehicle_id').populate('transaction_id');
      } else if (table === 'production_usage') {
        query = query.populate('scrap_item_id');
      }

      const docs = await query.exec();
      const formatted = docs.map((doc) => {
        const obj = doc.toJSON ? doc.toJSON() : doc;
        if (table === 'users' || table === 'profiles') {
          obj.permissions = getEffectivePermissions(obj);
        }
        if (table === 'transactions') {
          obj.suppliers = obj.supplier_id;
          obj.vehicles = obj.vehicle_id;
          if (obj.transaction_items) {
            obj.transaction_items = obj.transaction_items.map((it) => {
              const scrapItem = it.scrap_item_id;
              return {
                ...it,
                scrap_item_id: scrapItem?.id || scrapItem?._id?.toString() || scrapItem,
                scrap_items: scrapItem,
              };
            });
          }
        } else if (table === 'stock_movements') {
          const scrapItem = obj.scrap_item_id;
          const transaction = obj.transaction_id;
          obj.scrap_items = scrapItem;
          obj.transactions = transaction;
          obj.scrap_item_id = scrapItem?.id || scrapItem?._id?.toString() || scrapItem;
          obj.transaction_id = transaction?.id || transaction?._id?.toString() || transaction;
        } else if (table === 'supplier_targets') {
          obj.suppliers = obj.supplier_id;
          obj.scrap_items = obj.scrap_item_id;
        } else if (table === 'payments') {
          obj.suppliers = obj.supplier_id;
          obj.vehicles = obj.vehicle_id;
          obj.transactions = obj.transaction_id;
        } else if (table === 'production_usage') {
          obj.scrap_items = obj.scrap_item_id;
        }
        return obj;
      });

      return res.json(formatted);
    } else {
      // Fallback store
      const items = fallbackStore.find(table, filter);
      if (table === 'users' || table === 'profiles') {
        return res.json(items.map(({ password, ...user }) => ({
          ...user,
          permissions: getEffectivePermissions(user),
        })));
      }
      return res.json(items);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/query/:table
router.post('/:table', optionalAuth, async (req, res) => {
  try {
    const { table } = req.params;
    if (table === 'print_templates' && Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Print templates must be created one at a time' });
    }
    const payload = { ...req.body };
    if (req.user && !payload.created_by) {
      payload.created_by = req.user.id || req.user._id;
    }
    if (table === 'print_templates') {
      payload.created_by = req.user.id || req.user._id;
    }
    if (table === 'supplier_item_prices') {
      const validationError = validateSupplierItemPrice(payload);
      if (validationError) return res.status(400).json({ error: validationError });
      const periods = isDbConnected()
        ? await SupplierItemPrice.find({ supplier_id: payload.supplier_id, scrap_item_id: payload.scrap_item_id }).lean()
        : fallbackStore.find(table, { supplier_id: payload.supplier_id, scrap_item_id: payload.scrap_item_id });
      if (periods.some((period) => pricePeriodsOverlap(payload, period))) {
        return res.status(409).json({ error: 'This date range overlaps another price period for the same supplier and item' });
      }
    }

    // Handle array bulk insert
    if (Array.isArray(req.body)) {
      if (table === 'transaction_items') {
        const results = [];
        for (const item of req.body) {
          const { transaction_id, ...itemData } = item;
          const newItemId = `ti-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          if (isDbConnected()) {
            await Transaction.findByIdAndUpdate(transaction_id, { $push: { transaction_items: itemData } });
          } else {
            const tx = fallbackStore.findOne('transactions', { id: transaction_id });
            if (tx) {
              if (!tx.transaction_items) tx.transaction_items = [];
              const newItem = { id: newItemId, transaction_id, ...itemData };
              tx.transaction_items.push(newItem);
              fallbackStore.update('transactions', transaction_id, { transaction_items: tx.transaction_items });
            }
          }
          results.push({ id: newItemId, transaction_id, ...itemData });
        }
        return res.status(201).json(results);
      }
      // Generic array insert
      if (isDbConnected()) {
        const Model = getModel(table);
        if (!Model) return res.status(404).json({ error: `Table '${table}' not found` });
        const items = await Model.insertMany(req.body);
        return res.status(201).json(items.map(it => it.toJSON ? it.toJSON() : it));
      } else {
        const items = req.body.map(item => fallbackStore.insert(table, item));
        return res.status(201).json(items);
      }
    }

    // Special handler for transaction_items
    if (table === 'transaction_items') {
      const { transaction_id, ...itemData } = payload;
      const newItemId = `ti-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      if (isDbConnected()) {
        const updated = await Transaction.findByIdAndUpdate(
          transaction_id,
          { $push: { transaction_items: itemData } },
          { new: true }
        );
        const addedItem = updated?.transaction_items?.[updated.transaction_items.length - 1];
        return res.status(201).json({ id: addedItem?._id?.toString() || newItemId, transaction_id, ...itemData });
      } else {
        const tx = fallbackStore.findOne('transactions', { id: transaction_id });
        if (tx) {
          if (!tx.transaction_items) tx.transaction_items = [];
          const newItem = { id: newItemId, transaction_id, ...itemData };
          tx.transaction_items.push(newItem);
          fallbackStore.update('transactions', transaction_id, { transaction_items: tx.transaction_items });
          return res.status(201).json(newItem);
        }
        return res.status(201).json({ id: newItemId, transaction_id, ...itemData });
      }
    }

    if (isDbConnected()) {
      const Model = getModel(table);
      if (!Model) return res.status(404).json({ error: `Table '${table}' not found` });

      // Auto-generate transaction_number if missing
      if (table === 'transactions' && !payload.transaction_number) {
        const count = await Transaction.countDocuments();
        payload.transaction_number = `LOAD-${String(count + 1).padStart(4, '0')}-${Date.now().toString().slice(-5)}`;
      }

      const item = new Model(payload);
      await item.save();
      const obj = item.toJSON ? item.toJSON() : item;
      return res.status(201).json(obj);
    } else {
      const item = fallbackStore.insert(table, payload);
      return res.status(201).json(item);
    }
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/query/:table/:id
router.put('/:table/:id', optionalAuth, async (req, res) => {
  try {
    const { table, id } = req.params;
    const updates = { ...req.body };
    if (table === 'print_templates') {
      delete updates.created_by;
    }
    if (table === 'supplier_item_prices') {
      const current = isDbConnected()
        ? await SupplierItemPrice.findById(id).lean()
        : fallbackStore.findOne(table, { id });
      if (!current) return res.status(404).json({ error: 'Record not found' });
      const merged = {
        ...current,
        ...updates,
        supplier_id: updates.supplier_id || current.supplier_id,
        scrap_item_id: updates.scrap_item_id || current.scrap_item_id,
        price_per_kg: updates.price_per_kg ?? current.price_per_kg,
        effective_from: updates.effective_from ?? current.effective_from,
        effective_to: updates.effective_to === undefined ? current.effective_to : updates.effective_to,
      };
      const validationError = validateSupplierItemPrice(merged);
      if (validationError) return res.status(400).json({ error: validationError });
      const periods = isDbConnected()
        ? await SupplierItemPrice.find({
          supplier_id: merged.supplier_id,
          scrap_item_id: merged.scrap_item_id,
        }).lean()
        : fallbackStore.find(table, {
          supplier_id: merged.supplier_id,
          scrap_item_id: merged.scrap_item_id,
        });
      if (periods.some((period) => String(period._id || period.id) !== id && pricePeriodsOverlap(merged, period))) {
        return res.status(409).json({ error: 'This date range overlaps another price period for the same supplier and item' });
      }
    }

    if (isDbConnected()) {
      const Model = getModel(table);
      if (!Model) return res.status(404).json({ error: `Table '${table}' not found` });

      if (!mongoose.Types.ObjectId.isValid(id)) {
        const cleanPayload = { ...updates };
        delete cleanPayload.id;
        delete cleanPayload._id;
        if (req.user && !cleanPayload.created_by) {
          cleanPayload.created_by = req.user.id || req.user._id;
        }
        const created = new Model(cleanPayload);
        await created.save();
        const obj = created.toJSON ? created.toJSON() : created;
        return res.status(201).json(obj);
      }

      const updated = table === 'print_templates'
        ? await Model.findOneAndUpdate(
          { _id: id, created_by: req.user.id || req.user._id },
          updates,
          { new: true }
        )
        : await Model.findByIdAndUpdate(id, updates, {
          new: true,
          ...(table === 'supplier_item_prices' ? { runValidators: true } : {}),
        });
      if (!updated) return res.status(404).json({ error: 'Record not found' });
      const obj = updated.toJSON ? updated.toJSON() : updated;
      return res.json(obj);
    } else {
      if (table === 'print_templates') {
        const ownerId = req.user.id || req.user._id;
        const ownedTemplate = fallbackStore.findOne(table, { id, created_by: ownerId });
        if (!ownedTemplate) return res.status(404).json({ error: 'Record not found' });
      }
      const updated = fallbackStore.update(table, id, updates);
      if (!updated) return res.status(404).json({ error: 'Record not found' });
      return res.json(updated);
    }
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/query/:table/:id
router.delete('/:table/:id', optionalAuth, async (req, res) => {
  try {
    const { table, id } = req.params;

    if (isDbConnected()) {
      const Model = getModel(table);
      if (!Model) return res.status(404).json({ error: `Table '${table}' not found` });

      if (table === 'print_templates') {
        const deleted = await Model.findOneAndDelete({
          _id: id,
          created_by: req.user.id || req.user._id,
        });
        if (!deleted) return res.status(404).json({ error: 'Record not found' });
      } else {
        await Model.findByIdAndDelete(id);
      }
      return res.json({ message: 'Deleted successfully' });
    } else {
      if (table === 'print_templates') {
        const ownerId = req.user.id || req.user._id;
        const ownedTemplate = fallbackStore.findOne(table, { id, created_by: ownerId });
        if (!ownedTemplate) return res.status(404).json({ error: 'Record not found' });
      }
      fallbackStore.delete(table, id);
      return res.json({ message: 'Deleted successfully' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
