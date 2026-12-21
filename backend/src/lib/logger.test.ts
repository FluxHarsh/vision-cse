import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { buildLogger } from "./logger.js";

function captureLogs() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { lines, stream };
}

describe("logger redaction", () => {
  it("never writes secrets that are accidentally logged", () => {
    const { lines, stream } = captureLogs();
    const log = buildLogger({ level: "info", pretty: false }, stream);

    log.info(
      {
        password: "hunter2",
        token: "abc123",
        req: { headers: { authorization: "Bearer SECRET", cookie: "session=SECRET" } },
      },
      "oops, someone logged a whole object",
    );

    const output = lines.join("");
    expect(output).not.toContain("hunter2");
    expect(output).not.toContain("abc123");
    expect(output).not.toContain("SECRET");
    expect(output).toContain("[Redacted]");
  });
});
