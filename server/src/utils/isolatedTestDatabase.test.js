import { describe, expect, it, jest } from '@jest/globals';
import {
  APPROVED_SHIFT_TEST_DATABASE,
  assertApprovedTestDatabase,
  assertReplicaSetTransactionCapability,
  captureEmptyTestDatabaseState,
  cleanupApprovedTestDatabase,
  parseApprovedTestMongoUri,
  runApprovedTestDatabaseWrite,
} from './isolatedTestDatabase.js';

const atlasUri = `mongodb+srv://test-cluster.example.mongodb.net/${APPROVED_SHIFT_TEST_DATABASE}?retryWrites=true&w=majority`;

function mockConnection(collections = []) {
  const collectionMap = new Map(collections.map(({ name, documents = [], indexes = [{ name: '_id_' }] }) => [name, { documents: [...documents], indexes: [...indexes] }]));
  const db = {
    databaseName: APPROVED_SHIFT_TEST_DATABASE,
    listCollections: jest.fn(() => ({ toArray: async () => [...collectionMap.keys()].map((name) => ({ name })) })),
    collection(name) {
      const state = collectionMap.get(name);
      if (!state) throw new Error(`Unknown mock collection: ${name}`);
      return {
        countDocuments: async () => state.documents.length,
        indexes: async () => [...state.indexes],
        deleteMany: async () => { const deletedCount = state.documents.length; state.documents.length = 0; return { deletedCount }; },
        dropIndex: async (indexName) => { state.indexes = state.indexes.filter(({ name: current }) => current !== indexName); },
      };
    },
    dropCollection: jest.fn(async (name) => collectionMap.delete(name)),
  };
  return { connection: { readyState: 1, db }, collectionMap };
}

describe('isolated integration database safety', () => {
  it('accepts only the explicitly approved test database URI', () => {
    expect(parseApprovedTestMongoUri(atlasUri)).toEqual({ uri: atlasUri, databaseName: APPROVED_SHIFT_TEST_DATABASE });
  });

  it.each([
    'meridian_hrms',
    'meridian_hrms_test',
    'meridian_hrms_test_codex_20261130_2_a37bcb',
    'meridian_hrms_phase2_e2e_20261130_7f3b',
    'shashwat_hrms',
    'production',
  ])('rejects an unexpected or working database name (%s)', (databaseName) => {
    expect(() => parseApprovedTestMongoUri(`mongodb+srv://test-cluster.example.mongodb.net/${databaseName}`)).toThrow(/only permits/);
  });

  it('rejects missing URI and missing database name', () => {
    expect(() => parseApprovedTestMongoUri(undefined)).toThrow(/HRMS_TEST_MONGO_URI is required/);
    expect(() => parseApprovedTestMongoUri('mongodb+srv://test-cluster.example.mongodb.net/')).toThrow(/must include a database name/);
  });

  it('accepts an empty database', async () => {
    const { connection } = mockConnection();
    await expect(captureEmptyTestDatabaseState(connection)).resolves.toEqual({ databaseName: APPROVED_SHIFT_TEST_DATABASE, collections: [] });
  });

  it('allows existing collections when each collection contains zero documents', async () => {
    const { connection } = mockConnection([{ name: 'users' }, { name: 'shiftrequests' }]);
    await expect(captureEmptyTestDatabaseState(connection)).resolves.toMatchObject({
      databaseName: APPROVED_SHIFT_TEST_DATABASE,
      collections: [{ name: 'users', indexNames: ['_id_'] }, { name: 'shiftrequests', indexNames: ['_id_'] }],
    });
  });

  it('aborts before writes when an existing collection contains documents and reports names and counts', async () => {
    const { connection } = mockConnection([{ name: 'users', documents: [{ _id: '1' }, { _id: '2' }] }, { name: 'attendance', documents: [{ _id: '3' }] }]);
    await expect(captureEmptyTestDatabaseState(connection)).rejects.toThrow('users (2 documents), attendance (1 documents)');
  });

  it('checks the active database immediately before each database write', async () => {
    const { connection } = mockConnection();
    const firstWrite = jest.fn(async () => 'written');
    await expect(runApprovedTestDatabaseWrite(connection, firstWrite)).resolves.toBe('written');
    expect(firstWrite).toHaveBeenCalledTimes(1);

    connection.db.databaseName = 'meridian_hrms';
    const unsafeWrite = jest.fn();
    await expect(runApprovedTestDatabaseWrite(connection, unsafeWrite)).rejects.toThrow(/Database safety check failed/);
    expect(unsafeWrite).not.toHaveBeenCalled();
  });

  it('rejects standalone MongoDB without transaction support', () => {
    expect(() => assertReplicaSetTransactionCapability({ isWritablePrimary: true, setName: null, maxWireVersion: 21, logicalSessionTimeoutMinutes: 30 })).toThrow(/transaction-capable replica set/);
    expect(assertReplicaSetTransactionCapability({ isWritablePrimary: true, setName: 'atlas-test-shard-0', maxWireVersion: 21, logicalSessionTimeoutMinutes: 30 })).toBe(true);
  });

  it('checks the approved database before cleanup and preserves pre-existing empty collections', async () => {
    const { connection, collectionMap } = mockConnection([{ name: 'existing-empty', indexes: [{ name: '_id_' }, { name: 'existing-index' }] }]);
    const initialState = await captureEmptyTestDatabaseState(connection);
    collectionMap.get('existing-empty').documents.push({ _id: 'created-by-test' });
    collectionMap.get('existing-empty').indexes.push({ name: 'index-created-by-test' });
    collectionMap.set('created-by-test', { documents: [{ _id: 'test-doc' }], indexes: [{ name: '_id_' }] });

    await cleanupApprovedTestDatabase(connection, initialState);
    expect(collectionMap.has('existing-empty')).toBe(true);
    expect(collectionMap.get('existing-empty').documents).toEqual([]);
    expect(collectionMap.get('existing-empty').indexes.map(({ name }) => name)).toEqual(['_id_', 'existing-index']);
    expect(collectionMap.has('created-by-test')).toBe(false);
  });

  it('refuses cleanup if the active database identity changed', async () => {
    const { connection, collectionMap } = mockConnection([{ name: 'keep-me' }]);
    const initialState = await captureEmptyTestDatabaseState(connection);
    collectionMap.set('created-by-test', { documents: [], indexes: [{ name: '_id_' }] });
    connection.db.databaseName = 'meridian_hrms';
    await expect(cleanupApprovedTestDatabase(connection, initialState)).rejects.toThrow(/Database safety check failed/);
    expect(connection.db.dropCollection).not.toHaveBeenCalled();
    expect(collectionMap.has('keep-me')).toBe(true);
  });

  it('rejects a disconnected or wrongly named active database', () => {
    expect(() => assertApprovedTestDatabase({ readyState: 0, db: { databaseName: APPROVED_SHIFT_TEST_DATABASE } })).toThrow(/Database safety check failed/);
    expect(() => assertApprovedTestDatabase({ readyState: 1, db: { databaseName: 'meridian_hrms' } })).toThrow(/Database safety check failed/);
  });
});
