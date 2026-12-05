import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'; import { config } from '../config.js';
const key = () => { if(!/^[\da-f]{64}$/i.test(config.encryptionKey)) throw Object.assign(new Error('FACE_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters'),{status:500}); return Buffer.from(config.encryptionKey,'hex'); };
export function encryptDescriptors(value){const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key(),iv);const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return [iv.toString('hex'),cipher.getAuthTag().toString('hex'),data.toString('hex')].join(':');}
export function decryptDescriptors(value){const [iv,tag,data]=value.split(':');const decipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'hex'));decipher.setAuthTag(Buffer.from(tag,'hex'));return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data,'hex')),decipher.final()]).toString('utf8'));}
export function euclidean(a,b){if(!Array.isArray(a)||!Array.isArray(b)||a.length!==128||b.length!==128)throw new Error('Descriptors must contain 128 values');return Math.sqrt(a.reduce((sum,v,i)=>sum+(v-b[i])**2,0));}
export function matchDescriptor(descriptor, samples, threshold = config.faceThreshold) {
  if (!Array.isArray(samples) || samples.length < 3) return { matched: false };
  const distances = samples.map((sample) => euclidean(descriptor, sample)).filter(Number.isFinite);
  const matches = distances.filter((distance) => distance <= threshold).length;
  const sorted = [...distances].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return { matched: distances.length === samples.length && matches >= Math.ceil(samples.length * 0.6), distance: median };
}
