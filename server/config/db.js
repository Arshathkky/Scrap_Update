import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { SupplierItemPrice } from '../models/SupplierItemPrice.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from server directory explicitly
dotenv.config({ path: path.join(__dirname, '../.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/scrap_management';

let isConnected = false;

async function migrateSupplierItemPricePeriods() {
  const collection = SupplierItemPrice.collection;
  const exists = await mongoose.connection.db
    .listCollections({ name: collection.collectionName }, { nameOnly: true })
    .hasNext();
  if (!exists) return;

  const legacyPrices = await collection.find({
    effective_from: { $exists: false },
    rate_bands: { $exists: true },
  }).toArray();
  for (const legacyPrice of legacyPrices) {
    const baseBand = Array.isArray(legacyPrice.rate_bands)
      ? legacyPrice.rate_bands.find((band) => Number(band.min_weight_kg) === 0)
      : null;
    if (!baseBand) continue;
    await collection.updateOne(
      { _id: legacyPrice._id },
      {
        $set: {
          price_per_kg: Number(baseBand.rate_per_kg),
          effective_from: legacyPrice.created_at || new Date(0),
          effective_to: null,
        },
        $unset: { rate_bands: '' },
      }
    );
  }

  const indexes = await collection.indexes();
  const oldUniqueIndex = indexes.find((index) => index.unique
    && index.key.supplier_id === 1
    && index.key.scrap_item_id === 1
    && Object.keys(index.key).length === 2);
  if (oldUniqueIndex) await collection.dropIndex(oldUniqueIndex.name);
  await SupplierItemPrice.createIndexes();
}

export async function connectDB() {
  if (isConnected) return;

  try {
    mongoose.set('strictQuery', false);
    const conn = await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
    });
    await migrateSupplierItemPricePeriods();
    isConnected = true;
    console.log(`[MongoDB] Connected successfully to: ${conn.connection.host}/${conn.connection.name}`);
  } catch (error) {
    console.warn(`[MongoDB] Warning: Could not connect to MongoDB at "${MONGODB_URI}".`);
    console.warn(`[MongoDB] Details: ${error.message}`);
    console.info('[MongoDB] Tip: Ensure mongod is running locally or set MONGODB_URI to your MongoDB Atlas connection string in server/.env');
  }
}

export function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

