import { startFakeJudge0 } from "./src/test/fakeJudge0.js";
const fake = await startFakeJudge0({ authToken: "cli-token", processingMs: 10, maxQueue: 25 });
console.log(fake.url);
setTimeout(() => process.exit(0), 120_000);
