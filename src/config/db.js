const { MongoClient, ServerApiVersion } = require('mongodb');

let client = null;
let dbInstance = null;
let indexesEnsured = false;

function isConfiguredUri(uri) {
  return Boolean(
    uri &&
      !uri.includes('<db_username>') &&
      !uri.includes('<db_password>') &&
      !uri.includes('<password>')
  );
}

async function connectDB() {
  if (dbInstance) {
    return dbInstance;
  }

  const uri = process.env.MONGODB_URI;
  if (!isConfiguredUri(uri)) {
    throw new Error(
      'MONGODB_URI is missing or still contains placeholder credentials. Update .env with a valid MongoDB Atlas connection string.'
    );
  }

  const dbName = process.env.MONGODB_DB_NAME || 'wedplan';

  if (!client) {
    client = new MongoClient(uri, {
      serverApi: {
        version: ServerApiVersion.v1,
        strict: false,
        deprecationErrors: true,
      },
      serverSelectionTimeoutMS: 8000,
    });
  }

  await client.connect();
  dbInstance = client.db(dbName);

  if (!indexesEnsured) {
    indexesEnsured = true;
    try {
      await Promise.all([
        dbInstance.collection('services').createIndex({ status: 1, category: 1, createdAt: -1 }),
        dbInstance.collection('services').createIndex({ vendorId: 1 }),
        dbInstance.collection('bookings').createIndex({ customerId: 1, createdAt: -1 }),
        dbInstance.collection('bookings').createIndex({ vendorId: 1, createdAt: -1 }),
        dbInstance.collection('bookings').createIndex({ serviceId: 1, eventDate: 1 }),
        dbInstance.collection('transactions').createIndex({ vendorId: 1, createdAt: -1 }),
        dbInstance.collection('transactions').createIndex({ stripeSessionId: 1 }, { unique: true, sparse: true }),
      ]);
    } catch (err) {
      console.warn('Index setup notice:', err.message);
    }
  }

  return dbInstance;
}

function getCollections(db) {
  return {
    users: db.collection('users'),
    accounts: db.collection('account'),
    sessions: db.collection('session'),
    services: db.collection('services'),
    bookings: db.collection('bookings'),
    transactions: db.collection('transactions'),
  };
}

async function closeDB() {
  if (client) {
    await client.close();
    client = null;
    dbInstance = null;
    indexesEnsured = false;
  }
}

module.exports = {
  connectDB,
  getCollections,
  isConfiguredUri,
  closeDB,
};
