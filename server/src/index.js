import mongoose from 'mongoose'; import app from './app.js'; import { config } from './config.js';
if(config.jwtSecret.length<32)throw new Error('Set JWT_SECRET to a random value with at least 32 characters.');
if(!/^[\da-f]{64}$/i.test(config.encryptionKey))throw new Error('Set FACE_ENCRYPTION_KEY to 32 random bytes encoded as 64 hex characters.');
await mongoose.connect(config.mongoUri);console.log('MongoDB connected');app.listen(config.port,()=>console.log(`API listening on http://localhost:${config.port}`));
