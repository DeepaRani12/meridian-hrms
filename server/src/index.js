import mongoose from 'mongoose'; import app from './app.js'; import { config } from './config.js'; import { recoverLeaveAccounting } from './services/leaveAccounting.js'; import { recoverPayrollFinalization } from './services/payrollRecovery.js'; import { recoverPayrollReversals } from './services/payrollReversal.js'; import { recoverWorkflowNotifications } from './services/notificationService.js'; import { recoverPaymentBatches } from './controllers/paymentController.js'; import { recoverShiftChangeReservations } from './controllers/shiftController.js';
if(config.jwtSecret.length<32)throw new Error('Set JWT_SECRET to a random value with at least 32 characters.');
if(!/^[\da-f]{64}$/i.test(config.encryptionKey))throw new Error('Set FACE_ENCRYPTION_KEY to 32 random bytes encoded as 64 hex characters.');
if(!config.mongoUri)throw new Error('Set MONGO_URI for the deployed backend.');
if(process.env.DEPLOYMENT_ENV === 'render-test') {
  const databaseName = config.mongoUri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i)?.[1];
  if (!databaseName || decodeURIComponent(databaseName) !== 'shashwat_hrms_shift_workflow_test') throw new Error('The Render test service must connect only to the shashwat_hrms_test database.');
}
await mongoose.connect(config.mongoUri);console.log('MongoDB connected');
await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
console.log('MongoDB indexes ready');
await recoverLeaveAccounting();
await recoverPayrollFinalization();
await recoverPayrollReversals();
await recoverPaymentBatches();
await recoverShiftChangeReservations();
await recoverWorkflowNotifications();
app.listen(config.port,()=>console.log(`API listening on port ${config.port}`));
