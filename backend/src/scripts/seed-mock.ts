import { randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { createUploadUrl, newTestFileKeys } from "../lib/storage.js";

/**
 * Dev-only mock seed script so every page in /arena has rich data to explore.
 * Safe to re-run: checks by title before inserting.
 *
 *   cd backend && npm exec tsx -- --env-file=.env src/scripts/seed-mock.ts
 */

async function uploadFile(url: string, content: string): Promise<void> {
  const res = await fetch(url, { method: "PUT", body: content });
  if (!res.ok) throw new Error(`MinIO upload failed (${res.status}) for presigned PUT`);
}

async function ensureUser(email: string, name: string, role: "ADMIN" | "STUDENT", scholarNumber?: string) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing;
  return prisma.user.create({
    data: {
      email,
      name,
      role,
      scholarNumber: scholarNumber ?? null,
    },
  });
}

async function ensureProblemWithTests(
  adminId: string,
  def: {
    title: string;
    difficulty: "EASY" | "MEDIUM" | "HARD";
    statement: string;
    inputFormat: string;
    outputFormat: string;
    constraints: string;
    timeLimitMs: number;
    memoryLimitMb: number;
    samples: { input: string; output: string }[];
    hidden: { input: string; output: string }[];
  },
) {
  const existing = await prisma.problem.findFirst({ where: { title: def.title } });
  if (existing) return existing;

  const problem = await prisma.problem.create({
    data: {
      title: def.title,
      difficulty: def.difficulty,
      statement: def.statement,
      inputFormat: def.inputFormat,
      outputFormat: def.outputFormat,
      constraints: def.constraints,
      timeLimitMs: def.timeLimitMs,
      memoryLimitMb: def.memoryLimitMb,
      allowedLanguages: ["CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      status: "PUBLISHED",
      publishedAt: new Date(),
      createdById: adminId,
    },
  });

  const allCases = [
    ...def.samples.map((c) => ({ ...c, kind: "SAMPLE" as const, weight: 1 })),
    ...def.hidden.map((c) => ({ ...c, kind: "HIDDEN" as const, weight: 2 })),
  ];

  for (let i = 0; i < allCases.length; i++) {
    const tc = allCases[i]!;
    const id = randomUUID();
    const { inputKey, outputKey } = newTestFileKeys(problem.id, id);
    const inBytes = Buffer.byteLength(tc.input);
    const outBytes = Buffer.byteLength(tc.output);

    const [inUrl, outUrl] = await Promise.all([
      createUploadUrl(inputKey, inBytes),
      createUploadUrl(outputKey, outBytes),
    ]);
    await Promise.all([uploadFile(inUrl, tc.input), uploadFile(outUrl, tc.output)]);

    await prisma.problemTestCase.create({
      data: {
        id,
        problemId: problem.id,
        position: i,
        kind: tc.kind,
        weight: tc.weight,
        inputKey,
        outputKey,
        inputSizeBytes: inBytes,
        outputSizeBytes: outBytes,
        status: "READY",
      },
    });
  }

  return problem;
}

async function main() {
  console.log("Seeding Vision Arena mock data...");

  // Find existing admin or fallback to first user
  const admin =
    (await prisma.user.findFirst({ where: { role: "ADMIN" } })) ??
    (await ensureUser("arena-seed-admin@stu.manit.ac.in", "Arena Coordinator", "ADMIN", "22112000001"));

  const peers = await Promise.all([
    ensureUser("aarav.sharma@stu.manit.ac.in", "Aarav Sharma", "STUDENT", "24112011042"),
    ensureUser("meera.nair@stu.manit.ac.in", "Meera Nair", "STUDENT", "24112011089"),
    ensureUser("rohan.verma@stu.manit.ac.in", "Rohan Verma", "STUDENT", "25112011115"),
    ensureUser("diya.kulkarni@stu.manit.ac.in", "Diya Kulkarni", "STUDENT", "24112011063"),
  ]);

  // 1. Problems with real MinIO sample + hidden test files
  const pTwoSum = await ensureProblemWithTests(admin.id, {
    title: "Two Sum",
    difficulty: "EASY",
    statement:
      "Given an array of `n` integers `nums` and an integer `target`, print the **0-based indices** of two distinct elements such that they add up to `target`.\n\nIt is guaranteed that exactly one valid answer exists. Print the smaller index first.",
    inputFormat: "First line contains `n` and `target`.\nSecond line contains `n` space-separated integers.",
    outputFormat: "Print two space-separated integers `i j` (`i < j`).",
    constraints: "- `2 <= n <= 10^5`\n- `-10^9 <= nums[i], target <= 10^9`",
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    samples: [
      { input: "4 9\n2 7 11 15\n", output: "0 1\n" },
      { input: "3 6\n3 2 4\n", output: "1 2\n" },
    ],
    hidden: [{ input: "2 6\n3 3\n", output: "0 1\n" }],
  });

  const pParens = await ensureProblemWithTests(admin.id, {
    title: "Balanced Brackets",
    difficulty: "EASY",
    statement:
      "Given a string `s` consisting only of the characters `(`, `)`, `{`, `}`, `[`, and `]`, determine whether the bracket sequence is **valid**.\n\nA sequence is valid if every open bracket is closed by the same type of bracket in the correct order.",
    inputFormat: "A single line containing string `s`.",
    outputFormat: "Print `YES` if valid, otherwise `NO`.",
    constraints: "- `1 <= |s| <= 2 * 10^5`",
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    samples: [
      { input: "{[()]}\n", output: "YES\n" },
      { input: "([)]\n", output: "NO\n" },
    ],
    hidden: [{ input: "(((((())))))\n", output: "YES\n" }],
  });

  const pSubarray = await ensureProblemWithTests(admin.id, {
    title: "Longest Subarray With Sum K",
    difficulty: "MEDIUM",
    statement:
      "Given an integer array `a` of length `n` and an integer `k`, find the length of the **longest contiguous subarray** whose elements sum to exactly `k`.\n\nIf no such subarray exists, print `0`.",
    inputFormat: "First line contains `n` and `k`.\nSecond line contains `n` space-separated integers.",
    outputFormat: "Print a single integer — the maximum subarray length.",
    constraints: "- `1 <= n <= 2 * 10^5`\n- `-10^9 <= a[i], k <= 10^9`",
    timeLimitMs: 1500,
    memoryLimitMb: 256,
    samples: [{ input: "5 5\n1 2 3 1 1\n", output: "3\n" }],
    hidden: [{ input: "6 0\n-1 1 -2 2 3 -3\n", output: "6\n" }],
  });

  const pWindow = await ensureProblemWithTests(admin.id, {
    title: "Minimum Window Substring",
    difficulty: "HARD",
    statement:
      "Given two strings `s` and `t`, return the **minimum length** of a contiguous substring of `s` that contains every character of `t` (including duplicates).\n\nIf no such window exists, print `-1`.",
    inputFormat: "First line contains string `s`.\nSecond line contains string `t`.",
    outputFormat: "Print the minimum window length, or `-1`.",
    constraints: "- `1 <= |s|, |t| <= 10^5`\n- Strings contain English letters only.",
    timeLimitMs: 2000,
    memoryLimitMb: 256,
    samples: [{ input: "ADOBECODEBANC\nABC\n", output: "4\n" }],
    hidden: [{ input: "a\naa\n", output: "-1\n" }],
  });

  const now = Date.now();
  const HOUR = 3600_000;
  const DAY = 24 * HOUR;

  // 2. Contests (Live, Upcoming, Ended/Virtual)
  async function ensureContest(
    title: string,
    description: string,
    startsAt: Date,
    endsAt: Date,
    virtualEnabled: boolean,
    attached: { problemId: string; points: number }[],
  ) {
    let contest = await prisma.contest.findFirst({ where: { title } });
    if (contest) return contest;
    contest = await prisma.contest.create({
      data: {
        title,
        description,
        status: "PUBLISHED",
        publishedAt: new Date(now - DAY),
        startsAt,
        endsAt,
        registrationClosesAt: virtualEnabled ? startsAt : endsAt,
        virtualEnabled,
        createdById: admin.id,
      },
    });
    const labels = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (let i = 0; i < attached.length; i++) {
      const a = attached[i]!;
      await prisma.contestProblem.create({
        data: {
          contestId: contest.id,
          problemId: a.problemId,
          label: labels[i]!,
          position: i,
          points: a.points,
        },
      });
    }
    return contest;
  }

  const liveContest = await ensureContest(
    "Vision Weekly Round #14",
    "Official weekly algorithmic round for MANIT Bhopal. Standard ICPC penalty (+10 min per wrong attempt). Solve A, B, and C cleanly before the timer hits zero.",
    new Date(now - 35 * 60_000),
    new Date(now + 2 * HOUR),
    false,
    [
      { problemId: pTwoSum.id, points: 100 },
      { problemId: pSubarray.id, points: 200 },
      { problemId: pWindow.id, points: 300 },
    ],
  );

  await ensureContest(
    "MANIT Winter CP Challenge",
    "Flagship 3-hour rated round featuring arrays, sliding windows, and graph fundamentals. Registration is open for all verified @stu.manit.ac.in accounts.",
    new Date(now + 2 * DAY),
    new Date(now + 2 * DAY + 3 * HOUR),
    false,
    [
      { problemId: pParens.id, points: 100 },
      { problemId: pSubarray.id, points: 200 },
      { problemId: pWindow.id, points: 300 },
    ],
  );

  await ensureContest(
    "DSA Bootcamp Warmup #01",
    "Archived introductory round. Virtual Replay is enabled — start a personal 90-minute timer anytime to practice under real contest pressure.",
    new Date(now - 3 * DAY),
    new Date(now - 3 * DAY + 90 * 60_000),
    true,
    [
      { problemId: pTwoSum.id, points: 100 },
      { problemId: pParens.id, points: 150 },
    ],
  );

  // Register peers and populate realistic live leaderboard entries
  for (const peer of peers) {
    await prisma.contestRegistration.createMany({
      data: [{ contestId: liveContest.id, userId: peer.id }],
      skipDuplicates: true,
    });
  }

  const mockStandings = [
    { user: peers[0]!, problem: pTwoSum, score: 100, solved: true, wrong: 0, mins: 8, penalty: 8 },
    { user: peers[0]!, problem: pSubarray, score: 200, solved: true, wrong: 1, mins: 27, penalty: 37 },
    { user: peers[1]!, problem: pTwoSum, score: 100, solved: true, wrong: 0, mins: 11, penalty: 11 },
    { user: peers[1]!, problem: pSubarray, score: 200, solved: true, wrong: 2, mins: 31, penalty: 51 },
    { user: peers[2]!, problem: pTwoSum, score: 100, solved: true, wrong: 1, mins: 14, penalty: 24 },
    { user: peers[3]!, problem: pSubarray, score: 0, solved: false, wrong: 2, mins: null, penalty: 0 },
  ];

  for (const s of mockStandings) {
    await prisma.contestBestResult.upsert({
      where: {
        contestId_userId_problemId: {
          contestId: liveContest.id,
          userId: s.user.id,
          problemId: s.problem.id,
        },
      },
      create: {
        contestId: liveContest.id,
        userId: s.user.id,
        problemId: s.problem.id,
        bestScore: s.score,
        solved: s.solved,
        wrongAttempts: s.wrong,
        solveTimeMinutes: s.mins,
        penaltyMinutes: s.penalty,
        firstAcceptedAt: s.solved && s.mins !== null ? new Date(liveContest.startsAt.getTime() + s.mins * 60_000) : null,
      },
      update: {},
    });
  }

  // 3. MCQ Assessments (Live & Upcoming)
  async function ensureAssessment(
    title: string,
    description: string,
    startsAt: Date,
    endsAt: Date,
    durationMinutes: number,
    showResultImmediately: boolean,
    questions: {
      prompt: string;
      type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE";
      marks: number;
      negativeMarks: number;
      options: { text: string; isCorrect: boolean }[];
    }[],
  ) {
    const existing = await prisma.assessment.findFirst({ where: { title } });
    if (existing) return existing;

    return prisma.assessment.create({
      data: {
        title,
        description,
        status: "PUBLISHED",
        publishedAt: new Date(now - HOUR),
        startsAt,
        endsAt,
        durationMinutes,
        showResultImmediately,
        createdById: admin.id,
        questions: {
          create: questions.map((q, idx) => ({
            position: idx,
            prompt: q.prompt,
            type: q.type,
            marks: q.marks,
            negativeMarks: q.negativeMarks,
            options: {
              create: q.options.map((o, oi) => ({
                position: oi,
                text: o.text,
                isCorrect: o.isCorrect,
              })),
            },
          })),
        },
      },
    });
  }

  await ensureAssessment(
    "DSA Fundamentals Quiz #1",
    "Core time complexity, sorting stability, hashing, and recursion basics. Immediate score release enabled.",
    new Date(now - 30 * 60_000),
    new Date(now + 7 * DAY),
    20,
    true,
    [
      {
        prompt: "What is the worst-case time complexity of binary search on a sorted array of size n?",
        type: "SINGLE_CHOICE",
        marks: 4,
        negativeMarks: 1,
        options: [
          { text: "O(log n)", isCorrect: true },
          { text: "O(n)", isCorrect: false },
          { text: "O(n log n)", isCorrect: false },
          { text: "O(1)", isCorrect: false },
        ],
      },
      {
        prompt: "Which of the following sorting algorithms are STABLE? (Select all that apply)",
        type: "MULTIPLE_CHOICE",
        marks: 4,
        negativeMarks: 2,
        options: [
          { text: "Merge Sort", isCorrect: true },
          { text: "Insertion Sort", isCorrect: true },
          { text: "Heap Sort", isCorrect: false },
          { text: "Quick Sort (standard Lomuto)", isCorrect: false },
        ],
      },
      {
        prompt: "Which data structure gives O(1) average lookup by key?",
        type: "SINGLE_CHOICE",
        marks: 4,
        negativeMarks: 1,
        options: [
          { text: "Hash Table", isCorrect: true },
          { text: "Binary Search Tree", isCorrect: false },
          { text: "Sorted Linked List", isCorrect: false },
          { text: "Min Heap", isCorrect: false },
        ],
      },
      {
        prompt: "What is the maximum number of edges in a simple undirected graph with n vertices?",
        type: "SINGLE_CHOICE",
        marks: 4,
        negativeMarks: 1,
        options: [
          { text: "n(n - 1) / 2", isCorrect: true },
          { text: "n(n + 1) / 2", isCorrect: false },
          { text: "n^2", isCorrect: false },
          { text: "2^n", isCorrect: false },
        ],
      },
    ],
  );

  await ensureAssessment(
    "OS & DBMS Sprint Assessment",
    "Scheduling, deadlocks, ACID transactions, and B+ tree indexing.",
    new Date(now + DAY),
    new Date(now + 4 * DAY),
    25,
    false,
    [
      {
        prompt: "Which condition is NOT one of Coffman's four necessary conditions for deadlock?",
        type: "SINGLE_CHOICE",
        marks: 4,
        negativeMarks: 1,
        options: [
          { text: "Preemption", isCorrect: true },
          { text: "Mutual Exclusion", isCorrect: false },
          { text: "Hold and Wait", isCorrect: false },
          { text: "Circular Wait", isCorrect: false },
        ],
      },
      {
        prompt: "Which isolation anomalies are prevented by SERIALIZABLE isolation?",
        type: "MULTIPLE_CHOICE",
        marks: 4,
        negativeMarks: 2,
        options: [
          { text: "Dirty Reads", isCorrect: true },
          { text: "Non-Repeatable Reads", isCorrect: true },
          { text: "Phantom Reads", isCorrect: true },
          { text: "Disk Failure", isCorrect: false },
        ],
      },
    ],
  );

  // 4. Draft Contests & Draft Assessments (hidden from students; ready to edit/reschedule/publish)
  async function ensureDraftContest(
    title: string,
    description: string,
    startsAt: Date,
    endsAt: Date,
    virtualEnabled: boolean,
    attached: { problemId: string; points: number }[],
  ) {
    const existing = await prisma.contest.findFirst({ where: { title } });
    if (existing) return existing;
    const contest = await prisma.contest.create({
      data: {
        title,
        description,
        status: "DRAFT",
        startsAt,
        endsAt,
        virtualEnabled,
        createdById: admin.id,
      },
    });
    const labels = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (let i = 0; i < attached.length; i++) {
      const a = attached[i]!;
      await prisma.contestProblem.create({
        data: {
          contestId: contest.id,
          problemId: a.problemId,
          label: labels[i]!,
          position: i,
          points: a.points,
        },
      });
    }
    return contest;
  }

  await ensureDraftContest(
    "Vision Weekly Round #15 (Draft)",
    "Upcoming draft round. Edit title, reschedule the start/end window, and publish when ready.",
    new Date(now + 7 * DAY),
    new Date(now + 7 * DAY + 2 * HOUR),
    true,
    [
      { problemId: pTwoSum.id, points: 100 },
      { problemId: pParens.id, points: 150 },
      { problemId: pSubarray.id, points: 250 },
    ],
  );

  await ensureDraftContest(
    "Graph & DP Qualifier (Draft)",
    "Draft selection contest for senior coordinators. Adjust dates and problem weights before publishing.",
    new Date(now + 14 * DAY),
    new Date(now + 14 * DAY + 3 * HOUR),
    false,
    [
      { problemId: pSubarray.id, points: 200 },
      { problemId: pWindow.id, points: 300 },
    ],
  );

  async function ensureDraftAssessment(
    title: string,
    description: string,
    startsAt: Date,
    endsAt: Date,
    durationMinutes: number,
  ) {
    const existing = await prisma.assessment.findFirst({ where: { title } });
    if (existing) return existing;
    return prisma.assessment.create({
      data: {
        title,
        description,
        status: "DRAFT",
        startsAt,
        endsAt,
        durationMinutes,
        showResultImmediately: false,
        createdById: admin.id,
        questions: {
          create: [
            {
              position: 0,
              prompt: "Which traversal visits nodes level by level in a graph?",
              type: "SINGLE_CHOICE",
              marks: 4,
              negativeMarks: 1,
              options: {
                create: [
                  { position: 0, text: "Breadth-First Search (BFS)", isCorrect: true },
                  { position: 1, text: "Depth-First Search (DFS)", isCorrect: false },
                  { position: 2, text: "Inorder Traversal", isCorrect: false },
                  { position: 3, text: "Topological Sort", isCorrect: false },
                ],
              },
            },
          ],
        },
      },
    });
  }

  await ensureDraftAssessment(
    "Graphs & Trees Quiz (Draft)",
    "Draft MCQ quiz scheduled for next week. Add more questions and publish when ready.",
    new Date(now + 8 * DAY),
    new Date(now + 10 * DAY),
    20,
  );

  await ensureDraftAssessment(
    "SQL & Indexing Check (Draft)",
    "Draft screening quiz on joins, indexes, and query optimization.",
    new Date(now + 15 * DAY),
    new Date(now + 18 * DAY),
    30,
  );

  // Also register the real logged-in user (if present) into the live contest so they can open problems right away
  const allRealUsers = await prisma.user.findMany({
    where: { email: { notIn: peers.map((p) => p.email) } },
    select: { id: true, email: true },
  });
  for (const u of allRealUsers) {
    await prisma.contestRegistration.createMany({
      data: [{ contestId: liveContest.id, userId: u.id }],
      skipDuplicates: true,
    });
  }

  console.log("Mock data seeded successfully!");
  console.log("  - 4 Published Problems (with MinIO sample + hidden test cases)");
  console.log("  - 3 Published Contests (1 Live, 1 Upcoming, 1 Ended with Virtual Replay)");
  console.log("  - 2 Draft Contests (upcoming dates, ready to reschedule & publish)");
  console.log("  - 4 Mock Leaderboard Entries on 'Vision Weekly Round #14'");
  console.log("  - 2 Published MCQ Assessments (1 Live, 1 Upcoming)");
  console.log("  - 2 Draft MCQ Assessments (upcoming dates, ready to edit & publish)");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
