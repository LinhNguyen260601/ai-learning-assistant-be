import path from "path";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import { errorHandler, notFoundHandler } from "./src/middleware";
import { ENVIRONMENTS } from "./src/constants";
import { connectDB } from "./src/config";
import { isAllowedOrigin } from "./src/config/cors.config";
import router from "./src/routes";

// Initialize Express app
const app = express();

// Connect to MongoDB
connectDB();

// CORS middleware
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (isAllowedOrigin(origin)) return cb(null, true);
      cb(new Error("CORS blocked"));
    },
    credentials: true,
  })
);

// Body parser middleware
app.use(express.json());
// URL encoded middleware
app.use(express.urlencoded({ extended: true }));

// Static folder for uploading files
app.use("/uploads", express.static(path.resolve("uploads")));

// Health check (pinged by cron-job.org to keep the API awake during the day)
app.get("/api/health", (_req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;
  res.status(dbConnected ? 200 : 503).json({
    status: dbConnected ? "ok" : "degraded",
    db: dbConnected ? "connected" : "disconnected",
    uptime: Math.round(process.uptime()),
  });
});

// Routes
app.use("/api", router);

//Error handler
app.use(errorHandler);
app.use(notFoundHandler);

// Start the server
app.listen(ENVIRONMENTS.PORT, () => {
  console.log(`Server is running on port ${ENVIRONMENTS.PORT}`);
});

process.on("unhandledRejection", (error: Error) => {
  console.log(`Error: ${error.message}`);
  process.exit(1);
});
