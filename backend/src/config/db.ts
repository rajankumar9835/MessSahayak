import mongoose from 'mongoose';
import { env } from './env';
import { logger } from '../utils/logger';

export async function connectDb(uri: string = env.MONGODB_URI): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000, maxPoolSize: process.env.VERCEL ? 5 : 20 });
  logger.info('MongoDB connected');
  // Make sure unique indexes exist BEFORE serving traffic (they enforce duplicate protection).
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}
