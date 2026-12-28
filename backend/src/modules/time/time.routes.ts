import { Router } from "express";

export const timeRouter = Router();

/**
 * The server's clock. Public and cheap. The browser countdown is DISPLAY ONLY: the page reads the
 * server time here, computes how far its own clock is off, and corrects for it. The server never
 * trusts the client's clock for any decision.
 */
timeRouter.get("/time", (_req, res) => {
  const now = new Date();
  res.set("Cache-Control", "no-store");
  res.json({ serverTime: now.toISOString(), epochMs: now.getTime() });
});
