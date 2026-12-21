const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const mongoSanitize = require('express-mongo-sanitize');
const hpp = require('hpp');
const morgan = require('morgan');
const mongoose = require('mongoose');
const config = require('./config/env');
const routes = require('./routes');
const { apiLimiter } = require('./middleware/rateLimit');
const { notFound, errorHandler } = require('./middleware/error');
const { paystackWebhook } = require('./controllers/adminController');

const { serveStoredFile } = require('./services/storageService');
function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || config.clientUrls.includes(origin)),
      credentials: true,
    })
  );
  app.use(compression());

  // Paystack signs the raw body, so this route must run before the JSON parser
  app.post('/api/subscriptions/paystack/webhook', express.raw({ type: 'application/json', limit: '200kb' }), paystackWebhook);

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());
  app.use(mongoSanitize());
  app.use(hpp());
  if (!config.isTest) app.use(morgan(config.isProd ? 'combined' : 'dev'));

  app.use('/uploads', express.static(path.resolve(__dirname, '../uploads'), { maxAge: '7d', index: false, dotfiles: 'deny' }));

  // Uploaded images kept in the database (public, cached by browsers; not rate-limited like the API)
  app.get('/api/files/:id', serveStoredFile);

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected', time: new Date().toISOString() });
  });

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', apiLimiter, routes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
