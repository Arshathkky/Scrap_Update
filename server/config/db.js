import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from server directory explicitly
dotenv.config({ path: path.join(__dirname, '../.env') });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/scrap_management';

let isConnected = false;

export async function connectDB() {
  if (isConnected) return;

  try {
    mongoose.set('strictQuery', false);
    const conn = await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
    });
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

