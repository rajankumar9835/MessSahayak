// Vercel function entry: same handler as src/app.ts (connects to MongoDB once, then serves the Express app).
import handler from '../src/app';
export default handler;
