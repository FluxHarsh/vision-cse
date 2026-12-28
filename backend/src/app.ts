import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { requestId } from "./middleware/requestId.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { judge0WebhookRouter } from "./modules/submissions/submission.routes.js";
import { apiRouter } from "./routes.js";

export const app = express();

// Behind a reverse proxy (nginx/Cloudflare) in production, trust the first proxy hop so req.ip
// and Secure cookies behave correctly (Task 18).
if (env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

// ORDER MATTERS. Each line only sees what the lines above it have done.
app.use(requestId); // 1. every later log line and error can carry the ID
app.use(requestLogger); // 2. logs when the response ends
app.use(helmet()); // 3. security headers
app.use(
  cors({
    origin: env.CORS_ORIGINS, // only these browser origins get CORS headers
    credentials: true, // allow cookies (Task 3 uses cookie sessions)
    maxAge: 600, // browsers may cache the preflight answer for 10 minutes
  }),
); // 4. must run before routes so OPTIONS preflight is answered
app.use(express.json({ limit: "100kb" })); // 5. parse JSON bodies, reject big ones

// Server-to-server webhook mounted OUTSIDE requireTrustedOrigin (Judge0 sends no Origin header).
app.use("/api/v1/arena/internal", judge0WebhookRouter);

app.use("/api/v1/arena", apiRouter); // 6. real routes

app.use(notFound); // 7. nothing matched -> 404
app.use(errorHandler); // 8. every error ends up here (must be LAST)
