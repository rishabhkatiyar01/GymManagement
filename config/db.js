const mongoose = require('mongoose');

async function connectDB() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 10,
  });
  console.log('MongoDB connected');
}

// GridFS bucket used for workout chart files (stored inside MongoDB itself,
// so nothing is lost when a free host wipes its disk).
let bucket;
function getBucket() {
  if (!bucket) {
    bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'charts' });
  }
  return bucket;
}

module.exports = { connectDB, getBucket };
