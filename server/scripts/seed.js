import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { User } from '../models/User.js';
import { ScrapItem } from '../models/ScrapItem.js';
import { Supplier } from '../models/Supplier.js';
import { Vehicle } from '../models/Vehicle.js';
import { CastingRecipe } from '../models/CastingRecipe.js';
import { StockMovement } from '../models/StockMovement.js';
import { getInitialAdmin } from '../config/security.js';

import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/scrap_management';
const LEGACY_DEMO_USERS = [
  { email: 'admin@scrap.com', password: 'admin123' },
  { email: 'controller@scrap.com', password: 'controller123' },
  { email: 'production@scrap.com', password: 'production123' },
];

export async function runSeed() {
  console.log(`[Seed] Connecting to MongoDB at ${MONGODB_URI}...`);
  await mongoose.connect(MONGODB_URI);

  for (const legacyUser of LEGACY_DEMO_USERS) {
    const user = await User.findOne({ email: legacyUser.email });
    if (user && await user.comparePassword(legacyUser.password)) {
      await User.deleteOne({ _id: user._id });
      console.warn(`[Seed] Removed unchanged default demo account: ${legacyUser.email}`);
    }
  }

  // 1. Seed Users
  let managementUser = await User.findOne({ role: 'management' });
  const initialAdmin = getInitialAdmin();
  if (!managementUser && initialAdmin) {
    console.log('[Seed] Creating the configured initial management user...');
    managementUser = await User.create({
      email: initialAdmin.email,
      password: initialAdmin.password,
      full_name: 'Plant Management Admin',
      role: 'management',
      permissions: ['dashboard', 'transactions', 'payments', 'suppliers', 'scrap-items', 'vehicles', 'stock', 'production', 'targets', 'users'],
    });
  } else if (!managementUser) {
    console.info('[Seed] No management user exists. Set INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD to bootstrap management access.');
  }
  const removedOpeningStock = await StockMovement.deleteMany({ reference: 'Opening Inventory Balance' });
  if (removedOpeningStock.deletedCount > 0) {
    console.info(`[Seed] Removed ${removedOpeningStock.deletedCount} example opening stock movement(s).`);
  }

  // 2. Seed Scrap Items
  const scrapCount = await ScrapItem.countDocuments();
  let seededItems = [];
  if (scrapCount === 0) {
    console.log('[Seed] Seeding industrial scrap materials catalog...');
    seededItems = await ScrapItem.create([
      { name: 'CEB Cable', price_per_kg: 1150, category: 'supplier' },
      { name: 'Profile', price_per_kg: 1000, category: 'supplier' },
      { name: 'Scrap - CTB Bus Plate', price_per_kg: 775, category: 'supplier' },
      { name: 'Scrap - Outside', price_per_kg: 900, category: 'supplier' },
      { name: 'Scrap -Inhouse(Profile Scrap)', price_per_kg: 950, category: 'inhouse' },
      { name: 'Billet cut pcs', price_per_kg: 900, category: 'inhouse' },
      { name: 'A.Cube', price_per_kg: 1060, category: 'inhouse' },
      { name: 'But End', price_per_kg: 900, category: 'inhouse' },
      { name: 'Binding Wire Scrap', price_per_kg: 900, category: 'inhouse' },
      { name: 'Ceiling Sheet', price_per_kg: 890, category: 'supplier' },
      { name: 'Construction Plate', price_per_kg: 850, category: 'supplier' },
      { name: 'Table Dross', price_per_kg: 900, category: 'inhouse' },
      { name: 'Reused Al', price_per_kg: 560, category: 'inhouse' },
      { name: 'Ingot ( 98% Cable )', price_per_kg: 1100, category: 'supplier' },
      { name: 'Beer Tin', price_per_kg: 720, category: 'supplier' },
      { name: 'Ingot (Beer Tin)', price_per_kg: 750, category: 'supplier' },
    ]);
    console.log(`[Seed] Seeded ${seededItems.length} scrap items.`);

  }

  // 3. Seed Suppliers
  const supplierCount = await Supplier.countDocuments();
  if (supplierCount === 0) {
    console.log('[Seed] Seeding suppliers...');
    await Supplier.create([
      {
        name: 'Metro Metals & Cables Ltd',
        phone: '+91 98765 43210',
        address: 'Plot 42, Industrial Area, Phase II',
        gst_number: '33AABCM1234F1Z1',
        notes: 'Primary supplier of high-grade CEB Cable and Profile scrap',
      },
      {
        name: 'Apex Industrial Scrap Traders',
        phone: '+91 98450 11223',
        address: 'B-12 Scrap Yard, Bypass Road',
        gst_number: '33AAAPX5678J2Z2',
        notes: 'Bus plate and construction plate contractor',
      },
      {
        name: 'Green Recycling Solutions',
        phone: '+91 97123 99887',
        address: 'Foundry Hub, Sector 5',
        gst_number: '33AAGRS9012K3Z3',
        notes: 'Regular profile scrap dispatches',
      },
    ]);
  }

  // 4. Seed Vehicles
  const vehicleCount = await Vehicle.countDocuments();
  if (vehicleCount === 0) {
    console.log('[Seed] Seeding logistics vehicles...');
    await Vehicle.create([
      {
        vehicle_number: 'TN-01-AB-1234',
        driver_name: 'Ramesh Kumar',
        driver_phone: '+91 91234 56789',
        type: 'owned',
        hire_cost: 0,
      },
      {
        vehicle_number: 'TN-02-CD-5678',
        driver_name: 'Suresh Lorry Service',
        driver_phone: '+91 92345 67890',
        type: 'hired',
        hire_cost: 8500, // Standard rate for loads > 5500 kg
      },
      {
        vehicle_number: 'TN-03-EF-9012',
        driver_name: 'Kannan Logistics',
        driver_phone: '+91 93456 78901',
        type: 'hired',
        hire_cost: 9200,
      },
    ]);
  }

  // 5. Seed Casting Recipes
  const recipeCount = await CastingRecipe.countDocuments();
  if (recipeCount === 0 && seededItems.length >= 4) {
    console.log('[Seed] Seeding standard billet casting recipes...');
    const ceb = seededItems.find((s) => s.name === 'CEB Cable');
    const outside = seededItems.find((s) => s.name === 'Scrap - Outside');
    const inhouse = seededItems.find((s) => s.name.includes('Inhouse'));
    const butEnd = seededItems.find((s) => s.name === 'But End');
    const dross = seededItems.find((s) => s.name === 'Table Dross');

    await CastingRecipe.create({
      name: 'Cable Billet Standard Melt (Image 2)',
      batch_size_kg: 8500,
      target_batches: 40,
      is_active: true,
      notes: 'Standard recipe mix for 8,500kg furnace melt',
      items: [
        { scrap_item_id: ceb?._id || seededItems[0]._id, percentage: 17.65, quantity_kg: 1500 },
        { scrap_item_id: outside?._id || seededItems[1]._id, percentage: 58.82, quantity_kg: 5000 },
        { scrap_item_id: inhouse?._id || seededItems[2]._id, percentage: 15.29, quantity_kg: 1300 },
        { scrap_item_id: butEnd?._id || seededItems[3]._id, percentage: 5.29, quantity_kg: 450 },
        { scrap_item_id: dross?._id || seededItems[4]._id, percentage: 2.94, quantity_kg: 250 },
      ],
    });
  }

  console.log('[Seed] Database seeding completed successfully.');
}

if (process.argv[1]?.endsWith('seed.js')) {
  runSeed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Seed] Error during seeding:', err);
      process.exit(1);
    });
}

