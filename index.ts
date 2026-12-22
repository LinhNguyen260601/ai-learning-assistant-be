import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import { errorHandler, notFoundHandler } from "./src/middleware";
import { ENVIRONMENTS } from "./src/constants";
import { connectDB } from "./src/config";
import router from "./src/routes";

// ES6 modle __dirname alternative
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize Express app
const app = express();

// Connect to MongoDB
connectDB();

// CORS middleware
const allowedOrigins = [
  "http://localhost:3000",
  "http://localhost:5173",
  "https://ai-learning-assistant-be.onrender.com",
  "https://ai-learning-assistant-fe.vercel.app",
];

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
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
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// Health check (used by the keep-alive workflow and uptime monitors)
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
