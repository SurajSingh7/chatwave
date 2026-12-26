import { env } from "../config/env.js";
import { apiErrorHandler } from "../modules/apikeys/apikeys.service.js";

export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

// Express needs all 4 arguments to treat this as the error handler
export function errorHandler(err, req, res, next) {
  // The public API has its own error format, also for errors before its router (e.g. bad JSON)
  if (req.originalUrl.startsWith("/v1")) return apiErrorHandler(err, req, res, next);
  if (err.name === "ValidationError") {
    return res.status(400).json({ message: Object.values(err.errors).map((e) => e.message).join(", ") });
  }
  if (err.name === "CastError") {
    return res.status(400).json({ message: "Invalid id" });
  }
  if (err.name === "MulterError") {
    const tooBig = err.code === "LIMIT_FILE_SIZE";
    return res.status(tooBig ? 413 : 400).json({ message: tooBig ? "This file is too big to send" : err.message });
  }
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue ?? err.keyPattern ?? {})[0] ?? "value";
    return res.status(409).json({ message: `This ${field} is already taken` });
  }

  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    message: status >= 500 && env.isProd ? "Something went wrong" : err.message,
  });
}
