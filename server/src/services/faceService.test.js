import { jest,describe,test,expect,beforeAll } from '@jest/globals';
import { config } from '../config.js';
import { decryptDescriptors,encryptDescriptors,euclidean,matchDescriptor } from './faceService.js';
import { challengeIsValid,consumeChallengeState } from './challengeService.js';
beforeAll(()=>{config.encryptionKey='0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';});
describe('face descriptor service',()=>{test('computes Euclidean distance',()=>{const a=Array(128).fill(0),b=Array(128).fill(0);b[0]=1;expect(euclidean(a,b)).toBe(1)});test('requires a quorum of enrolled samples to match',()=>{const a=Array(128).fill(0),near=Array(128).fill(0),far=Array(128).fill(1);near[0]=.2;expect(matchDescriptor(a,[near,near,near,far,far],.5).matched).toBe(true);expect(matchDescriptor(a,[far,far,far,far,far],.5).matched).toBe(false)});test('encrypts and decrypts descriptors',()=>{const input=[Array(128).fill(.25)];expect(decryptDescriptors(encryptDescriptors(input))).toEqual(input)});});
describe('one time challenge lifecycle',()=>{test('rejects expired challenges',()=>expect(challengeIsValid({used:false,expiresAt:new Date(Date.now()-1000)})).toBe(false));test('accepts an unused live challenge once',()=>{const c={used:false,expiresAt:new Date(Date.now()+60000)};expect(consumeChallengeState(c)).toBe(true);expect(consumeChallengeState(c)).toBe(false)});});
