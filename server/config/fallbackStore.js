import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '../data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');

const INITIAL_DATA = {
  users: [
    {
      id: 'usr-admin-1',
      email: 'admin@scrap.com',
      password: '$2a$10$abcdefghijklmnopqrstuvwxyz123456', // bcrypt placeholder
      full_name: 'Plant Management Admin',
      role: 'management',
      permissions: ['dashboard', 'transactions', 'payments', 'suppliers', 'scrap-items', 'vehicles', 'stock', 'production', 'targets', 'users'],
      created_at: new Date().toISOString(),
    },
    {
      id: 'usr-controller-1',
      email: 'controller@scrap.com',
      password: '$2a$10$abcdefghijklmnopqrstuvwxyz123456',
      full_name: 'Chief Scrap Controller',
      role: 'scrap_controller',
      permissions: ['dashboard', 'transactions', 'payments', 'suppliers', 'scrap-items', 'vehicles', 'stock'],
      created_at: new Date().toISOString(),
    },
    {
      id: 'usr-production-1',
      email: 'production@scrap.com',
      password: '$2a$10$abcdefghijklmnopqrstuvwxyz123456',
      full_name: 'Foundry Furnace Supervisor',
      role: 'production',
      permissions: ['dashboard', 'stock', 'production'],
      created_at: new Date().toISOString(),
    },
  ],
  suppliers: [
    {
      id: 'sup-1',
      name: 'Metro Metals & Cables Ltd',
      phone: '+91 98765 43210',
      address: 'Plot 42, Industrial Area, Phase II',
      gst_number: '33AABCM1234F1Z1',
      notes: 'Primary supplier of high-grade CEB Cable and Profile scrap',
      created_at: new Date().toISOString(),
    },
    {
      id: 'sup-2',
      name: 'Apex Industrial Scrap Traders',
      phone: '+91 98450 11223',
      address: 'B-12 Scrap Yard, Bypass Road',
      gst_number: '33AAAPX5678J2Z2',
      notes: 'Bus plate and construction plate contractor',
      created_at: new Date().toISOString(),
    },
  ],
  vehicles: [
    {
      id: 'veh-1',
      vehicle_number: 'TN-01-AB-1234',
      driver_name: 'Ramesh Kumar',
      driver_phone: '+91 91234 56789',
      type: 'owned',
      hire_cost: 0,
      created_at: new Date().toISOString(),
    },
    {
      id: 'veh-2',
      vehicle_number: 'TN-02-CD-5678',
      driver_name: 'Suresh Lorry Service',
      driver_phone: '+91 92345 67890',
      type: 'hired',
      hire_cost: 8500,
      created_at: new Date().toISOString(),
    },
  ],
  scrap_items: [
    { id: 'si-1', name: 'CEB Cable', price_per_kg: 1150, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
    { id: 'si-2', name: 'Profile', price_per_kg: 1000, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
    { id: 'si-3', name: 'Scrap - CTB Bus Plate', price_per_kg: 775, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
    { id: 'si-4', name: 'Scrap - Outside', price_per_kg: 900, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
    { id: 'si-5', name: 'Scrap -Inhouse(Profile Scrap)', price_per_kg: 950, is_active: true, category: 'inhouse', created_at: new Date().toISOString() },
    { id: 'si-6', name: 'Billet cut pcs', price_per_kg: 900, is_active: true, category: 'inhouse', created_at: new Date().toISOString() },
    { id: 'si-7', name: 'A.Cube', price_per_kg: 1060, is_active: true, category: 'inhouse', created_at: new Date().toISOString() },
    { id: 'si-8', name: 'But End', price_per_kg: 900, is_active: true, category: 'inhouse', created_at: new Date().toISOString() },
    { id: 'si-9', name: 'Binding Wire Scrap', price_per_kg: 900, is_active: true, category: 'inhouse', created_at: new Date().toISOString() },
    { id: 'si-10', name: 'Ceiling Sheet', price_per_kg: 890, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
    { id: 'si-11', name: 'Construction Plate', price_per_kg: 850, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
    { id: 'si-12', name: 'Table Dross', price_per_kg: 900, is_active: true, category: 'inhouse', created_at: new Date().toISOString() },
    { id: 'si-13', name: 'Reused Al', price_per_kg: 560, is_active: true, category: 'inhouse', created_at: new Date().toISOString() },
    { id: 'si-14', name: 'Ingot ( 98% Cable )', price_per_kg: 1100, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
    { id: 'si-15', name: 'Beer Tin', price_per_kg: 720, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
    { id: 'si-16', name: 'Ingot (Beer Tin)', price_per_kg: 750, is_active: true, category: 'supplier', created_at: new Date().toISOString() },
  ],
  transactions: [],
  stock_movements: [],
  supplier_targets: [],
  payments: [],
  production_usage: [],
  casting_recipes: [
    {
      id: 'rec-1',
      name: 'Cable Billet Standard Melt (Image 2)',
      batch_size_kg: 8500,
      target_batches: 40,
      is_active: true,
      notes: 'Standard recipe mix for 8,500kg furnace melt',
      items: [
        { scrap_item_id: 'si-1', percentage: 17.65, quantity_kg: 1500 },
        { scrap_item_id: 'si-4', percentage: 58.82, quantity_kg: 5000 },
        { scrap_item_id: 'si-5', percentage: 15.29, quantity_kg: 1300 },
        { scrap_item_id: 'si-8', percentage: 5.29, quantity_kg: 450 },
        { scrap_item_id: 'si-12', percentage: 2.94, quantity_kg: 250 },
      ],
      created_at: new Date().toISOString(),
    },
  ],
  casting_batch_runs: [],
};

class FallbackStore {
  constructor() {
    this.data = { ...INITIAL_DATA };
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        this.data = JSON.parse(raw);
      } else {
        this.save();
      }
    } catch (e) {
      console.warn('[FallbackStore] Using in-memory state:', e.message);
    }
  }

  save() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch (e) {
      // ignore
    }
  }

  getCollection(name) {
    if (!this.data[name]) this.data[name] = [];
    return this.data[name];
  }

  find(name, filter = {}) {
    const col = this.getCollection(name);
    return col.filter((item) => {
      for (const [k, v] of Object.entries(filter)) {
        // Skip sort/limit meta params
        if (k.startsWith('__')) continue;
        // Coerce string booleans from URL query params
        let filterVal = v;
        if (v === 'true') filterVal = true;
        else if (v === 'false') filterVal = false;
        else if (v !== null && v !== undefined && !isNaN(Number(v)) && typeof item[k] === 'number') {
          filterVal = Number(v);
        }

        if (k === '_id' || k === 'id') {
          if (item.id !== filterVal && item._id !== filterVal && item.id !== v && item._id !== v) return false;
        } else if (item[k] !== filterVal) {
          return false;
        }
      }
      return true;
    });
  }

  findOne(name, filter = {}) {
    return this.find(name, filter)[0] || null;
  }

  insert(name, item) {
    const col = this.getCollection(name);
    const newItem = {
      id: item.id || `${name.slice(0, 3)}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      created_at: item.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...item,
    };
    col.unshift(newItem);
    this.save();
    return newItem;
  }

  update(name, id, updates) {
    const col = this.getCollection(name);
    const idx = col.findIndex((it) => it.id === id || it._id === id);
    if (idx === -1) return null;
    col[idx] = { ...col[idx], ...updates, updated_at: new Date().toISOString() };
    this.save();
    return col[idx];
  }

  delete(name, id) {
    const col = this.getCollection(name);
    const filtered = col.filter((it) => it.id !== id && it._id !== id);
    this.data[name] = filtered;
    this.save();
    return true;
  }
}

export const fallbackStore = new FallbackStore();

