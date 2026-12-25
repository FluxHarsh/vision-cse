import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/errors.js";

/** Runs only when no route matched. Hands a 404 to the central error handler. */
export function notFound(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, "NOT_FOUND", "Route not found."));
}
